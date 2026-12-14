# Devis Pro

Application mobile (Expo / React Native) de devis et factures pour artisans.

## Lancer l'app

```bash
npm install
npx expo start
```

Scanner le QR code avec **Expo Go** (Android / iOS).

## Fonctionnalités (MVP)

- Clients : création, recherche, édition
- Devis et factures : lignes de prestations, quantités/unités, TVA multi-taux (20 / 10 / 5,5 / 0 %) ou mode auto-entrepreneur (art. 293 B du CGI)
- Numérotation automatique et continue (`D-2026-0001`, `F-2026-0001`)
- Transformation d'un devis en facture en un tap
- Suivi des statuts (brouillon, envoyé, accepté, refusé, payé) et tableau de bord (encaissé / à encaisser)
- Génération PDF A4 et partage (WhatsApp, e-mail…)
- Données stockées localement (`expo-sqlite/kv-store`)
- Freemium : 5 documents/mois gratuits, puis abonnement Pro (simulé pour l'instant)

## Structure

- `src/app/` : écrans (Expo Router, onglets natifs)
- `src/lib/store.ts` : état et persistance
- `src/lib/money.ts` : calculs HT / TVA / TTC
- `src/lib/pdf.ts` : gabarit HTML du PDF

## Abonnements (RevenueCat)

Le code est dans `src/lib/purchases.ts` et l'écran d'abonnement dans `src/app/reglages/pro.tsx`. Sans clé, l'app passe en mode dev et l'abonnement est simulé.

1. Créer un compte sur revenuecat.com, puis un projet.
2. Créer un **entitlement** `pro` et une **offering** par défaut avec deux packages : mensuel (ex. 14,99 €) et annuel (ex. 119,99 €).
3. Copier `.env.example` en `.env` et y coller les clés publiques.
   - `EXPO_PUBLIC_RC_TEST_KEY` (Test Store) : achats simulés dans **Expo Go**.
   - `EXPO_PUBLIC_RC_IOS_KEY` / `EXPO_PUBLIC_RC_ANDROID_KEY` : vrais achats, à tester dans un **development build** (`npx eas-cli@latest build --profile development`).
4. Créer les produits d'abonnement dans App Store Connect et Google Play Console, puis les relier dans RevenueCat.

## Synchronisation en ligne (Supabase)

L'app reste utilisable sans compte. Une fois connecté (Réglages > Sauvegarder mes données en ligne), chaque modification est envoyée au serveur 2 s plus tard et les autres appareils la reçoivent à l'ouverture de l'app. En cas de conflit, la modification la plus récente l'emporte. Les compteurs de numérotation gardent toujours la valeur la plus haute.

Mise en place :
1. Créer un projet sur supabase.com, de préférence dans la **région Europe (Frankfurt ou Paris)**, comme l'annonce la politique de confidentialité.
2. Dans SQL Editor, exécuter **dans l'ordre** :
   - `supabase/migrations/0001_sync.sql` : table `records`, règles de sécurité RLS, fonction de suppression de compte ;
   - `supabase/migrations/0002_doc_numbers.sql` : compteurs de numérotation côté serveur ;
   - `supabase/migrations/0003_avoirs.sql` : ajout du préfixe `A-` pour les avoirs ;
   - `supabase/migrations/0004_remote_signature.sql` : signature des devis à distance ;
   - `supabase/migrations/0005_push_notifications.sql` : notification push quand un client signe ;
   - `supabase/migrations/0006_invoice_reminders.sql` : relances automatiques des factures impayées ;
   - `supabase/migrations/0007_online_payment.sql` : paiement en ligne des factures (Wave, Orange Money, carte) ;
   - `supabase/migrations/0008_paydunya.sql` : confirmation automatique des paiements via PayDunya.
   - `supabase/migrations/0009_einvoice.sql` : transmission des factures électroniques via B2Brouter.
   - `supabase/migrations/0010_received_invoices.sql` : réception des factures fournisseurs.
   - `supabase/migrations/0011_admin.sql` : console éditeur (administrateurs, statistiques, journal).
   - `supabase/migrations/0012_hardening.sql` : durcissement (fonctions internes non exposées).
3. Aller dans Authentication > Email Templates > **Magic Link** et mettre le code dans le message, par exemple `Votre code Devis Pro : {{ .Token }}`. Sans ça, l'utilisateur reçoit un lien au lieu d'un code.
4. Dans Authentication > SMTP, brancher un vrai fournisseur d'e-mails (Resend, Brevo…) avant la mise en production. Le SMTP intégré de Supabase est limité à quelques e-mails par heure.
5. Coller `EXPO_PUBLIC_SUPABASE_URL` et `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` dans `.env`.

L'identifiant du compte est aussi transmis à RevenueCat : l'abonnement Pro suit l'utilisateur sur tous ses appareils.

## Numérotation des devis et factures

- Un document est créé en **brouillon, sans numéro**. Il reçoit son numéro définitif au moment de son **émission** : premier envoi du PDF, ou passage à un statut autre que « Brouillon ». Supprimer un brouillon ne laisse donc aucun trou dans la séquence.
- Si l'utilisateur est **connecté**, c'est le serveur qui attribue le numéro (`allocate_doc_number`, opération atomique) : les numéros sont uniques et continus, même avec plusieurs appareils. Il faut alors une connexion Internet pour émettre un document.
- **Sans compte**, le compteur est local (un seul appareil, donc pas de conflit possible). À la création du compte, le serveur reprend à partir du dernier numéro local.
- Une **facture émise est verrouillée** : on ne peut plus la modifier ni la supprimer, seul son statut change (par exemple « Payé »). Pour la corriger ou l'annuler, on établit un **avoir**.

## Factures d'avoir

- On les crée depuis une facture émise, avec le bouton « Établir un avoir ». Par défaut, l'avoir reprend toutes les lignes (annulation totale). Pour un avoir partiel, il suffit d'ajuster ou de retirer des lignes.
- Ils ont leur propre numérotation (`A-2026-0001`), attribuée à l'émission comme pour les factures, puis sont verrouillés.
- Le PDF indique « AVOIR », la référence de la facture d'origine (numéro et date) et des montants négatifs.
- L'app prévient si le montant dépasse ce qui reste à créditer sur la facture.
- Les avoirs ne comptent pas dans la limite de l'offre gratuite. Dans le tableau de bord, un avoir remboursé est déduit de « Encaissé », et un avoir sur une facture non payée est déduit de « À encaisser ».

## Signature électronique des devis

- Sur un devis, le bouton « ✍️ Faire signer le client » numérote le devis s'il ne l'est pas encore, puis ouvre un écran plein écran à tendre au client. Le client y relit le récapitulatif et le total TTC, saisit son nom, coche « Bon pour accord » et signe au doigt.
- La signature est enregistrée sous forme de tracés vectoriels, avec la date, l'heure, le nom du signataire, le texte accepté et une **empreinte SHA-256** du contenu du devis. Le devis passe à « Accepté » et devient non modifiable.
- Le PDF affiche le bloc « BON POUR ACCORD », la signature, le nom, la date et l'empreinte.
### Signature à distance

- Le bouton « 📩 Envoyer un lien de signature » demande d'être connecté. Il crée la demande dans la table `sign_requests` (aperçu HTML du devis, texte « Bon pour accord », empreinte), puis ouvre le partage du téléphone (SMS, WhatsApp, e-mail) avec un message tout prêt.
- Le client ouvre `site/signer.html#t=<jeton>`. Il relit le devis (affiché dans un cadre isolé), saisit son nom, coche la case et signe au doigt ou à la souris. Le jeton fait 256 bits et n'est placé que dans le fragment `#` de l'URL, donc il n'apparaît pas dans les journaux du serveur web.
- Le client n'a accès qu'à deux fonctions SQL (`get_sign_request`, `submit_signature`), et seulement avec le jeton. L'artisan ne peut pas écrire une signature lui-même. Le serveur enregistre aussi l'adresse IP et le navigateur du signataire.
- À la synchronisation suivante (ouverture de l'app), la signature est automatiquement enregistrée sur le devis, qui passe à « Accepté ».
- Tant que la demande est en cours, le devis n'est plus modifiable. « Annuler la demande » désactive le lien et rend le devis modifiable. Le lien expire au bout de 30 jours.
- Mise en place : exécuter `0004_remote_signature.sql`, renseigner `EXPO_PUBLIC_SITE_URL` dans `.env`, lancer `npm run site` et héberger le dossier `site/`. La page lit l'URL et la clé publique Supabase depuis `.env` au moment de la génération.

### Notification quand le client signe

- Dès que le client signe, la base envoie une notification push à tous les téléphones de l'artisan : « Devis signé ✍️ – Marie Martin a signé le devis D-2026-0004 (1 440,00 € TTC) ». L'envoi passe par un trigger SQL et l'extension `pg_net`, qui appellent l'API Expo Push. Il n'y a aucun serveur à déployer.
- Toucher la notification ouvre le devis et lance la synchronisation, et la signature apparaît. Si l'app est ouverte, la synchronisation se lance dès la réception.
- L'autorisation est proposée après l'envoi du premier lien de signature, et elle est aussi disponible dans Réglages > Compte. Le jeton du téléphone est retiré à la déconnexion.
- Mise en place :
  1. Exécuter `0005_push_notifications.sql`, qui active `pg_net`.
  2. Lier le projet à EAS avec `npx eas-cli@latest init`. Cette commande ajoute `extra.eas.projectId` dans `app.json`, qui est nécessaire pour obtenir un jeton push.
  3. Configurer les identifiants push : clé APNs pour iOS et FCM pour Android (`npx eas-cli@latest credentials`, voir la doc Expo « Push notifications setup »).
  4. Tester sur un vrai téléphone avec un **development build** : les push distantes ne marchent pas dans Expo Go sur Android.
- Pour aller plus loin : lire les accusés de réception Expo (`getReceipts`) pour supprimer les jetons `DeviceNotRegistered`. Les requêtes envoyées sont visibles dans `net._http_response`, qui les garde 6 heures.

### Pays : Sénégal ou France

- Dans Réglages > Pays. Le Sénégal est choisi par défaut : montants en **FCFA** sans décimales, TVA 18 % / 10 % / 0 %, NINEA et RCCM, mention « TVA non applicable : entreprise non assujettie ». La France utilise l'euro, la TVA à 20 % / 10 % / 5,5 %, le SIRET et l'article 293 B du CGI.
- Le pays fixe la devise. Il ne peut donc plus changer dès qu'un document a été émis, sinon les montants passés seraient faux.
- Les paramètres de chaque pays sont dans `src/lib/country.ts`, et les montants passent par `formatMoney()` dans `src/lib/money.ts`.

### Paiement en ligne des factures (Wave, Orange Money, carte)

- L'artisan renseigne dans Réglages > Encaissement ses numéros **Wave** et **Orange Money**. Il peut aussi ajouter un **lien de paiement par carte** (PayDunya, PayTech, Stripe, SumUp…) et un IBAN, tous deux facultatifs.
- **L'argent va directement du client à l'artisan.** L'app et le serveur ne touchent jamais les fonds : il n'y a donc ni agrément de paiement, ni commission, ni compte marchand à ouvrir.
- Chaque facture émise reçoit un lien secret, `site/payer.html#t=<jeton>` (256 bits). Le bouton « 💳 Envoyer le lien de paiement » de la facture ouvre le partage (WhatsApp, SMS…) avec un message qui contient ce lien et les numéros.
- La page affiche le montant, la référence de la facture, les numéros Wave et Orange Money avec un bouton « Copier », et le bouton carte. Le client peut ensuite cliquer sur **« J'ai payé »** en indiquant le moyen utilisé, la référence de la transaction reçue par SMS et son nom.
- L'artisan reçoit alors une notification push « Paiement déclaré 💰 ». Sur la facture, il choisit « ✓ J'ai bien reçu le paiement », ce qui passe la facture à « Payée » et arrête les relances, ou « Je n'ai rien reçu », ce qui efface la déclaration et relance les rappels.
- Le PDF de la facture, les relances partagées et les e-mails de relance automatiques contiennent aussi le lien et les numéros.
- Mise en place : exécuter `0007_online_payment.sql`, renseigner `EXPO_PUBLIC_SITE_URL`, puis lancer `npm run site` et héberger `site/`, qui contient maintenant aussi `payer.html`. Le lien n'apparaît qu'une fois l'artisan connecté et la facture synchronisée.
- Sans compte marchand, le paiement déclaré par le client n'est pas vérifié automatiquement, car Wave et Orange Money n'ont pas d'API pour les comptes personnels. Pour une confirmation automatique, voir PayDunya ci-dessous.

### Confirmation automatique via PayDunya (compte marchand)

- L'artisan relie son compte marchand **PayDunya** dans Réglages > Encaissement > « ⚡ Paiement en ligne automatique ». Il colle sa clé principale, sa clé privée et son token, que PayDunya fournit dans « Intégrez notre API ».
- Les clés sont chiffrées dans le **Vault** Supabase (`connect_paydunya`). Ni l'app ni la page publique ne peuvent les relire : seule l'Edge Function y accède, via `merchant_keys_for()`, qui est réservée à `service_role`. Le mode test ou production est déduit du préfixe de la clé privée (`test_private_` ou `live_private_`).
- Sur la page de paiement, le client voit **« Payer 1 440 000 FCFA »**. L'Edge Function `paydunya` crée alors une facture PayDunya (`checkout-invoice/create`) et redirige le client vers PayDunya, où il paie par Wave, Orange Money, Free Money ou carte.
- **Vérification :** au retour du client, à la notification IPN de PayDunya et à chaque synchronisation de l'app, l'Edge Function interroge `checkout-invoice/confirm/{token}` avec les clés de l'artisan. Le contenu de l'IPN n'est jamais utilisé : seule cette réponse fait foi. Le paiement n'est validé que si les trois conditions sont réunies :
  - le statut est `completed` ;
  - le jeton correspond ;
  - le montant est au moins égal au montant dû.
- **Après validation :**
  - l'artisan reçoit la notification « Paiement reçu ✅ » ;
  - la facture passe automatiquement à « Payée », avec le reçu PayDunya ;
  - le PDF porte la mention « FACTURE ACQUITTÉE » ;
  - les relances s'arrêtent.
- Garde-fous :
  - une même session est réutilisée pendant 30 minutes ;
  - 20 sessions par facture et par jour au maximum ;
  - une vérification toutes les 5 secondes par session au maximum ;
  - le lien de redirection est vérifié et doit pointer vers `paydunya.com`.
- Mise en place :
  1. Exécuter `0008_paydunya.sql`.
  2. Déployer la fonction : `npx supabase functions deploy paydunya --no-verify-jwt`. Le fichier `supabase/config.toml` désactive déjà la vérification JWT, car la page publique et PayDunya appellent la fonction sans session.
  3. Tester avec des clés **de test** PayDunya (`test_private_…`), qui ouvrent le bac à sable, avant de passer aux clés de production.
- Le code de la fonction est en Deno, dans `supabase/functions/`. Il est exclu du `tsc` et du lint de l'app.

### Tableau de bord des encaissements

- Un onglet **Encaissements** regroupe les éléments suivants :
  - **Chiffres clés :** encaissé ce mois (avec l'écart par rapport au mois précédent), sur 12 mois et sur l'année, à encaisser, et en retard.
  - **Graphique par mois :** les montants encaissés sur les 12 derniers mois. Toucher une barre affiche le montant du mois.
  - **Répartition par moyen de paiement :** Wave, Orange Money, PayDunya, espèces, etc.
  - **Délai moyen de paiement.**
  - **Derniers encaissements.**
- Quand l'artisan marque une facture « Payée », l'app lui demande le moyen d'encaissement. La date (`paidAt`) et le moyen (`paidMethod`) sont enregistrés sur la facture. Les paiements PayDunya et les déclarations confirmées les remplissent automatiquement.
- Règles de calcul (`src/lib/cashflow.ts`) :
  - une facture payée compte pour son TTC moins ses avoirs non remboursés, ou pour le montant exact reçu via PayDunya ;
  - un avoir « Remboursé » est déduit au mois de son remboursement ;
  - les anciennes factures sans `paidAt` sont datées à leur dernière modification.

### Facturation électronique (Factur-X, EN 16931)

- **Format :** toute facture ou tout avoir émis se partage en PDF **Factur-X**, profil EN 16931. C'est un PDF/A-3 lisible qui contient aussi le XML CII `factur-x.xml`, attaché avec la relation `Alternative`, ainsi que les métadonnées XMP Factur-X et le profil couleur sRGB. Si la conversion échoue, l'app partage un PDF simple.
- **XML seul :** un bouton « Exporter le XML (EN 16931) » dans la carte 🧾 *Facture électronique* du document, pour une plateforme ou un logiciel comptable. La carte liste aussi les informations manquantes.
- **Nouvelles mentions :**
  - SIREN et n° TVA du client professionnel ;
  - n° TVA de l'entreprise ;
  - nature des opérations : biens, services ou mixte. Elle sert aussi de cadre de facturation `B1` / `S1` / `M1` dans le XML ;
  - option pour la TVA sur les débits ;
  - en France, mentions codifiées `PMD` (pénalités), `PMT` (indemnité de 40 €) et `AAB` (escompte).
- **Contenu du XML :** codes TVA `S` / `Z` / `E` (avec `VATEX-FR-FRANCHISE` pour la franchise en base), unités UN/ECE Rec. 20, IBAN ou mobile money comme moyen de paiement, et facture d'origine pour un avoir (`381`).
- **Code :** `src/lib/einvoice.ts` produit le XML, `src/lib/facturx.ts` construit le PDF/A-3 avec `pdf-lib`, et `src/lib/srgb-icc.ts` contient le profil sRGB.
- **Validation :** le XML des factures françaises passe sans erreur le XSD Factur-X 1.09 (EN 16931), le Schematron EN 16931 et le Schematron français *BR-FR Flux 2* fournis par la bibliothèque Python `factur-x`. Il reste un avertissement Peppol sur l'élément de livraison vide, que le schéma impose. Le PDF n'a pas encore été passé à **veraPDF** : à faire avant la mise en production.
- **Ce qui reste à faire :**
  - **Transmission (France) :** une facture entre professionnels devra passer par une **plateforme agréée** (émission obligatoire pour les TPE en septembre 2027). L'app produit le bon fichier, mais n'est pas elle-même une plateforme. L'étape suivante est de se connecter à l'API d'une plateforme agréée partenaire.
  - **Sénégal :** la DGID a posé le principe de la facture électronique, mais le format technique n'est pas publié. Le XML EN 16931 sert de base structurée en attendant. Les règles françaises (TVA en EUR, codes de taux) ne s'y appliquent pas.

**Conformité PDF/A-3** : veraPDF 1.30.4 (profil PDF/A-3B, détecté automatiquement) valide les Factur-X produits par `toFacturX` pour une facture avec TVA, un avoir et une facture en franchise. Le même PDF avant conversion est rejeté (clauses 6.1.3, 6.2.4.3, 6.6.2.1), ce qui confirme que la conversion fait le nécessaire. Les PDF de test ont été imprimés par le moteur Chromium d'Edge, et non par le moteur d'impression d'iOS ou d'Android.

### Transmission via plateforme agréée (B2Brouter, France)

**Fonctionnement**
- **Modèle éditeur :** Devis Pro détient une seule clé API B2Brouter, côté serveur uniquement. La fonction `einvoice` crée pour chaque artisan un compte B2Brouter (un par SIREN). Elle active ensuite le réglage `dgfip`, ce qui inscrit le SIREN à l'**annuaire de la DGFiP** et ouvre la réception (adresse Peppol `0225`). L'inscription est effective le lendemain matin.
- **Côté app :**
  - *Réglages › Facture électronique* : activation, réservée aux comptes Pro et connectés, avec le régime de TVA et un code de migration si le SIREN est déjà inscrit ailleurs.
  - Sur chaque facture émise à un client professionnel (SIREN renseigné) : « 📡 Transmettre via la plateforme agréée », puis le suivi du statut.
- **Envoi :** l'app construit la facture au format JSON de B2Brouter (`src/lib/einvoice-transmit.ts`). Elle reprend les mêmes données que le Factur-X : client avec son adresse d'annuaire `0225` = SIREN, mentions codifiées `PMD` / `PMT` / `AAB`, TVA `S` / `Z` / `E`, avoir rattaché à sa facture. Le serveur impose le type, la devise et le numéro, puis envoie avec `send_after_import`. B2Brouter génère lui-même le format réglementaire.
- **Statuts :** déposée, reçue, prise en charge, approuvée, en litige, refusée, encaissée. Ils arrivent par webhook signé (HMAC-SHA256) et sont **toujours relus par l'API** avant d'être enregistrés. Une relecture a aussi lieu à chaque synchro. Litige, refus et erreur déclenchent une notification push, avec les motifs donnés par le client.
- **Encaissement :** quand une facture transmise est marquée « Payée », l'encaissement est déclaré à B2Brouter (`POST /payments`, statut 212).
- **Garde-fous :** une facture n'est jamais transmise deux fois, sauf après une erreur. Limites : 200 envois par jour et par artisan, et une seule relecture de statut toutes les 5 minutes par facture. Un SIREN ne peut être rattaché qu'à un seul compte Devis Pro.

**Factures fournisseurs (réception)**
- Les factures reçues sur le compte B2Brouter de l'artisan sont recopiées dans `received_invoices`. Cela se fait à chaque synchro (au plus une fois toutes les 2 minutes, avec les 12 derniers mois la première fois) et à chaque webhook `received_invoice.*`. Le contenu de ces webhooks n'est pas documenté ; ils servent seulement de signal pour relire la liste.
- Une notification push signale chaque nouvelle facture. L'historique récupéré à la première synchro n'en déclenche pas.
- Écran *Documents › 📥 Factures fournisseurs* :
  - liste « À traiter / Toutes » avec le montant en attente ;
  - détail avec les lignes, la TVA et l'IBAN, chargés à l'ouverture, et le PDF lisible (`/as/pdf.invoice`) ;
  - réponses : **Approuver**, **Contester** (motif libre, statut « En litige »), **Refuser** (l'un des 13 motifs DGFiP, définitif) et **J'ai payé** (statut « Payée »).
  - Chaque réponse passe par `POST /invoices/{id}/mark_as`, puis l'état est relu.

**Mise en service**
1. Exécuter les migrations `0009_einvoice.sql` et `0010_received_invoices.sql`.
2. Ouvrir un compte développeur B2Brouter. Pour la recette DGFiP, demander l'accès *staging* sur app-staging.b2brouter.net. Pour plus de 100 entreprises, prendre l'offre éditeur (eDocSync) auprès de B2Brouter.
3. Déclarer les secrets :
   ```bash
   supabase secrets set B2BROUTER_API_KEY=… B2BROUTER_BASE_URL=https://api-staging.b2brouter.net
   supabase functions deploy einvoice --no-verify-jwt
   ```
4. Créer le webhook une seule fois, puis enregistrer le `signing_secret` renvoyé, qui n'est affiché qu'à la création :
   ```bash
   curl -X POST "$B2BROUTER_BASE_URL/web_hooks" -H "X-B2B-API-Key: $KEY" -H "X-B2B-API-Version: 2026-06-26" \
     -H "Content-Type: application/json" \
     -d '{"web_hook":{"url":"https://<projet>.supabase.co/functions/v1/einvoice?webhook=1","events":["issued_invoice.state_change","received_invoice.created","received_invoice.state_change"]}}'
   supabase secrets set B2BROUTER_WEBHOOK_SECRET=<signing_secret>
   ```

**À valider en staging avant la production**

Le code suit la documentation et la spécification OpenAPI de B2Brouter (version 2026-06-26). Il n'a pas encore été testé contre leur API. Points à confirmer :
- l'enveloppe `{"account": …}` de `POST /accounts` ;
- les champs d'avoir (`is_credit_note`, `amended_number`) ;
- la réponse de création d'une facture ;
- pour les factures reçues : la forme du détail (`?include=lines` ; la spécification annonce une redirection 302), le nom du champ des lignes et du compte bancaire, et le corps exact de `mark_as` (`dispute`, `payment_date`).

La fonction, les tables et les droits sont testés en local, avec une fausse API B2Brouter et une base PGlite.

### Export comptable

- Écran **Encaissements › Export comptable**. On choisit la période : ce mois-ci, le mois dernier, le trimestre en cours ou le précédent, l'année en cours ou la précédente.
- Deux fichiers CSV se partagent depuis le téléphone (e-mail, WhatsApp, Drive…) :
  - **Journal des ventes** : les factures et avoirs émis, classés par date d'émission. Chaque ligne donne la TVA par taux, les totaux HT, TVA et TTC, le statut, la date et le moyen d'encaissement. Les avoirs sont en négatif et une ligne TOTAL termine le fichier.
  - **Encaissements** : les factures payées et les avoirs remboursés, classés par date de paiement, avec le moyen et le reçu PayDunya.
- Le format est prévu pour Excel en français : séparateur `;`, virgule décimale, dates JJ/MM/AAAA et UTF‑8 avec BOM.
- Les brouillons ne sont jamais exportés. Une cellule qui commence par `=`, `+`, `-` ou `@` est neutralisée, pour qu'un tableur ne l'exécute pas comme une formule.
- Le code est dans `src/lib/accounting-export.ts` (calculs purs) et `src/lib/share-file.ts` (écriture du fichier puis partage).

### Relances des factures impayées

- Une facture est **en retard** quand elle est émise et envoyée, non payée, qu'il reste un montant dû (après avoirs) et que la date d'échéance est passée. L'échéance est la date de la facture plus son délai.
- Le tableau de bord affiche un bandeau « N factures en retard » avec le total dû. Le filtre « En retard » liste ces factures, et chacune affiche son nombre de jours de retard.
- Sur la facture, la carte « Paiement » montre l'échéance, le reste dû, l'historique des relances et le bouton **📣 Relancer**. Ce bouton ouvre le partage (SMS, WhatsApp, e-mail) avec un message prêt. Le ton monte en 3 niveaux : rappel courtois, 2e rappel, puis mise en demeure avec les pénalités et l'indemnité de 40 €.
- **Relances automatiques par e-mail** (Pro, compte requis) : dans Réglages > Relances des impayés. Chaque matin, une tâche `pg_cron` envoie les rappels dus à J+1, J+8 et J+15 après l'échéance, avec au moins 7 jours entre deux rappels et 50 par jour et par compte au maximum. L'envoi passe par l'API Resend via `pg_net`. L'e-mail porte le nom de l'artisan, et les réponses vont sur son adresse.
- L'app envoie au serveur un résumé de chaque facture émise (table `receivables`), seulement quand il a changé. Une facture marquée « Payée » ou soldée par avoir n'est plus relancée. Si l'e-mail du client change, le cycle repart du début.
- Mise en place :
  1. Créer un compte [Resend](https://resend.com) et vérifier un domaine d'envoi.
  2. Dans Supabase, stocker deux secrets dans le Vault :
     `select vault.create_secret('re_…', 'resend_api_key');`
     `select vault.create_secret('Devis Pro <relances@votre-domaine.fr>', 'reminder_from');`
  3. Exécuter `0006_invoice_reminders.sql`, qui active `pg_cron` et planifie la tâche `devis-pro-relances` à 8 h UTC, soit 8 h à Dakar.
  4. Test manuel : `select public.send_due_reminders();` renvoie le nombre d'e-mails envoyés. Les réponses de Resend sont visibles dans `net._http_response`.
- Limites : le serveur ne relance qu'avec les informations reçues lors de la dernière synchronisation. Une facture payée mais marquée « Payée » sur un téléphone resté hors ligne peut donc encore être relancée. Le texte de l'e-mail prévoit ce cas (« si vous avez déjà réglé… »).

- Juridiquement, c'est une **signature électronique simple** (eIDAS, art. 1366-1367 du Code civil). Elle suffit pour un devis entre professionnel et client. Pour une valeur probante renforcée, il faudrait un prestataire de signature avancée (Yousign, Docusign…).

## Personnalisation (logo et couleur)

Dans *Réglages › Personnalisation*, l'artisan peut ajouter son logo et choisir une couleur parmi 7 :
- **Logo** : choisi dans la photothèque (`expo-image-picker`), puis réduit à 400 px de large (`expo-image-manipulator`). Il est stocké en PNG, ou en JPEG compressé si l'image est trop lourde, avec une limite d'environ 150 Ko. Il est synchronisé avec les réglages et placé en tête des devis et factures.
- **Couleur** : elle remplace le bleu dans l'app (boutons, onglets) et colore le titre et le tableau des PDF. Chaque couleur a une variante pour le mode clair et une pour le mode sombre, toutes avec un contraste ≥ 4,5:1.
- **Sécurité** : seuls une clé de couleur connue et un logo `data:image/png|jpeg;base64` validé sont insérés dans le PDF, jamais du texte libre.
- **Conformité** : un Factur-X avec logo PNG transparent passe veraPDF (PDF/A-3B).

## Console éditeur (administration)

Elle est réservée aux comptes inscrits dans `public.admins`. Pour eux, une carte « 🛠️ Console éditeur » apparaît en haut des Réglages.
- **Chiffres clés** :
  - comptes (total, nouveaux, actifs sur 30 jours, bloqués) ;
  - abonnés Pro, tels que déclarés par l'app : RevenueCat reste la référence pour le chiffre d'affaires ;
  - devis et factures des 30 derniers jours, répartition par pays ;
  - comptes PayDunya reliés, facture électronique active.
- **Comptes** : recherche par e-mail ou nom d'entreprise, 50 par page. Pour chaque compte : e-mail, pays, dates d'inscription et de dernière connexion, nombre de documents et de factures, dernière activité.
- **Blocage et déblocage** :
  - le blocage passe par le bannissement Supabase Auth : connexion et synchronisation deviennent impossibles, les appareils sont déconnectés en moins d'une heure, et les jetons de notification sont supprimés ;
  - les données sont conservées ;
  - chaque action est journalisée dans `admin_log` ;
  - on ne peut bloquer ni soi-même ni un autre administrateur.
- **Sécurité** :
  - les statistiques passent par la fonction `admin`, qui vérifie l'appelant à chaque requête ;
  - les fonctions SQL `admin_overview` et `admin_users` ne sont exécutables que par `service_role` ;
  - la console ne montre ni le contenu des documents ni les clients des artisans.

**Mise en service**
1. Exécuter `0011_admin.sql`, puis déployer : `supabase functions deploy admin --no-verify-jwt`.
2. Se connecter une fois dans l'app avec votre adresse e-mail, puis vous déclarer administrateur dans le SQL Editor de Supabase :
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'votre@email.com';
   ```
3. Relancer l'app : la console apparaît dans Réglages.

## CGU et confidentialité

- Le texte se trouve dans un seul fichier, `src/lib/legal-content.ts`. Remplir les champs `[À COMPLÉTER]` de `EDITOR`.
- Dans l'app, les pages s'ouvrent depuis Réglages > Informations légales et en bas de l'écran d'abonnement (obligatoire chez Apple).
- Pour les pages web, lancer `npm run site` : les fichiers sont générés dans `site/`, avec aussi la page de signature à distance. Les héberger (GitHub Pages, Vercel, Netlify…), puis coller les URL dans `EDITOR.termsUrl` / `privacyUrl`, dans App Store Connect (Privacy Policy URL + EULA) et dans Google Play Console.
- Ce texte est un modèle : il doit être relu par un juriste avant publication.

## Prochaines étapes

1. Recette B2Brouter en staging (comptes, envoi, réception, réponses, webhooks)
2. Contrôle veraPDF sur un PDF exporté depuis un vrai téléphone iOS et Android (le moteur d'impression diffère du test local)
3. Format DGID (Sénégal) dès sa publication
