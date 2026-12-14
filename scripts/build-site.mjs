// Génère le site web statique de l'app (à héberger tel quel : GitHub Pages, Vercel, Netlify…) :
// - cgu.html et confidentialite.html, depuis src/lib/legal-content.ts (même texte que dans l'app) ;
// - signer.html, la page où le client signe un devis à distance (config Supabase lue dans .env) ;
// - payer.html, la page où le client paie une facture (Wave, Orange Money, carte).
// Usage : npm run site   — Sortie : site/
// Nécessite Node 22.18+ (exécution native des fichiers .ts).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EDITOR, LEGAL_DOCS } from '../src/lib/legal-content.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'site');
mkdirSync(out, { recursive: true });

const esc = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const page = (title, body) => `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(EDITOR.appName)}</title>
<style>
  :root { color-scheme: light dark; --tint: #1f4fd1; --muted: #60646c; }
  @media (prefers-color-scheme: dark) { :root { --tint: #6b8cff; --muted: #b0b4ba; } }
  body { font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 28px; line-height: 1.2; margin: 0 0 8px; }
  h2 { font-size: 18px; margin: 32px 0 8px; }
  .muted { color: var(--muted); font-size: 14px; }
  a { color: var(--tint); }
  nav { margin-bottom: 32px; font-weight: 600; }
  nav a { margin-right: 16px; text-decoration: none; }
</style>
</head>
<body>
<nav><a href="index.html">${esc(EDITOR.appName)}</a><a href="cgu.html">CGU</a><a href="confidentialite.html">Confidentialité</a></nav>
${body}
</body>
</html>
`;

for (const doc of LEGAL_DOCS) {
  const body = `<h1>${esc(doc.title)}</h1>
<p class="muted">Dernière mise à jour : ${esc(EDITOR.lastUpdate)}</p>
<p>${esc(doc.intro)}</p>
${doc.sections
  .map((s) => `<h2>${esc(s.title)}</h2>\n${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('\n')}`)
  .join('\n')}`;
  writeFileSync(join(out, `${doc.slug}.html`), page(doc.title, body));
}

writeFileSync(
  join(out, 'index.html'),
  page(
    'Informations légales',
    `<h1>${esc(EDITOR.appName)}</h1>
<p>Devis et factures pour artisans, depuis votre téléphone.</p>
<ul>${LEGAL_DOCS.map((d) => `<li><a href="${d.slug}.html">${esc(d.title)}</a></li>`).join('')}</ul>
<p class="muted">Contact : ${esc(EDITOR.email)}</p>`,
  ),
);

// ---------- Page de signature à distance ----------
const supabaseUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
let supabaseOrigin = "'none'";
try {
  if (supabaseUrl) supabaseOrigin = new URL(supabaseUrl).origin;
} catch {
  console.warn('⚠️  EXPO_PUBLIC_SUPABASE_URL invalide');
}
// JSON.stringify + échappement de « < » : sûr à injecter dans un <script>.
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
// Pages publiques : signature à distance des devis, paiement des factures.
for (const page of ['signer', 'payer']) {
  const html = readFileSync(join(root, 'scripts', `${page}-template.html`), 'utf8')
    .replaceAll('__SUPABASE_URL_JSON__', js(supabaseUrl))
    .replaceAll('__SUPABASE_KEY_JSON__', js(supabaseKey))
    .replaceAll('__SUPABASE_ORIGIN__', supabaseOrigin)
    .replaceAll('__APP_NAME__', esc(EDITOR.appName));
  writeFileSync(join(out, `${page}.html`), html);
}
if (!supabaseUrl || !supabaseKey) {
  console.warn('⚠️  Supabase non configuré dans .env : signer.html et payer.html afficheront « Service indisponible ».');
}

const todo = JSON.stringify(EDITOR).includes('[À COMPLÉTER');
console.log(`Pages générées dans ${out}`);
if (todo) console.warn('⚠️  Des champs « [À COMPLÉTER] » restent à remplir dans src/lib/legal-content.ts');
