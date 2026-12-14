import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Card, Chip, Field, Row, Screen, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { sirenOf, splitAddress } from '@/lib/einvoice';
import { activateEInvoicing, VAT_REGIME_LABELS, type VatRegime } from '@/lib/einvoice-transmit';
import { formatDate } from '@/lib/money';
import { useAppState } from '@/lib/store';
import { useAccount } from '@/lib/sync';

/** Inscription auprès de la plateforme agréée (B2Brouter) et à l'annuaire de la DGFiP. */
export default function FactureElectroniqueScreen() {
  const t = useTheme();
  const account = useAccount();
  const s = useAppState((st) => st.settings);
  const ei = useAppState((st) => st.einvoice.account);
  const [regime, setRegime] = useState<VatRegime>('simplifie');
  const [migrationCode, setMigrationCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());

  if (s.country !== 'FR') {
    return (
      <Screen>
        <Txt variant="muted">
          La transmission par plateforme agréée concerne les entreprises établies en France. Au Sénégal, vos factures
          restent au format Factur-X (EN 16931) en attendant la publication du format de la DGID.
        </Txt>
      </Screen>
    );
  }

  const addr = splitAddress(s.address);
  const missing = [
    !s.companyName.trim() && 'nom de l’entreprise',
    !sirenOf(s.siret) && 'SIRET',
    !/^\d{5}$/.test(addr.postcode) && 'adresse avec « code postal ville » sur la dernière ligne',
    !s.email.includes('@') && 'e-mail',
    !s.phone.trim() && 'téléphone',
  ].filter(Boolean) as string[];

  const activate = async () => {
    setBusy(true);
    try {
      await activateEInvoicing({ vatRegime: regime, migrationCode });
      Alert.alert(
        'Facture électronique activée',
        'Votre entreprise sera inscrite à l’annuaire de la DGFiP dès demain matin : vous pourrez alors transmettre vos factures et en recevoir.',
      );
    } catch (e) {
      Alert.alert('Activation impossible', e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setBusy(false);
    }
  };

  const active = ei?.status === 'active';
  const effective = active && ei?.startDate ? new Date(ei.startDate).getTime() <= now : false;

  return (
    <Screen>
      <Txt variant="muted">
        Depuis septembre 2026, toute entreprise doit pouvoir recevoir des factures électroniques ; les TPE devront les
        émettre à partir de septembre 2027. Devis Pro transmet vos factures entre professionnels via B2Brouter,
        plateforme agréée par l’administration fiscale.
      </Txt>

      {active ? (
        <Card>
          <Row>
            <Txt variant="strong">✓ Facture électronique activée</Txt>
          </Row>
          <Txt variant="muted">
            {effective
              ? 'Votre entreprise est inscrite à l’annuaire : transmettez vos factures depuis chaque facture émise.'
              : `Inscription à l’annuaire effective le ${ei?.startDate ? formatDate(ei.startDate) : 'lendemain'}.`}
          </Txt>
          <Txt variant="small">
            Les factures reçues de vos fournisseurs arrivent sur votre compte B2Brouter (adresse de votre SIREN).
          </Txt>
        </Card>
      ) : (
        <>
          {!account.userId && (
            <Card onPress={() => router.push('/reglages/compte')}>
              <Txt variant="strong">Compte requis ›</Txt>
              <Txt variant="muted">Connectez-vous pour activer la facture électronique.</Txt>
            </Card>
          )}
          {!s.isPro && (
            <Card onPress={() => router.push('/reglages/pro')}>
              <Txt variant="strong">Fonction Devis Pro ›</Txt>
              <Txt variant="muted">La transmission des factures électroniques est incluse dans l’abonnement Pro.</Txt>
            </Card>
          )}
          {missing.length > 0 && (
            <Card>
              <Txt variant="strong" style={{ color: t.danger }}>
                À compléter dans Réglages
              </Txt>
              <Txt variant="small">{missing.join(' · ')}</Txt>
            </Card>
          )}

          {!s.vatExempt && (
            <>
              <Txt variant="small">Votre régime de TVA</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
                {(Object.keys(VAT_REGIME_LABELS) as VatRegime[]).map((r) => (
                  <Chip key={r} label={VAT_REGIME_LABELS[r]} selected={regime === r} onPress={() => setRegime(r)} />
                ))}
              </View>
            </>
          )}

          {(ei?.status === 'migration_needed' || ei?.status === 'error') && (
            <Card>
              <Txt variant="strong" style={{ color: t.danger }}>
                {ei.status === 'migration_needed' ? 'Déjà inscrit ailleurs' : 'Échec de l’activation'}
              </Txt>
              {!!ei.lastError && <Txt variant="small">{ei.lastError}</Txt>}
              {ei.status === 'migration_needed' && (
                <Field
                  label="Code de migration (fourni par votre plateforme actuelle)"
                  autoCapitalize="characters"
                  value={migrationCode}
                  onChangeText={setMigrationCode}
                />
              )}
            </Card>
          )}

          <Button
            title={busy ? 'Activation…' : 'Activer la facture électronique'}
            disabled={busy || !account.userId || !s.isPro || missing.length > 0}
            onPress={() => void activate()}
          />
          <Txt variant="small">
            En activant, vous acceptez que Devis Pro crée en votre nom un compte chez B2Brouter et inscrive votre SIREN à
            l’annuaire de la DGFiP (réception et émission de factures électroniques).
          </Txt>
        </>
      )}
    </Screen>
  );
}
