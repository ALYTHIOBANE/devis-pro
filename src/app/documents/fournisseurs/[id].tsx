import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';

import { Button, Card, Chip, Field, Row, Screen, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  loadReceivedDetail,
  needsAction,
  receivedAmount,
  receivedStatus,
  REFUSAL_REASONS,
  respondReceived,
  shareReceivedPdf,
} from '@/lib/einvoice-transmit';
import { formatDate, formatMoney } from '@/lib/money';
import { useAppState } from '@/lib/store';
import type { ReceivedDecision } from '@/lib/types';

type Mode = null | 'annotated' | 'refused';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Erreur inconnue');
const money = (n: number | null) => (n === null ? '—' : formatMoney(n));

/** Détail d'une facture fournisseur et réponse au fournisseur (cycle de vie DGFiP). */
export default function FactureRecueScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const r = useAppState((st) => st.einvoice.inbox.find((x) => String(x.id) === id));
  const [mode, setMode] = useState<Mode>(null);
  const [reason, setReason] = useState('');
  const [reasonCode, setReasonCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const hasLines = !!r?.lines;
  const rid = r?.id;

  useEffect(() => {
    if (rid === undefined || hasLines) return;
    loadReceivedDetail(rid).catch((e) => setLoadError(errMsg(e)));
  }, [rid, hasLines]);

  if (!r) {
    return (
      <Screen>
        <Txt variant="muted">Facture introuvable. Tirez pour actualiser la liste des factures reçues.</Txt>
      </Screen>
    );
  }

  const send = async (decision: ReceivedDecision, opts: Parameters<typeof respondReceived>[2] = {}) => {
    setBusy(true);
    try {
      await respondReceived(r.id, decision, opts);
      setMode(null);
      setReason('');
      setReasonCode('');
    } catch (e) {
      Alert.alert('Réponse non transmise', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const confirm = (title: string, message: string, decision: ReceivedDecision, opts?: Parameters<typeof respondReceived>[2]) =>
    Alert.alert(title, message, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Confirmer', onPress: () => void send(decision, opts) },
    ]);

  const openPdf = async () => {
    setBusy(true);
    try {
      await shareReceivedPdf(r);
    } catch (e) {
      Alert.alert('PDF indisponible', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const d = r.details;
  const open = needsAction(r);
  const canPay = r.decision !== 'refused' && r.decision !== 'paid' && !['refused', 'rejected', 'paid'].includes(r.state);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Screen>
      <Stack.Screen options={{ title: r.number || 'Facture reçue' }} />

      <Card>
        <Txt variant="muted">{r.supplierName || 'Fournisseur'}</Txt>
        <Txt variant="title">{receivedAmount(r)}</Txt>
        <Txt variant="small">
          Facture {r.number}
          {r.issueDate ? ` du ${formatDate(r.issueDate)}` : ''}
          {r.dueDate ? ` · échéance le ${formatDate(r.dueDate)}` : ''}
        </Txt>
        <Txt
          variant="strong"
          style={{ color: r.decision === 'refused' || r.decision === 'annotated' ? t.danger : r.decision ? t.success : t.text }}>
          {receivedStatus(r)}
          {r.decidedAt ? ` le ${formatDate(r.decidedAt)}` : ''}
        </Txt>
        {r.decisionReason ? <Txt variant="small">Motif : {r.decisionReason}</Txt> : null}
      </Card>

      <Card>
        <Txt variant="strong">Fournisseur</Txt>
        <Txt>{d?.supplier.name || r.supplierName}</Txt>
        {d?.supplier.address ? <Txt variant="small">{d.supplier.address}</Txt> : null}
        {d?.supplier.postcode || d?.supplier.city ? (
          <Txt variant="small">{[d.supplier.postcode, d.supplier.city].filter(Boolean).join(' ')}</Txt>
        ) : null}
        {r.supplierSiren ? <Txt variant="small">SIREN {r.supplierSiren}</Txt> : null}
        {r.supplierVat ? <Txt variant="small">TVA {r.supplierVat}</Txt> : null}
        {d?.supplier.email ? <Txt variant="small">{d.supplier.email}</Txt> : null}
        {d?.iban ? <Txt variant="small">IBAN {d.iban}</Txt> : null}
      </Card>

      <Card>
        <Txt variant="strong">Détail</Txt>
        {!r.lines && !loadError && <ActivityIndicator />}
        {loadError ? <Txt variant="small" style={{ color: t.danger }}>{loadError}</Txt> : null}
        {r.lines?.map((l, i) => (
          <Row key={i} style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Txt>{l.description || 'Ligne ' + (i + 1)}</Txt>
              <Txt variant="small">
                {l.quantity ?? '—'} × {money(l.price)}
                {l.taxes[0]?.percent !== null && l.taxes[0] ? ` · TVA ${l.taxes[0].percent} %` : ''}
              </Txt>
            </View>
            <Txt>{money(l.amount ?? (l.quantity !== null && l.price !== null ? l.quantity * l.price : null))}</Txt>
          </Row>
        ))}
        <View style={{ height: 1, backgroundColor: t.backgroundElement, marginVertical: Spacing.one }} />
        <Row>
          <Txt variant="muted">Total HT</Txt>
          <Txt>{money(r.taxableBase)}</Txt>
        </Row>
        {(d?.taxes.length ? d.taxes : [{ percent: null, base: null, amount: r.taxAmount }]).map((x, i) => (
          <Row key={i}>
            <Txt variant="muted">TVA{x.percent !== null ? ` ${x.percent} %` : ''}</Txt>
            <Txt>{money(x.amount)}</Txt>
          </Row>
        ))}
        <Row>
          <Txt variant="strong">Total TTC</Txt>
          <Txt variant="strong">{receivedAmount(r)}</Txt>
        </Row>
      </Card>

      <Button title="📄 Voir la facture (PDF)" variant="secondary" onPress={openPdf} disabled={busy} />

      {open && mode === null && (
        <>
          <Button
            title="✅ Approuver"
            disabled={busy}
            onPress={() =>
              confirm('Approuver la facture ?', `Le fournisseur ${r.supplierName} sera informé que vous acceptez sa facture.`, 'accepted')
            }
          />
          <Button title="⚠️ Contester" variant="secondary" disabled={busy} onPress={() => setMode('annotated')} />
          <Button title="Refuser" variant="danger" disabled={busy} onPress={() => setMode('refused')} />
        </>
      )}

      {mode === 'annotated' && (
        <Card>
          <Txt variant="strong">Contester la facture</Txt>
          <Txt variant="small">
            La facture reste valable ; le fournisseur reçoit votre remarque et peut émettre un avoir ou une facture
            rectificative.
          </Txt>
          <Field label="Motif du litige" value={reason} onChangeText={setReason} multiline maxLength={500} />
          <Button
            title="Envoyer la contestation"
            disabled={busy || !reason.trim()}
            onPress={() => void send('annotated', { reason: reason.trim() })}
          />
          <Button title="Annuler" variant="secondary" onPress={() => setMode(null)} />
        </Card>
      )}

      {mode === 'refused' && (
        <Card>
          <Txt variant="strong">Refuser la facture</Txt>
          <Txt variant="small">
            Le refus est définitif : le fournisseur devra émettre une nouvelle facture. Choisissez le motif.
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
            {Object.entries(REFUSAL_REASONS).map(([code, label]) => (
              <Chip key={code} label={label} selected={reasonCode === code} onPress={() => setReasonCode(code)} />
            ))}
          </View>
          <Field label="Précision (facultatif)" value={reason} onChangeText={setReason} multiline maxLength={500} />
          <Button
            title="Refuser la facture"
            variant="danger"
            disabled={busy || !reasonCode}
            onPress={() =>
              confirm(
                'Refuser définitivement ?',
                `Motif : ${REFUSAL_REASONS[reasonCode]}. Cette réponse ne pourra pas être annulée.`,
                'refused',
                { reasonCode, reason: reason.trim() || undefined },
              )
            }
          />
          <Button title="Annuler" variant="secondary" onPress={() => setMode(null)} />
        </Card>
      )}

      {canPay && mode === null && (
        <Button
          title="💶 J’ai payé cette facture"
          variant="secondary"
          disabled={busy}
          onPress={() =>
            confirm(
              'Déclarer le paiement ?',
              `Le fournisseur sera informé que vous avez réglé la facture ${r.number} le ${formatDate(today)}.`,
              'paid',
              { paymentDate: today },
            )
          }
        />
      )}
    </Screen>
  );
}
