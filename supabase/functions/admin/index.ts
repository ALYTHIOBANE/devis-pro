/**
 * Devis Pro — console éditeur (réservée aux comptes inscrits dans public.admins).
 *
 *   POST { action: 'whoami' }                          { admin: boolean }
 *   POST { action: 'overview' }                        chiffres clés de la plateforme
 *   POST { action: 'users', search?, offset? }         comptes (50 par page)
 *   POST { action: 'block', userId, blocked, reason? } bloque / débloque un compte
 *
 * Toutes les actions exigent un jeton de session valide ; seules les lectures « whoami » sont ouvertes
 * aux non-administrateurs. Chaque blocage / déblocage est journalisé dans public.admin_log.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SECRET_KEY = (() => {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) return JSON.parse(keys).default as string;
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
})();
const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Blocage « illimité » : 100 ans. */
const BAN_FOREVER = '876000h';

async function isAdmin(userId: string) {
  const { data, error } = await db.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return !!data;
}

async function overview() {
  const { data, error } = await db.rpc('admin_overview');
  if (error) throw error;
  return json(data);
}

async function users(input: Record<string, unknown>) {
  const search = String(input.search ?? '').trim().slice(0, 100);
  const offset = Math.max(0, Math.min(100000, Number(input.offset) || 0));
  const { data, error } = await db.rpc('admin_users', { p_search: search, p_limit: 50, p_offset: offset });
  if (error) throw error;
  return json({ users: data ?? [] });
}

async function block(adminId: string, input: Record<string, unknown>) {
  const target = String(input.userId ?? '');
  if (!UUID_RE.test(target)) return json({ error: 'Compte invalide.' }, 400);
  if (target === adminId) return json({ error: 'Vous ne pouvez pas bloquer votre propre compte.' }, 400);
  if (await isAdmin(target)) return json({ error: 'Un administrateur ne peut pas être bloqué depuis la console.' }, 400);
  const blocked = input.blocked === true;
  const reason = String(input.reason ?? '').trim().slice(0, 300);

  const { error } = await db.auth.admin.updateUserById(target, { ban_duration: blocked ? BAN_FOREVER : 'none' });
  if (error) return json({ error: error.message }, error.status === 404 ? 404 : 502);
  if (blocked) {
    // Les appareils déjà connectés perdent leur session au prochain renouvellement du jeton (≤ 1 h).
    await db.from('push_tokens').delete().eq('user_id', target);
  }
  await db.from('admin_log').insert({
    admin_id: adminId,
    action: blocked ? 'block' : 'unblock',
    target_user: target,
    details: reason ? { reason } : null,
  });
  return json({ ok: true, blocked });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
    const userId = auth.user?.id;
    if (!userId) return json({ error: 'Connexion requise.' }, 401);

    const input = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const admin = await isAdmin(userId);
    if (input.action === 'whoami') return json({ admin });
    if (!admin) return json({ error: 'Accès réservé à l’administrateur.' }, 403);

    switch (input.action) {
      case 'overview':
        return await overview();
      case 'users':
        return await users(input);
      case 'block':
        return await block(userId, input);
      default:
        return json({ error: 'Action inconnue.' }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: 'Erreur serveur.' }, 500);
  }
});
