/**
 * Signature des devis à distance.
 *
 * 1. L'artisan crée une demande (table sign_requests) contenant un aperçu HTML du devis,
 *    le texte « Bon pour accord » et l'empreinte du devis. Un jeton secret est généré.
 * 2. Le client ouvre le lien (page web site/signer.html), relit le devis et signe.
 * 3. À la synchro suivante, l'app récupère la signature et l'enregistre sur le devis.
 */
import * as Crypto from 'expo-crypto';

import { computeTotals, formatMoney } from './money';
import { ensureNumber } from './numbering';
import { renderDocHtml } from './pdf';
import { consentText, fingerprintDoc } from './signature';
import { getState, setSignRequest, signDoc } from './store';
import { supabase } from './supabase';

const VALIDITY_DAYS = 30;

export const remoteSignAvailable = () => !!supabase && !!process.env.EXPO_PUBLIC_SITE_URL;

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** Crée (ou retrouve) le lien de signature d'un devis. Nécessite d'être connecté. */
export async function createSignRequest(docId: string): Promise<string> {
  const siteUrl = process.env.EXPO_PUBLIC_SITE_URL;
  if (!supabase || !siteUrl) throw new Error('La signature à distance n’est pas configurée.');
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) throw new Error('Connectez-vous (Réglages > Compte) pour envoyer un lien de signature.');

  const doc = await ensureNumber(docId);
  if (doc.type !== 'devis') throw new Error('Seul un devis peut être signé.');
  if (doc.signature) throw new Error('Ce devis est déjà signé.');
  if (doc.signRequest && new Date(doc.signRequest.expiresAt) > new Date()) return doc.signRequest.url;

  const { settings, clients } = getState();
  const client = clients.find((c) => c.id === doc.clientId);
  const ttc = formatMoney(computeTotals(doc, settings.vatExempt).ttc);
  const token = toHex(Crypto.getRandomBytes(32));
  const expiresAt = new Date(Date.now() + VALIDITY_DAYS * 86400000).toISOString();

  const { data, error } = await supabase
    .from('sign_requests')
    .insert({
      token,
      doc_id: doc.id,
      doc_number: doc.number,
      html: renderDocHtml(doc, client, settings),
      total_ttc: ttc,
      issuer_name: settings.companyName,
      consent: consentText(doc, ttc),
      fingerprint: await fingerprintDoc(doc, client, settings),
      expires_at: expiresAt,
    })
    .select('id, created_at')
    .single();
  if (error) {
    console.warn('[signature à distance] création impossible', error);
    throw new Error('Impossible de créer le lien. Vérifiez votre connexion.');
  }

  // Le jeton n'est placé que dans le fragment (#) : il n'apparaît pas dans les journaux du serveur web.
  const url = `${siteUrl.replace(/\/+$/, '')}/signer.html#t=${token}`;
  setSignRequest(doc.id, { id: data.id as string, url, createdAt: data.created_at as string, expiresAt });
  return url;
}

/** Annule le lien en cours : le devis redevient modifiable. */
export async function cancelSignRequest(docId: string) {
  const doc = getState().docs.find((d) => d.id === docId);
  if (!doc?.signRequest) return;
  if (supabase) {
    const { error } = await supabase.rpc('cancel_sign_request', { p_id: doc.signRequest.id });
    if (error) throw new Error('Annulation impossible. Vérifiez votre connexion.');
  }
  setSignRequest(docId, undefined);
}

/** Récupère les signatures faites à distance et les enregistre sur les devis. Appelé pendant la synchro. */
export async function applySignedRequests(): Promise<number> {
  if (!supabase) return 0;
  const { data, error } = await supabase
    .from('sign_requests')
    .select('id, doc_id, signer_name, signature, consent, signed_at, fingerprint, signer_ip')
    .eq('status', 'signed')
    .is('applied_at', null);
  if (error) throw error;

  let applied = 0;
  for (const r of data) {
    const doc = getState().docs.find((d) => d.id === r.doc_id);
    if (!doc) continue; // devis pas encore synchronisé sur cet appareil : on réessaiera
    if (!doc.signature) {
      const sig = r.signature as { paths: string[]; width: number; height: number };
      signDoc(doc.id, {
        signerName: r.signer_name as string,
        signedAt: new Date(r.signed_at as string).toISOString(),
        paths: sig.paths,
        width: Number(sig.width),
        height: Number(sig.height),
        fingerprint: r.fingerprint as string,
        consent: r.consent as string,
        method: 'remote',
        ip: (r.signer_ip as string | null) ?? undefined,
      });
      applied++;
    }
    await supabase.rpc('mark_sign_request_applied', { p_id: r.id });
  }
  return applied;
}
