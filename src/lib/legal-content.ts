/**
 * Contenu des CGU et de la politique de confidentialité.
 *
 * Source unique : utilisé par les écrans de l'app ET par `scripts/build-site.mjs`
 * qui génère les pages web à héberger (URL demandées par l'App Store et Google Play).
 *
 * ⚠️ Remplacez toutes les valeurs « [À COMPLÉTER] » de EDITOR avant publication.
 * Ce texte est un modèle : faites-le relire par un professionnel du droit.
 *
 * Pas d'import dans ce fichier : il doit rester exécutable directement par Node.
 */

export const EDITOR = {
  appName: 'Devis Pro',
  legalName: 'Aly Thiobane',
  status: 'entrepreneur individuel',
  address: 'à Pikine, Sénégal',
  /** Laisser vide tant que l’entreprise n’est pas immatriculée : la mention est alors omise. */
  rccm: '',
  ninea: '',
  email: 'alythiobane04@gmail.com',
  /** URL publiques des pages générées (à renseigner une fois hébergées). */
  termsUrl: 'https://devis-pro-eight.vercel.app/cgu.html',
  privacyUrl: 'https://devis-pro-eight.vercel.app/confidentialite.html',
  lastUpdate: '16 décembre 2026',
};

export interface LegalSection {
  title: string;
  paragraphs: string[];
}

export interface LegalDoc {
  slug: 'cgu' | 'confidentialite';
  title: string;
  intro: string;
  sections: LegalSection[];
}

const E = EDITOR;

export const TERMS: LegalDoc = {
  slug: 'cgu',
  title: 'Conditions générales d’utilisation et de vente',
  intro: `Les présentes conditions régissent l’utilisation de l’application mobile ${E.appName} (ci-après « l’Application ») et la souscription à l’abonnement Pro. En utilisant l’Application, vous acceptez ces conditions.`,
  sections: [
    {
      title: '1. Éditeur',
      paragraphs: [
        `L’Application est éditée par ${E.legalName}, ${E.status} établi au Sénégal, domicilié ${E.address}` +
          (E.rccm ? `, immatriculé au Registre du commerce et du crédit mobilier (RCCM) sous le numéro ${E.rccm}` : '') +
          (E.ninea ? `, NINEA ${E.ninea}` : '') +
          '.',
        `Contact : ${E.email}. Directeur de la publication : ${E.legalName}.`,
      ],
    },
    {
      title: '2. Objet du service',
      paragraphs: [
        `${E.appName} permet aux professionnels (artisans, indépendants, TPE) de gérer leurs clients et d’établir des devis et des factures au format PDF, puis de les partager.`,
        'L’Application permet de recueillir sur l’appareil la signature du client sur un devis. Il s’agit d’une signature électronique simple au sens du règlement européen eIDAS (n° 910/2014) et des articles 1366 et 1367 du Code civil : nom du signataire, tracé, date, heure et empreinte numérique du devis sont conservés comme éléments de preuve. Elle ne constitue pas une signature électronique avancée ou qualifiée. Pour les entreprises établies au Sénégal, cette signature relève de la loi n° 2008-08 du 25 janvier 2008 sur les transactions électroniques.',
        'Paiement des factures : l’Application peut afficher, sur les factures et sur une page de paiement accessible par un lien personnel, les moyens de paiement de l’utilisateur (numéros Wave et Orange Money, lien de paiement par carte, IBAN). Les paiements sont effectués directement du client vers l’utilisateur, auprès des opérateurs concernés : l’éditeur n’encaisse, ne détient et ne transfère aucun fonds et n’est pas partie au paiement. La déclaration « J’ai payé » faite par le client sur cette page n’est qu’une information : il appartient à l’utilisateur de vérifier la réception effective des fonds avant de marquer la facture comme payée.',
        'Paiement en ligne via PayDunya : l’utilisateur qui dispose d’un compte marchand PayDunya peut le relier à l’Application. Ses clients paient alors sur la plateforme PayDunya (Wave, Orange Money, carte…), selon les conditions et tarifs que l’utilisateur a acceptés auprès de PayDunya ; les fonds sont versés sur le compte PayDunya de l’utilisateur. L’Application se contente de créer la demande de paiement et de vérifier son statut auprès de PayDunya pour marquer la facture comme payée. L’éditeur n’est pas partie au contrat entre l’utilisateur et PayDunya et ne répond pas des incidents propres à PayDunya ou aux opérateurs de paiement.',
        'Facture électronique (France) : l’utilisateur qui active la transmission autorise l’éditeur à ouvrir en son nom un compte auprès de B2Brouter, plateforme agréée par l’administration fiscale, et à inscrire son SIREN à l’annuaire de la DGFiP. Les factures qu’il choisit de transmettre sont déposées par B2Brouter sur la plateforme de son client, et les encaissements correspondants sont déclarés. L’utilisateur reste seul responsable du contenu de ses factures et du respect de ses obligations fiscales ; une facture transmise ne peut plus être retirée et se corrige par un avoir. L’éditeur ne répond pas des indisponibilités propres à la plateforme agréée ou au portail public de facturation.',
        'Le devis peut aussi être signé à distance : l’utilisateur envoie à son client un lien personnel et secret, valable 30 jours. L’utilisateur est responsable de l’envoi de ce lien au bon destinataire.',
        'L’Application est un outil d’aide à la rédaction. L’utilisateur reste seul responsable du contenu de ses documents (prix, taux de TVA, mentions légales obligatoires, numérotation, conservation) et de leur conformité à la réglementation qui lui est applicable, notamment fiscale.',
      ],
    },
    {
      title: '3. Accès au service',
      paragraphs: [
        'L’Application est téléchargeable gratuitement sur l’App Store et Google Play. Elle est destinée à un usage professionnel par des personnes majeures.',
        'L’Application peut être utilisée sans compte : les données sont alors enregistrées uniquement sur l’appareil de l’utilisateur.',
        'L’utilisateur peut créer un compte, à l’aide de son adresse e-mail, pour sauvegarder ses données en ligne et les synchroniser entre ses appareils. Il s’engage à fournir une adresse valide et à garder l’accès à sa messagerie confidentiel. Il peut supprimer son compte à tout moment depuis l’Application (Réglages > Compte).',
        'L’éditeur peut suspendre un compte en cas d’utilisation frauduleuse ou contraire aux présentes conditions, ou d’atteinte à la sécurité du service. Pendant la suspension, la connexion et la synchronisation sont impossibles ; les données sont conservées et l’utilisateur peut en demander l’export ou la suppression en écrivant à l’éditeur.',
      ],
    },
    {
      title: '4. Offre gratuite et abonnement Pro',
      paragraphs: [
        `L’offre gratuite permet de créer un nombre limité de documents par mois. L’abonnement Pro, mensuel ou annuel, donne accès à la création illimitée de documents.`,
        'Le prix de l’abonnement est indiqué dans l’Application avant la souscription, toutes taxes comprises, dans la devise de votre boutique d’applications.',
        'Le paiement est effectué via votre compte Apple (App Store) ou Google (Google Play) au moment de la confirmation de l’achat. L’éditeur n’a jamais accès à vos coordonnées bancaires.',
      ],
    },
    {
      title: '5. Renouvellement et résiliation',
      paragraphs: [
        'L’abonnement est renouvelé automatiquement pour une période identique, sauf résiliation au moins 24 heures avant la fin de la période en cours. Le compte est débité du renouvellement dans les 24 heures précédant la fin de la période.',
        'Vous pouvez gérer ou résilier votre abonnement à tout moment depuis les réglages de votre compte Apple ou Google. La résiliation prend effet à la fin de la période en cours ; aucun remboursement au prorata n’est effectué pour la période entamée.',
        'Les demandes de remboursement sont traitées par Apple ou Google selon leurs propres conditions.',
      ],
    },
    {
      title: '6. Droit de rétractation',
      paragraphs: [
        'L’abonnement est souscrit par un professionnel pour les besoins de son activité ; le droit de rétractation prévu par le Code de la consommation ne s’applique pas, sauf dans les cas où la loi l’étend aux professionnels.',
        'Si vous êtes un consommateur résidant dans l’Union européenne, vous reconnaissez qu’en accédant immédiatement aux fonctionnalités Pro, vous demandez l’exécution du service avant la fin du délai de rétractation de 14 jours et renoncez à ce droit, dans les conditions prévues par la loi de votre pays (en France, l’article L221-28 du Code de la consommation).',
      ],
    },
    {
      title: '7. Données et sauvegarde',
      paragraphs: [
        'Sans compte, les clients, devis et factures sont stockés uniquement sur votre appareil : en cas de suppression de l’Application, de perte ou de changement d’appareil, ils peuvent être définitivement perdus.',
        'Avec un compte, les données sont sauvegardées en ligne et synchronisées. L’éditeur met en œuvre des moyens raisonnables pour assurer cette sauvegarde, sans garantie d’absence de perte. La suppression du compte entraîne l’effacement définitif des données en ligne.',
        'Dans tous les cas, l’Application n’est pas un système d’archivage légal : il vous appartient de conserver vos factures pendant la durée imposée par la loi (10 ans), par exemple en exportant les PDF.',
        'Le traitement des données personnelles est décrit dans la Politique de confidentialité.',
      ],
    },
    {
      title: '8. Responsabilité',
      paragraphs: [
        'L’éditeur s’efforce d’assurer le bon fonctionnement de l’Application mais ne garantit pas qu’elle sera exempte d’erreurs ou d’interruptions.',
        'Dans les limites autorisées par la loi, la responsabilité de l’éditeur ne saurait être engagée en cas de perte de données, d’erreur dans un document établi par l’utilisateur, ou de dommage indirect (perte de chiffre d’affaires, de clientèle, etc.). En tout état de cause, elle est limitée au montant payé par l’utilisateur au cours des douze derniers mois.',
      ],
    },
    {
      title: '9. Propriété intellectuelle',
      paragraphs: [
        'L’Application, son code, son interface et ses marques sont la propriété de l’éditeur. Vous bénéficiez d’un droit d’utilisation personnel, non exclusif et non transférable, limité à l’usage prévu de l’Application.',
        'Les documents que vous créez vous appartiennent.',
      ],
    },
    {
      title: '10. Modification des conditions',
      paragraphs: [
        'L’éditeur peut modifier les présentes conditions. La version applicable est celle disponible dans l’Application à la date d’utilisation. En cas de modification substantielle, les utilisateurs en seront informés dans l’Application.',
      ],
    },
    {
      title: '11. Droit applicable et litiges',
      paragraphs: [
        'Les présentes conditions sont soumises au droit sénégalais et aux Actes uniformes de l’OHADA. En cas de litige, une solution amiable sera recherchée en priorité en écrivant à ' + E.email + '.',
        'À défaut d’accord amiable, les juridictions compétentes de Dakar sont seules compétentes pour les litiges entre professionnels.',
        'Si vous êtes un consommateur résidant dans un autre pays, notamment dans l’Union européenne, vous conservez la protection que vous accordent les règles impératives de la loi de votre pays de résidence, et vous pouvez saisir les tribunaux de ce pays.',
      ],
    },
  ],
};

export const PRIVACY: LegalDoc = {
  slug: 'confidentialite',
  title: 'Politique de confidentialité',
  intro: `Cette politique explique quelles données sont traitées lorsque vous utilisez ${E.appName}, pourquoi, et quels sont vos droits au titre de la loi sénégalaise n° 2008-12 du 25 janvier 2008 sur la protection des données à caractère personnel et, pour les utilisateurs situés dans l’Union européenne, du Règlement général sur la protection des données (RGPD).`,
  sections: [
    {
      title: '1. Responsable du traitement',
      paragraphs: [
        `Le responsable du traitement est ${E.legalName}, domicilié ${E.address}. Contact pour toute question relative à vos données : ${E.email}.`,
      ],
    },
    {
      title: '2. Données enregistrées sur votre appareil',
      paragraphs: [
        'Les informations de votre entreprise (nom, NINEA ou SIRET, adresse, coordonnées, IBAN), vos clients (nom, téléphone, e-mail, adresse), vos devis et factures, ainsi que les signatures recueillies sur les devis (nom du signataire, tracé de la signature, date et heure, empreinte du devis) sont enregistrés sur votre appareil.',
        'Signature à distance : lorsque vous envoyez un lien de signature, un aperçu du devis est hébergé en ligne et accessible uniquement aux personnes disposant du lien, pendant 30 jours au plus. Lorsque votre client signe, nous enregistrons son nom, le tracé de sa signature, la date et l’heure, son adresse IP et le type de navigateur utilisé, afin de constituer la preuve de son accord. Ces éléments sont conservés tant que votre compte existe.',
        'Relances des factures impayées : si vous activez les relances automatiques, les informations nécessaires à l’envoi des rappels (numéro, date, échéance et reste dû de chaque facture émise, nom et e-mail du client, vos coordonnées et votre IBAN) sont transmises à notre serveur. Les e-mails sont envoyés par notre prestataire Resend (Resend, Inc., États-Unis) au nom de votre entreprise ; l’historique des relances (date, niveau, destinataire) est conservé tant que votre compte existe. Il vous appartient d’informer vos clients de ces rappels, par exemple dans vos conditions de paiement.',
        'Paiement en ligne : la page de paiement d’une facture affiche le numéro, la date, l’échéance et le montant de la facture, le nom de votre client, vos coordonnées et vos moyens de paiement (Wave, Orange Money, lien carte, IBAN), à toute personne disposant du lien. Lorsque votre client signale un paiement, nous enregistrons le moyen utilisé, la référence de transaction, le nom indiqué, la date et l’adresse IP. Ces informations sont effacées lorsque la facture est marquée payée ou lorsque vous contestez la déclaration.',
        'Compte marchand PayDunya : si vous reliez votre compte, vos clés d’API PayDunya sont chiffrées dans le coffre-fort (Vault) de notre hébergeur et ne sont utilisées que par notre serveur, pour créer les demandes de paiement de vos factures et en vérifier le statut. Elles ne sont jamais réaffichées et sont effacées dès que vous déliez le compte ou supprimez votre compte. Pour chaque paiement, nous conservons le montant, le statut, le nom et le téléphone du payeur transmis par PayDunya et le lien du reçu. Le paiement lui-même est traité par PayDunya (PAYDUNYA SA, Sénégal), selon sa propre politique de confidentialité.',
        'Facture électronique (France) : si vous activez la transmission, notre serveur communique à B2Brouter, plateforme agréée par l’administration fiscale, l’identité de votre entreprise (nom, SIREN, n° de TVA, adresse, e-mail, téléphone, régime de TVA) pour créer votre compte et vous inscrire à l’annuaire de la DGFiP, puis, pour chaque facture que vous transmettez, son contenu et les coordonnées professionnelles de votre client (nom, SIREN, adresse, e-mail). B2Brouter transmet ces données à la plateforme de votre client et à l’administration fiscale, comme la loi l’impose. Nous conservons le statut de chaque facture transmise (déposée, approuvée, refusée, encaissée…) et les motifs indiqués par votre client. Les factures que vos fournisseurs vous adressent par la plateforme sont recopiées sur notre serveur (fournisseur, numéro, dates, montants, lignes, coordonnées bancaires) pour que vous puissiez les consulter et y répondre ; vos réponses (approbation, litige, refus, paiement) sont transmises au fournisseur et à l’administration fiscale par B2Brouter.',
        'Notifications : si vous les autorisez, un identifiant technique de notification propre à votre téléphone est associé à votre compte, afin de vous prévenir lorsqu’un client signe un devis. Les notifications sont acheminées par le service Expo (650 Industries, Inc., États-Unis) puis par Apple ou Google ; elles contiennent le nom du signataire, le numéro et le montant du devis. Vous pouvez les désactiver à tout moment dans les réglages de votre téléphone ; l’identifiant est supprimé à la déconnexion.',
        'Si vous n’utilisez pas de compte, ces données ne quittent pas votre appareil et l’éditeur n’y a pas accès.',
        'Vous êtes responsable de traitement pour les données de vos propres clients que vous saisissez dans l’Application ; pour leur sauvegarde en ligne, l’éditeur agit en tant que sous-traitant (article 28 du RGPD) et ne les utilise à aucune autre fin.',
        'Lorsque vous partagez un PDF (e-mail, messagerie…), il est transmis par l’application que vous choisissez, selon ses propres conditions.',
      ],
    },
    {
      title: '3. Compte et sauvegarde en ligne (facultatif)',
      paragraphs: [
        'Si vous créez un compte, nous traitons votre adresse e-mail (pour vous identifier et vous envoyer les codes de connexion) ainsi qu’une copie de vos données (entreprise, logo, clients, devis, factures) afin de les sauvegarder et de les synchroniser entre vos appareils.',
        'Ces données sont hébergées par Supabase (Supabase, Inc.) sur des serveurs situés dans l’Union européenne, chiffrées en transit, et isolées de sorte que seul votre compte y accède.',
        'Pour l’assistance, la lutte contre la fraude et le suivi du service, l’administrateur de Devis Pro dispose d’une console qui affiche, pour chaque compte, l’adresse e-mail, les dates d’inscription et de dernière connexion, le nom et le pays de l’entreprise, l’indication d’un abonnement Pro et le nombre de documents créés. Elle ne donne accès ni au contenu de vos devis et factures, ni à vos clients. Chaque suspension de compte y est journalisée.',
        'Base légale : exécution du contrat. Durée de conservation : tant que le compte existe. La suppression du compte depuis l’Application efface immédiatement le compte et les données en ligne ; les sauvegardes techniques de l’hébergeur sont écrasées dans un délai maximal de 30 jours.',
      ],
    },
    {
      title: '4. Données liées aux abonnements',
      paragraphs: [
        'Pour gérer l’abonnement Pro, l’Application utilise le service RevenueCat (RevenueCat, Inc., États-Unis), qui reçoit : un identifiant anonyme généré par l’Application (ou, si vous êtes connecté, l’identifiant technique de votre compte, sans votre e-mail), l’historique de vos achats et abonnements dans l’Application (produit, date, prix, devise, pays de la boutique), ainsi que des informations techniques (modèle et système de l’appareil, version de l’Application).',
        'Les paiements sont traités par Apple ou Google. Nous ne recevons ni votre nom, ni votre adresse e-mail, ni vos coordonnées bancaires.',
        'Base légale : exécution du contrat (fourniture de l’abonnement). Durée de conservation : pendant la durée de l’abonnement puis jusqu’à 3 ans, ou plus longtemps lorsque la loi l’impose (obligations comptables : 10 ans).',
      ],
    },
    {
      title: '5. Transferts de données hors du Sénégal',
      paragraphs: [
        'Les données sauvegardées en ligne sont hébergées dans l’Union européenne, qui assure un niveau de protection des données reconnu.',
        'Supabase, RevenueCat, Expo, Resend, PayDunya, B2Brouter, Apple et Google peuvent, pour certaines opérations techniques, traiter des données aux États-Unis. Ces transferts sont encadrés par le Data Privacy Framework UE–États-Unis et/ou par les clauses contractuelles types de la Commission européenne.',
      ],
    },
    {
      title: '6. Ce que nous ne faisons pas',
      paragraphs: [
        'L’Application ne contient pas de publicité, n’utilise pas d’outil de mesure d’audience ni de pistage publicitaire, et ne vend aucune donnée.',
      ],
    },
    {
      title: '7. Sécurité',
      paragraphs: [
        'Les données locales sont protégées par les mécanismes de sécurité de votre appareil. Nous vous recommandons d’activer un code de verrouillage et de maintenir votre système à jour.',
        'Les données en ligne sont transmises de façon chiffrée (HTTPS) et protégées par des règles d’accès qui limitent chaque compte à ses propres données. La connexion se fait par code à usage unique envoyé par e-mail, sans mot de passe.',
      ],
    },
    {
      title: '8. Vos droits',
      paragraphs: [
        'Vous disposez d’un droit d’accès, de rectification, d’effacement, de limitation, d’opposition et de portabilité sur vos données, ainsi que du droit de définir des directives sur leur sort après votre décès.',
        'Vos données peuvent être modifiées ou supprimées directement dans l’Application. Vous pouvez supprimer votre compte et toutes vos données en ligne depuis Réglages > Compte > Supprimer mon compte. Pour toute autre demande, ou pour les données liées à l’abonnement, écrivez à ' + E.email + ' en indiquant si possible la date de votre achat.',
        'Si vous estimez que vos droits ne sont pas respectés, vous pouvez introduire une réclamation auprès de la Commission de protection des données personnelles du Sénégal (CDP, www.cdp.sn), conformément à la loi n° 2008-12 du 25 janvier 2008, ou, si vous résidez dans l’Union européenne, auprès de l’autorité de protection des données de votre pays (en France, la CNIL, www.cnil.fr).',
      ],
    },
    {
      title: '9. Mineurs',
      paragraphs: ['L’Application est destinée aux professionnels et ne s’adresse pas aux personnes de moins de 18 ans.'],
    },
    {
      title: '10. Modifications',
      paragraphs: [
        'Cette politique peut être mise à jour, notamment en cas d’ajout de fonctionnalités. La date de dernière mise à jour figure en haut de ce document.',
      ],
    },
  ],
};

export const LEGAL_DOCS = [TERMS, PRIVACY] as const;
