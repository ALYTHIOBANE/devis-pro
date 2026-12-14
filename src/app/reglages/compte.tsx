import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform } from 'react-native';

import { LegalLinks } from '@/components/legal-view';
import { Button, Card, Field, Row, Screen, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { formatDate } from '@/lib/money';
import { enablePush, getPushPermission, type PushPermission } from '@/lib/push';
import { useAppState } from '@/lib/store';
import {
  deleteAccount,
  sendLoginCode,
  signOut,
  syncAvailable,
  syncNow,
  useAccount,
  verifyLoginCode,
} from '@/lib/sync';

function ask(title: string, message: string, ok: string, onOk: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Annuler', style: 'cancel' },
    { text: ok, style: 'destructive', onPress: onOk },
  ]);
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Une erreur est survenue.');

export default function CompteScreen() {
  const account = useAccount();
  if (!syncAvailable()) {
    return (
      <Screen>
        <Txt variant="muted">
          La synchronisation en ligne n’est pas configurée dans cette version (voir .env.example). Vos données restent
          sur cet appareil.
        </Txt>
      </Screen>
    );
  }
  return account.userId ? <SignedIn /> : <SignIn />;
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const send = async () => {
    setBusy(true);
    try {
      await sendLoginCode(email);
      setStep('code');
    } catch (e) {
      Alert.alert('Envoi impossible', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    try {
      await verifyLoginCode(email, code);
      router.back();
    } catch {
      Alert.alert('Code invalide', 'Vérifiez le code reçu par e-mail ou demandez-en un nouveau.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Txt variant="title">Sauvegarde en ligne</Txt>
      <Txt variant="muted">
        Connectez-vous pour sauvegarder vos clients, devis et factures et les retrouver sur tous vos appareils. Pas de
        mot de passe : vous recevez un code par e-mail.
      </Txt>

      {step === 'email' ? (
        <>
          <Field
            label="Adresse e-mail"
            placeholder="vous@exemple.fr"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            value={email}
            onChangeText={setEmail}
          />
          <Button title={busy ? 'Envoi…' : 'Recevoir un code'} disabled={!validEmail || busy} onPress={send} />
        </>
      ) : (
        <>
          <Txt>Code envoyé à {email.trim()}.</Txt>
          <Field
            label="Code reçu par e-mail"
            placeholder="123456"
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={10}
            value={code}
            onChangeText={setCode}
          />
          <Button title={busy ? 'Vérification…' : 'Se connecter'} disabled={code.trim().length < 6 || busy} onPress={verify} />
          <Button title="Changer d’adresse / renvoyer" variant="secondary" disabled={busy} onPress={() => setStep('email')} />
        </>
      )}

      <Txt variant="small">Vos données actuelles seront envoyées sur votre compte à la première connexion.</Txt>
      <LegalLinks />
    </Screen>
  );
}

function SignedIn() {
  const t = useTheme();
  const account = useAccount();
  const lastSyncAt = useAppState((s) => s.sync.lastSyncAt);
  const pending = useAppState((s) => Object.keys(s.sync.dirty).length);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
      after?.();
    } catch (e) {
      Alert.alert('Erreur', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const statusText =
    account.status === 'syncing'
      ? 'Synchronisation en cours…'
      : account.status === 'error'
        ? account.error
        : pending > 0
          ? `${pending} modification(s) en attente d’envoi`
          : lastSyncAt
            ? `À jour · dernière synchro le ${formatDate(lastSyncAt)} à ${new Date(lastSyncAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
            : 'En attente de la première synchronisation';

  return (
    <Screen>
      <Card>
        <Txt variant="small">Connecté en tant que</Txt>
        <Txt variant="strong">{account.email}</Txt>
        <Row style={{ justifyContent: 'flex-start' }}>
          {account.status === 'syncing' && <ActivityIndicator size="small" />}
          <Txt variant="muted" style={account.status === 'error' ? { color: t.danger } : undefined}>
            {statusText}
          </Txt>
        </Row>
      </Card>

      <NotificationsCard />

      <Button title="Synchroniser maintenant" variant="secondary" disabled={busy} onPress={() => run(syncNow)} />

      <Button
        title="Se déconnecter"
        variant="secondary"
        disabled={busy}
        onPress={() =>
          ask(
            'Se déconnecter ?',
            'Vos données restent sauvegardées en ligne et seront effacées de cet appareil.',
            'Se déconnecter',
            () => run(signOut, () => router.back()),
          )
        }
      />

      <Button
        title="Supprimer mon compte"
        variant="danger"
        disabled={busy}
        onPress={() =>
          ask(
            'Supprimer votre compte ?',
            'Votre compte et toutes vos données en ligne (clients, devis, factures) seront définitivement supprimés, ainsi que les données de cet appareil. Pensez à exporter vos factures : vous devez les conserver 10 ans. Un abonnement en cours doit être résilié séparément dans les réglages de votre store.',
            'Supprimer définitivement',
            () => run(deleteAccount, () => router.back()),
          )
        }
      />
    </Screen>
  );
}

/** Notifications quand un client signe un devis à distance. */
function NotificationsCard() {
  const [perm, setPerm] = useState<PushPermission | null>(null);

  useEffect(() => {
    getPushPermission().then(setPerm, () => setPerm('unsupported'));
  }, []);

  if (perm === null || perm === 'unsupported') return null;

  const activate = async () => {
    if (perm === 'denied') {
      // Refus déjà donné : seul le système peut le changer.
      await Linking.openSettings();
      return;
    }
    const ok = await enablePush({ ask: true });
    setPerm(await getPushPermission());
    if (!ok) Alert.alert('Notifications', 'Les notifications n’ont pas pu être activées sur cet appareil.');
  };

  return (
    <Card>
      <Row>
        <Txt variant="strong">Notifications de signature</Txt>
        <Txt variant="muted">{perm === 'granted' ? 'Activées' : 'Désactivées'}</Txt>
      </Row>
      <Txt variant="muted">Soyez prévenu dès qu’un client signe un devis envoyé par lien.</Txt>
      {perm !== 'granted' && (
        <Button
          title={perm === 'denied' ? 'Autoriser dans les réglages du téléphone' : 'Activer les notifications'}
          variant="secondary"
          onPress={activate}
        />
      )}
    </Card>
  );
}
