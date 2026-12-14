import { router } from 'expo-router';
import { Alert, Switch, View } from 'react-native';

import { BrandingSection } from '@/components/branding-section';
import { Button, Card, Chip, Field, Row, Screen, Txt } from '@/components/ui';
import { OPERATION_NATURE_LABELS, type OperationNature } from '@/lib/einvoice';
import { Spacing } from '@/constants/theme';
import { COUNTRIES, countryOf, type Country } from '@/lib/country';
import { useTheme } from '@/hooks/use-theme';
import { canChangeCountry, FREE_MONTHLY_LIMIT, setCountry, updateSettings, useAppState } from '@/lib/store';
import { useIsAdmin } from '@/lib/admin';
import { syncAvailable, useAccount } from '@/lib/sync';
import type { Settings } from '@/lib/types';

export default function ReglagesScreen() {
  const s = useAppState((st) => st.settings);
  const einvoiceStatus = useAppState((st) => st.einvoice.account?.status);
  const t = useTheme();
  const account = useAccount();
  const admin = useIsAdmin();
  const country = countryOf(s.country);
  const countryLocked = useAppState((st) => st.docs.some((d) => d.number));
  const bind = (k: keyof Settings) => ({
    value: String(s[k] ?? ''),
    onChangeText: (v: string) => updateSettings({ [k]: v } as Partial<Settings>),
  });

  return (
    <Screen>
      {admin && (
        <Card onPress={() => router.push('/reglages/admin')} style={{ borderWidth: 1, borderColor: t.tint }}>
          <Row>
            <Txt variant="strong">🛠️ Console éditeur</Txt>
            <Txt variant="muted">›</Txt>
          </Row>
          <Txt variant="muted">Chiffres clés de la plateforme et gestion des comptes.</Txt>
        </Card>
      )}
      {syncAvailable() && (
        <Card onPress={() => router.push('/reglages/compte')}>
          <Row>
            <Txt variant="strong">{account.userId ? 'Compte et synchronisation' : 'Sauvegarder mes données en ligne'}</Txt>
            <Txt variant="muted">›</Txt>
          </Row>
          <Txt variant="muted" numberOfLines={1}>
            {account.userId
              ? `${account.email} · ${account.status === 'error' ? 'erreur de synchro' : account.status === 'syncing' ? 'synchro…' : 'synchronisé'}`
              : 'Retrouvez vos devis et factures sur tous vos appareils.'}
          </Txt>
        </Card>
      )}

      <Card style={{ borderWidth: 2, borderColor: t.tint }}>
        <Txt variant="subtitle">{s.isPro ? 'Devis Pro actif ✓' : 'Offre gratuite'}</Txt>
        <Txt variant="muted">
          {s.isPro
            ? 'Devis et factures illimités.'
            : `${FREE_MONTHLY_LIMIT} documents par mois. Passez à Devis Pro pour l’illimité.`}
        </Txt>
        <Button
          title={s.isPro ? 'Mon abonnement' : 'Passer à Devis Pro'}
          variant={s.isPro ? 'secondary' : 'primary'}
          onPress={() => router.push('/reglages/pro')}
        />
      </Card>

      <Txt variant="subtitle">Pays</Txt>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        {(Object.keys(COUNTRIES) as Country[]).map((c) => (
          <Chip
            key={c}
            label={`${COUNTRIES[c].label} (${COUNTRIES[c].currencyLabel})`}
            selected={s.country === c}
            onPress={() => {
              if (c === s.country) return;
              if (!canChangeCountry()) {
                Alert.alert('Pays', 'Le pays (et donc la devise) ne peut plus être changé après l’émission d’un document.');
                return;
              }
              setCountry(c);
            }}
          />
        ))}
      </View>
      {countryLocked && <Txt variant="small">Devise fixée : des documents ont déjà été émis.</Txt>}

      <Txt variant="subtitle">Mon entreprise</Txt>
      <Txt variant="muted">Ces informations apparaissent en en-tête de vos devis et factures.</Txt>
      <Field label="Nom de l’entreprise" placeholder="Dupont Plomberie" {...bind('companyName')} />
      <Field label="Nom du dirigeant" {...bind('ownerName')} />
      <Field label={country.idLabel} autoCapitalize="characters" {...bind('siret')} />
      {!!country.secondIdLabel && <Field label={country.secondIdLabel} autoCapitalize="characters" {...bind('rccm')} />}
      <Field label="Adresse" multiline {...bind('address')} />
      <Field label="Téléphone" keyboardType="phone-pad" placeholder={country.phonePlaceholder} {...bind('phone')} />
      <Field label="E-mail" keyboardType="email-address" autoCapitalize="none" {...bind('email')} />

      <BrandingSection />

      <Txt variant="subtitle">Encaissement</Txt>
      <Txt variant="muted">
        Affichés sur vos factures et sur la page de paiement envoyée au client. L’argent arrive directement sur vos comptes.
      </Txt>
      {country.mobileMoney && (
        <Card onPress={() => router.push('/reglages/paydunya')}>
          <Row>
            <Txt variant="strong">⚡ Paiement en ligne automatique</Txt>
            <Txt variant="muted">›</Txt>
          </Row>
          <Txt variant="muted">
            Reliez votre compte marchand PayDunya : vos clients paient en un tap et la facture passe seule à « Payée ».
          </Txt>
        </Card>
      )}
      {country.mobileMoney && (
        <>
          <Field label="Numéro Wave" keyboardType="phone-pad" placeholder={country.phonePlaceholder} {...bind('waveNumber')} />
          <Field label="Numéro Orange Money" keyboardType="phone-pad" placeholder="78 123 45 67" {...bind('orangeMoneyNumber')} />
        </>
      )}
      <Field
        label="Lien de paiement par carte (optionnel)"
        placeholder="https://…"
        keyboardType="url"
        autoCapitalize="none"
        {...bind('cardPaymentUrl')}
      />
      {!!s.cardPaymentUrl && !/^https:\/\/\S+$/.test(s.cardPaymentUrl) && (
        <Txt variant="small" style={{ color: t.danger }}>Le lien doit commencer par https://</Txt>
      )}
      <Field label="IBAN (optionnel)" autoCapitalize="characters" {...bind('iban')} />

      <Txt variant="subtitle">TVA et paiement</Txt>
      <Card>
        <Row>
          <Txt style={{ flex: 1 }}>{country.vatExemptLabel}</Txt>
          <Switch value={s.vatExempt} onValueChange={(vatExempt) => updateSettings({ vatExempt })} />
        </Row>
      </Card>
      {s.country === 'FR' && !s.vatExempt && (
        <Field label="N° TVA intracommunautaire" placeholder="FR44732829320" autoCapitalize="characters" {...bind('vatNumber')} />
      )}
      <Field label="Conditions de paiement (factures)" multiline {...bind('paymentTerms')} />

      <Txt variant="subtitle">Facture électronique</Txt>
      <Txt variant="muted">
        Vos factures et avoirs partagés en PDF sont au format Factur-X (norme EN 16931) : un PDF lisible qui contient aussi
        les données structurées attendues par les plateformes de facturation électronique.
      </Txt>
      {s.country === 'FR' && (
        <Card onPress={() => router.push('/reglages/facture-electronique')}>
          <Row>
            <Txt variant="strong">📡 Transmission via plateforme agréée</Txt>
            <Txt variant="muted">{einvoiceStatus === 'active' ? '✓ Activée ›' : '›'}</Txt>
          </Row>
          <Txt variant="muted">Inscription à l’annuaire de la DGFiP, envoi et suivi de vos factures entre professionnels.</Txt>
        </Card>
      )}
      <Txt variant="small">Nature des opérations que vous facturez</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {(Object.keys(OPERATION_NATURE_LABELS) as OperationNature[]).map((n) => (
          <Chip
            key={n}
            label={OPERATION_NATURE_LABELS[n]}
            selected={(s.operationNature ?? 'mixte') === n}
            onPress={() => updateSettings({ operationNature: n })}
          />
        ))}
      </View>
      {s.country === 'FR' && !s.vatExempt && (s.operationNature ?? 'mixte') !== 'biens' && (
        <Card>
          <Row>
            <Txt style={{ flex: 1 }}>J’ai opté pour le paiement de la TVA d’après les débits</Txt>
            <Switch value={!!s.vatOnDebits} onValueChange={(vatOnDebits) => updateSettings({ vatOnDebits })} />
          </Row>
          <Txt variant="small">Laissez désactivé si vous payez la TVA sur vos encaissements (cas le plus courant).</Txt>
        </Card>
      )}

      <Txt variant="subtitle">Relances des impayés</Txt>
      <Card>
        <Row>
          <Txt style={{ flex: 1 }}>Relancer automatiquement par e-mail {s.isPro ? '' : '(Pro)'}</Txt>
          <Switch
            value={s.autoReminders && s.isPro}
            disabled={!account.userId && !s.autoReminders}
            onValueChange={(on) => {
              if (on && !s.isPro) return router.push('/reglages/pro');
              updateSettings({ autoReminders: on });
            }}
          />
        </Row>
        <Txt variant="muted">
          {account.userId
            ? 'Un e-mail de rappel est envoyé à votre client 1, 8 puis 15 jours après l’échéance, tant que la facture n’est pas marquée « Payée ». Les réponses arrivent sur votre adresse e-mail ci-dessus.'
            : 'Connectez-vous (Compte et synchronisation) pour activer les relances automatiques.'}
        </Txt>
        {s.autoReminders && s.isPro && !s.email && (
          <Txt variant="small" style={{ color: t.danger }}>
            Renseignez votre e-mail pour recevoir les réponses de vos clients.
          </Txt>
        )}
      </Card>

      <Txt variant="subtitle">Informations légales</Txt>
      <Card onPress={() => router.push('/reglages/cgu')}>
        <Row>
          <Txt>Conditions d’utilisation et de vente</Txt>
          <Txt variant="muted">›</Txt>
        </Row>
      </Card>
      <Card onPress={() => router.push('/reglages/confidentialite')}>
        <Row>
          <Txt>Politique de confidentialité</Txt>
          <Txt variant="muted">›</Txt>
        </Row>
      </Card>
    </Screen>
  );
}
