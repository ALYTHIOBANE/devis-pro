import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking } from 'react-native';

import { Button, Card, Field, Row, Screen, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { formatDate } from '@/lib/money';
import {
  connectPayDunya,
  disconnectPayDunya,
  getMerchantAccount,
  paymentLinksAvailable,
  type MerchantAccount,
} from '@/lib/payments';
import { useAppState } from '@/lib/store';
import { syncNow, useAccount } from '@/lib/sync';

const PAYDUNYA_SIGNUP = 'https://paydunya.com';

/** Connexion du compte marchand PayDunya : les paiements des clients sont confirmés automatiquement. */
export default function PayDunyaScreen() {
  const t = useTheme();
  const account = useAccount();
  const country = useAppState((s) => s.settings.country);
  const [merchant, setMerchant] = useState<MerchantAccount | null | undefined>(undefined);
  const [keys, setKeys] = useState({ masterKey: '', privateKey: '', token: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!account.userId) return;
    getMerchantAccount().then(setMerchant, () => setMerchant(null));
  }, [account.userId]);

  if (country !== 'SN') {
    return (
      <Screen>
        <Txt variant="muted">Le paiement en ligne PayDunya est disponible pour les entreprises établies au Sénégal.</Txt>
      </Screen>
    );
  }
  if (!paymentLinksAvailable()) {
    return (
      <Screen>
        <Txt variant="muted">Le paiement en ligne n’est pas encore configuré sur ce serveur.</Txt>
      </Screen>
    );
  }
  if (!account.userId) {
    return (
      <Screen>
        <Txt variant="muted">Connectez-vous d’abord à votre compte pour relier PayDunya.</Txt>
        <Button title="Se connecter" onPress={() => router.push('/reglages/compte')} />
      </Screen>
    );
  }
  if (merchant === undefined) {
    return (
      <Screen>
        <ActivityIndicator />
      </Screen>
    );
  }

  const connect = async () => {
    setBusy(true);
    try {
      const mode = await connectPayDunya(keys);
      setKeys({ masterKey: '', privateKey: '', token: '' });
      setMerchant(await getMerchantAccount());
      void syncNow();
      Alert.alert(
        'PayDunya relié ✓',
        mode === 'test'
          ? 'Clés de TEST : vos clients verront le bac à sable PayDunya, aucun argent réel ne sera encaissé. Remplacez-les par vos clés de production avant de facturer.'
          : 'Vos clients peuvent maintenant payer en ligne. Les factures passeront automatiquement à « Payée ».',
      );
    } catch (e) {
      Alert.alert('PayDunya', e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () =>
    Alert.alert('Délier PayDunya ?', 'Vos clients ne pourront plus payer en ligne. Vos clés seront effacées du serveur.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Délier',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await disconnectPayDunya();
            setMerchant(null);
          } catch (e) {
            Alert.alert('PayDunya', e instanceof Error ? e.message : 'Erreur inconnue');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  return (
    <Screen>
      <Txt variant="muted">
        Avec un compte marchand PayDunya, vos clients paient en un tap (Wave, Orange Money, Free Money ou carte) depuis le
        lien de paiement de la facture. La facture passe automatiquement à « Payée » et vous recevez une notification.
        L’argent arrive sur votre compte PayDunya ; PayDunya prélève ses frais sur chaque paiement.
      </Txt>

      {merchant ? (
        <Card style={{ borderWidth: 1, borderColor: merchant.mode === 'live' ? t.success : t.danger }}>
          <Row>
            <Txt variant="strong">PayDunya relié</Txt>
            <Txt variant="strong" style={{ color: merchant.mode === 'live' ? t.success : t.danger }}>
              {merchant.mode === 'live' ? 'Production' : 'Mode test'}
            </Txt>
          </Row>
          <Txt variant="muted">Depuis le {formatDate(merchant.connectedAt)}. Vos clés sont chiffrées sur le serveur.</Txt>
          {merchant.mode === 'test' && (
            <Txt variant="small" style={{ color: t.danger }}>
              Mode test : aucun argent réel n’est encaissé. Saisissez vos clés de production ci-dessous.
            </Txt>
          )}
          <Button title="Délier PayDunya" variant="secondary" disabled={busy} onPress={disconnect} />
        </Card>
      ) : (
        <Card>
          <Txt variant="strong">Pas encore de compte ?</Txt>
          <Txt variant="muted">
            Créez un compte marchand sur paydunya.com (pièce d’identité, NINEA/RCCM selon votre statut), puis créez une
            application dans « Intégrez notre API » pour obtenir vos clés.
          </Txt>
          <Button title="Ouvrir paydunya.com" variant="secondary" onPress={() => Linking.openURL(PAYDUNYA_SIGNUP)} />
        </Card>
      )}

      <Txt variant="subtitle">{merchant ? 'Remplacer les clés' : 'Relier mon compte'}</Txt>
      <Field
        label="Clé principale (Master Key)"
        autoCapitalize="none"
        autoCorrect={false}
        value={keys.masterKey}
        onChangeText={(masterKey) => setKeys((k) => ({ ...k, masterKey }))}
      />
      <Field
        label="Clé privée (live_private_…)"
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        value={keys.privateKey}
        onChangeText={(privateKey) => setKeys((k) => ({ ...k, privateKey }))}
      />
      <Field
        label="Token"
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        value={keys.token}
        onChangeText={(token) => setKeys((k) => ({ ...k, token }))}
      />
      <Button
        title={busy ? 'Connexion…' : 'Relier PayDunya'}
        disabled={busy || !keys.masterKey.trim() || !keys.privateKey.trim() || !keys.token.trim()}
        onPress={connect}
      />
      <Txt variant="small">
        Les clés sont envoyées une seule fois, chiffrées sur le serveur et jamais réaffichées. Ne les partagez avec
        personne d’autre.
      </Txt>
    </Screen>
  );
}
