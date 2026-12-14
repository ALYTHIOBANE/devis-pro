import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { SignaturePad, type SignatureValue } from '@/components/signature-pad';
import { Button, Card, Field, Row, Txt } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { computeTotals, formatDate, formatMoney } from '@/lib/money';
import { consentText, fingerprintDoc } from '@/lib/signature';
import { signDoc, useAppState } from '@/lib/store';

/**
 * Écran à tendre au client : il relit le récapitulatif, coche « Bon pour accord » et signe au doigt.
 */
export default function SignerScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = useAppState((s) => s.docs.find((d) => d.id === id));
  const clients = useAppState((s) => s.clients);
  const settings = useAppState((s) => s.settings);
  const client = clients.find((c) => c.id === doc?.clientId);

  const [name, setName] = useState(client?.name ?? '');
  const [agreed, setAgreed] = useState(false);
  const [sig, setSig] = useState<SignatureValue | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!doc || doc.type !== 'devis' || !doc.number) {
    return (
      <View style={{ flex: 1, padding: Spacing.three, backgroundColor: t.background }}>
        <Txt variant="muted">Ce devis ne peut pas être signé.</Txt>
      </View>
    );
  }
  if (doc.signature) {
    return (
      <View style={{ flex: 1, padding: Spacing.three, gap: Spacing.three, backgroundColor: t.background }}>
        <Txt variant="subtitle">Devis déjà signé</Txt>
        <Button title="Fermer" onPress={() => router.back()} />
      </View>
    );
  }

  const totals = computeTotals(doc, settings.vatExempt);
  const ttc = formatMoney(totals.ttc);
  const consent = consentText(doc, ttc);
  const canSign = name.trim().length >= 2 && agreed && !!sig && sig.paths.length > 0 && !saving;

  const validate = async () => {
    if (!sig) return;
    setSaving(true);
    try {
      const fingerprint = await fingerprintDoc(doc, client, settings);
      signDoc(doc.id, {
        signerName: name.trim(),
        signedAt: new Date().toISOString(),
        paths: sig.paths,
        width: Math.round(sig.width),
        height: sig.height,
        fingerprint,
        consent,
      });
      router.back();
      Alert.alert('Devis signé ✓', 'Le devis est accepté. Envoyez le PDF signé à votre client pour qu’il en garde une copie.');
    } catch (e) {
      Alert.alert('Signature impossible', e instanceof Error ? e.message : 'Erreur inconnue');
      setSaving(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: t.background }}
      scrollEnabled={!drawing}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{
        padding: Spacing.three,
        gap: Spacing.three,
        paddingBottom: Spacing.six,
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
      }}>
      <Card>
        <Txt variant="small">{settings.companyName || 'Votre artisan'}</Txt>
        <Txt variant="subtitle">Devis n° {doc.number}</Txt>
        <Txt variant="muted">
          Du {formatDate(doc.date)}
          {doc.title ? ` · ${doc.title}` : ''}
        </Txt>
        {doc.lines.map((l) => (
          <Row key={l.id}>
            <Txt numberOfLines={2} style={{ flex: 1 }}>
              {l.label || '—'}
            </Txt>
            <Txt variant="muted">
              {l.qty.toLocaleString('fr-FR')} {l.unit}
            </Txt>
          </Row>
        ))}
        <Row>
          <Txt variant="strong">Total TTC</Txt>
          <Txt variant="subtitle">{ttc}</Txt>
        </Row>
      </Card>

      <Field label="Nom et prénom du signataire" value={name} onChangeText={setName} autoCapitalize="words" />

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        onPress={() => setAgreed((v) => !v)}
        style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' }}>
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            borderWidth: 2,
            borderColor: agreed ? t.tint : t.textSecondary,
            backgroundColor: agreed ? t.tint : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 2,
          }}>
          {agreed && <Text style={{ color: '#fff', fontWeight: '900' }}>✓</Text>}
        </View>
        <Txt style={{ flex: 1 }}>{consent}</Txt>
      </Pressable>

      <SignaturePad onChange={setSig} onDrawingChange={setDrawing} />

      <Button title={saving ? 'Enregistrement…' : 'Valider la signature'} disabled={!canSign} onPress={validate} />
      <Button title="Annuler" variant="secondary" disabled={saving} onPress={() => router.back()} />
      <Txt variant="small" style={{ textAlign: 'center' }}>
        Signature électronique simple. La date, l’heure, le nom du signataire et une empreinte du devis sont enregistrés
        comme preuve.
      </Txt>
    </ScrollView>
  );
}
