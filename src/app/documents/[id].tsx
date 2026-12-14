import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Linking, Platform, Share, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Button, Card, Chip, Field, Row, Screen, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { computeTotals, currentCountry, formatDate, formatMoney, lineTotalHT, parseNumber } from '@/lib/money';
import { amountDue, daysOverdue, dueDate, isOverdue, paymentRequestMessage, reminderMessage } from '@/lib/invoices';
import {
  confirmDeclaredPayment,
  MANUAL_PAID_METHODS,
  PAYMENT_METHOD_LABELS,
  paymentLinksAvailable,
  payUrlFor,
  rejectDeclaredPayment,
} from '@/lib/payments';
import { getAccount, syncNow } from '@/lib/sync';
import { ensureNumber } from '@/lib/numbering';
import { einvoiceIssues } from '@/lib/einvoice';
import {
  EINVOICE_PROBLEM_STATES,
  EINVOICE_STATE_LABELS,
  transmitApplies,
  transmitInvoice,
  transmitIssues,
} from '@/lib/einvoice-transmit';
import { shareDocPdf, shareInvoiceXml } from '@/lib/pdf';
import { enablePush, getPushPermission } from '@/lib/push';
import { cancelSignRequest, createSignRequest, remoteSignAvailable } from '@/lib/remote-sign';
import {
  addManualReminder,
  convertToInvoice,
  markPaid,
  createCreditNote,
  deleteDoc,
  docLabel,
  getState,
  isLocked,
  newLine,
  updateDoc,
  useAppState,
} from '@/lib/store';
import type { Client, Doc, DocStatus, Line, Settings, Signature } from '@/lib/types';
import { DOC_TYPE_LABELS, statusLabel, STATUSES_BY_TYPE } from '@/lib/types';


function confirm(title: string, message: string, onOk: () => void, okText = 'Confirmer') {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Annuler', style: 'cancel' },
    { text: okText, style: 'destructive', onPress: onOk },
  ]);
}

export default function DocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = useAppState((s) => s.docs.find((d) => d.id === id));
  const clients = useAppState((s) => s.clients);
  const settings = useAppState((s) => s.settings);
  const linkedInvoice = useAppState((s) => s.docs.find((d) => d.sourceDevisId === id));
  const sourceInvoiceId = doc?.sourceInvoiceId;
  const sourceInvoice = useAppState((s) =>
    sourceInvoiceId ? s.docs.find((d) => d.id === sourceInvoiceId) : undefined,
  );
  const allDocs = useAppState((s) => s.docs);
  const [sharing, setSharing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [askPaid, setAskPaid] = useState(false);
  const t = useTheme();

  // Avoirs liés à la facture concernée (celle affichée, ou celle que corrige l'avoir affiché).
  const invoiceId = doc?.type === 'facture' ? doc.id : sourceInvoiceId;
  const creditNotes = useMemo(
    () => allDocs.filter((d) => d.type === 'avoir' && d.sourceInvoiceId === invoiceId),
    [allDocs, invoiceId],
  );

  if (!doc) {
    return (
      <Screen>
        <Txt variant="muted">Ce document n’existe plus.</Txt>
      </Screen>
    );
  }

  const client = clients.find((c) => c.id === doc.clientId);
  const totals = computeTotals(doc, settings.vatExempt);
  const set = (patch: Partial<Doc>) => updateDoc(doc.id, patch);
  const setLine = (lineId: string, patch: Partial<Line>) =>
    set({ lines: doc.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)) });

  const locked = isLocked(doc);
  const isAvoir = doc.type === 'avoir';
  const needsIssueConfirm = doc.type !== 'devis' && !doc.number;
  const sign = isAvoir ? -1 : 1;

  // Montant restant pouvant encore faire l'objet d'un avoir (facture − avoirs déjà émis).
  const invoice = doc.type === 'facture' ? doc : sourceInvoice;
  const remaining = invoice
    ? computeTotals(invoice, settings.vatExempt).ttc -
      creditNotes
        .filter((c) => c.number && c.id !== doc.id)
        .reduce((sum, c) => sum + computeTotals(c, settings.vatExempt).ttc, 0)
    : 0;
  const exceedsInvoice = isAvoir && totals.ttc > remaining + 0.005;

  /** Le devis est numéroté (émis) avant d'être signé : la signature porte sur un numéro définitif. */
  const startSigning = async () => {
    setSigning(true);
    try {
      const numbered = await ensureNumber(doc.id);
      router.push(`/documents/signer/${numbered.id}`);
    } catch (e) {
      Alert.alert('Impossible', e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setSigning(false);
    }
  };

  /** Crée le lien de signature (ou reprend celui en cours) et ouvre le partage (SMS, WhatsApp, e-mail…). */
  const sendSignLink = async () => {
    setSigning(true);
    try {
      const url = await createSignRequest(doc.id);
      const fresh = getState().docs.find((d) => d.id === doc.id) ?? doc;
      const company = settings.companyName || 'votre artisan';
      await Share.share({
        message: `Bonjour${client?.name ? ' ' + client.name : ''},\n\nVoici le devis ${fresh.number} de ${company} (${formatMoney(totals.ttc)} TTC). Vous pouvez le consulter et le signer en ligne ici :\n${url}\n\nCordialement,\n${company}`,
      });
      // Première fois : on propose d'être prévenu de la signature (avant l'invite du système).
      if ((await getPushPermission()) === 'undetermined') {
        Alert.alert(
          'Être prévenu de la signature ?',
          'Recevez une notification dès que votre client signe ce devis.',
          [
            { text: 'Plus tard', style: 'cancel' },
            { text: 'Oui', onPress: () => void enablePush({ ask: true }) },
          ],
        );
      }
    } catch (e) {
      Alert.alert('Envoi impossible', e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setSigning(false);
    }
  };

  const issueAndShare = async () => {
    setSharing(true);
    try {
      // Le numéro définitif est attribué au premier envoi.
      const numbered = await ensureNumber(doc.id);
      await shareDocPdf(numbered, client, settings, sourceInvoice);
      if (numbered.status === 'brouillon') updateDoc(numbered.id, { status: 'envoye' });
    } catch (e) {
      Alert.alert('Envoi impossible', e instanceof Error ? e.message : 'Impossible de générer le PDF.');
      console.warn(e);
    } finally {
      setSharing(false);
    }
  };

  /** Passer un document hors brouillon l'émet : il reçoit d'abord son numéro. */
  const setStatus = (st: DocStatus) => {
    if (st === doc.status || doc.signature) return;
    // Facture émise marquée « Payée » : on demande le moyen d'encaissement (tableau de bord).
    if (st === 'paye' && doc.type === 'facture' && doc.number) {
      setAskPaid(true);
      return;
    }
    setAskPaid(false);
    if (st === 'brouillon') {
      if (!locked) set({ status: st });
      return;
    }
    if (doc.number) {
      set({ status: st });
      return;
    }
    const run = async () => {
      try {
        const numbered = await ensureNumber(doc.id);
        updateDoc(numbered.id, { status: st });
      } catch (e) {
        Alert.alert('Impossible', e instanceof Error ? e.message : 'Erreur inconnue');
      }
    };
    if (needsIssueConfirm) {
      confirm(
        `Émettre ${isAvoir ? 'l’avoir' : 'la facture'} ?`,
        'Le document va recevoir son numéro définitif et ne pourra plus être modifié ni supprimé.',
        () => void run(),
        'Émettre',
      );
    } else {
      void run();
    }
  };

  const share = () => {
    if (needsIssueConfirm) {
      confirm(
        `Émettre ${isAvoir ? 'l’avoir' : 'la facture'} ?`,
        `Le document va recevoir son numéro définitif et ne pourra plus être modifié ni supprimé. Vérifiez les montants avant de continuer.${exceedsInvoice ? '\n\n⚠️ Le montant dépasse ce qui reste à créditer sur la facture.' : ''}`,
        issueAndShare,
        'Émettre',
      );
    } else {
      void issueAndShare();
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: docLabel(doc) }} />

      {isAvoir && (
        <Card onPress={sourceInvoice ? () => router.push(`/documents/${sourceInvoice.id}`) : undefined}>
          <Txt variant="small">Avoir sur</Txt>
          <Txt variant="strong">
            {sourceInvoice
              ? `${docLabel(sourceInvoice)} du ${formatDate(sourceInvoice.date)} ›`
              : 'Facture introuvable'}
          </Txt>
          {!locked && (
            <Txt variant="muted">
              Annulation totale par défaut. Pour un avoir partiel, ajustez ou retirez des lignes.
            </Txt>
          )}
        </Card>
      )}

      {doc.signature ? (
        <Card style={{ borderWidth: 1, borderColor: t.success }}>
          <Txt variant="strong" style={{ color: t.success }}>
            ✓ Signé par {doc.signature.signerName}
          </Txt>
          <Txt variant="muted">
            Le {formatDate(doc.signature.signedAt)} à{' '}
            {new Date(doc.signature.signedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.
            Le devis signé ne peut plus être modifié.
          </Txt>
          <SignaturePreview signature={doc.signature} color={t.text} />
        </Card>
      ) : doc.signRequest ? (
        <Card style={{ borderWidth: 1, borderColor: t.tint }}>
          <Txt variant="strong">
            {new Date(doc.signRequest.expiresAt) < new Date()
              ? 'Lien de signature expiré'
              : '⏳ En attente de la signature du client'}
          </Txt>
          <Txt variant="muted">
            Lien envoyé le {formatDate(doc.signRequest.createdAt)}, valable jusqu’au{' '}
            {formatDate(doc.signRequest.expiresAt)}. La signature apparaîtra ici automatiquement. Le devis ne peut pas être
            modifié tant que la demande est en cours.
          </Txt>
          <Button title="Renvoyer le lien" variant="secondary" disabled={signing} onPress={sendSignLink} />
          <Button
            title="Annuler la demande"
            variant="danger"
            disabled={signing}
            onPress={() =>
              confirm('Annuler la demande de signature ?', 'Le lien envoyé au client ne fonctionnera plus.', async () => {
                try {
                  await cancelSignRequest(doc.id);
                } catch (e) {
                  Alert.alert('Impossible', e instanceof Error ? e.message : 'Erreur inconnue');
                }
              })
            }
          />
        </Card>
      ) : locked ? (
        <Card>
          <Txt variant="strong">{isAvoir ? 'Avoir émis' : 'Facture émise'}</Txt>
          <Txt variant="muted">
            {isAvoir
              ? 'Un avoir émis ne peut plus être modifié ni supprimé.'
              : 'Une facture émise ne peut plus être modifiée ni supprimée. Pour la corriger ou l’annuler, établissez un avoir.'}
          </Txt>
        </Card>
      ) : (
        !doc.number && (
          <Txt variant="small">
            Brouillon : le numéro définitif sera attribué au premier envoi du PDF.
          </Txt>
        )
      )}

      <Card>
        <Txt variant="small">Client</Txt>
        <Txt variant="strong">{client?.name ?? 'Client supprimé'}</Txt>
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {STATUSES_BY_TYPE[doc.type].map((st) => (
          <Chip key={st} label={statusLabel(doc.type, st)} selected={doc.status === st} onPress={() => setStatus(st)} />
        ))}
      </View>

      {askPaid && doc.status !== 'paye' && (
        <Card>
          <Txt variant="strong">Comment avez-vous été payé ?</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
            {MANUAL_PAID_METHODS.filter(
              (m) => currentCountry().mobileMoney || (m !== 'wave' && m !== 'orange_money'),
            ).map((m) => (
              <Chip
                key={m}
                label={PAYMENT_METHOD_LABELS[m]}
                selected={false}
                onPress={() => {
                  markPaid(doc.id, m);
                  setAskPaid(false);
                }}
              />
            ))}
          </View>
          <Button title="Annuler" variant="secondary" onPress={() => setAskPaid(false)} />
        </Card>
      )}
      {doc.status === 'paye' && !!doc.paidAt && (
        <Txt variant="small">
          {isAvoir ? 'Remboursé' : 'Encaissée'} le {formatDate(doc.paidAt)}
          {doc.paidMethod ? ` · ${PAYMENT_METHOD_LABELS[doc.paidMethod]}` : ''}
        </Txt>
      )}

      <Field
        label="Objet"
        placeholder="Ex : Rénovation salle de bain"
        editable={!locked}
        value={doc.title}
        onChangeText={(title) => set({ title })}
      />

      <Txt variant="subtitle">Prestations</Txt>
      {doc.lines.map((l, i) => (
        <LineEditor
          key={l.id}
          line={l}
          index={i}
          vatExempt={settings.vatExempt}
          locked={locked}
          onChange={(patch) => setLine(l.id, patch)}
          onRemove={
            !locked && doc.lines.length > 1
              ? () => set({ lines: doc.lines.filter((x) => x.id !== l.id) })
              : undefined
          }
        />
      ))}
      {!locked && (
        <Button title="+ Ajouter une ligne" variant="secondary" onPress={() => set({ lines: [...doc.lines, newLine()] })} />
      )}

      <Card>
        <Row>
          <Txt variant="muted">Total HT</Txt>
          <Txt>{formatMoney(totals.ht)}</Txt>
        </Row>
        {settings.vatExempt ? (
          <Txt variant="small">{currentCountry().vatExemptMention}</Txt>
        ) : (
          totals.vatByRate.map((v) => (
            <Row key={v.rate}>
              <Txt variant="muted">TVA {v.rate} %</Txt>
              <Txt>{formatMoney(v.vat)}</Txt>
            </Row>
          ))
        )}
        <Row>
          <Txt variant="subtitle">{isAvoir ? 'Montant de l’avoir TTC' : 'Total TTC'}</Txt>
          <Txt variant="subtitle">{formatMoney(sign * totals.ttc)}</Txt>
        </Row>
      </Card>

      {exceedsInvoice && !locked && (
        <Txt variant="small" style={{ color: t.danger }}>
          ⚠️ Ce montant dépasse ce qui reste à créditer sur la facture ({formatMoney(Math.max(remaining, 0))}).
        </Txt>
      )}

      {!isAvoir && (
        <NumberField
          label={doc.type === 'devis' ? 'Validité du devis (jours)' : 'Délai de paiement (jours)'}
          value={doc.validityDays}
          editable={!locked}
          onChange={(validityDays) => set({ validityDays: Math.round(validityDays) })}
        />
      )}
      <Field
        label="Notes (visibles sur le document)"
        placeholder={isAvoir ? 'Motif de l’avoir : erreur de prix, prestation annulée…' : 'Conditions, délais d’intervention, acompte…'}
        multiline
        editable={!locked}
        value={doc.notes}
        onChangeText={(notes) => set({ notes })}
      />

      <Button
        title={sharing ? 'Génération…' : needsIssueConfirm ? `Émettre et envoyer ${isAvoir ? 'l’avoir' : 'la facture'}` : 'Envoyer le PDF'}
        disabled={sharing}
        onPress={share}
      />

      {doc.type === 'devis' && !doc.signature && !doc.signRequest && (
        <>
          <Button
            title={signing ? 'Préparation…' : '✍️ Faire signer sur place'}
            disabled={signing}
            onPress={startSigning}
          />
          {remoteSignAvailable() && (
            <Button
              title={signing ? 'Préparation…' : '📩 Envoyer un lien de signature'}
              variant="secondary"
              disabled={signing}
              onPress={sendSignLink}
            />
          )}
        </>
      )}

      {doc.type === 'devis' &&
        (linkedInvoice ? (
          <Button
            title={`Voir la ${docLabel(linkedInvoice).toLowerCase()}`}
            variant="secondary"
            onPress={() => router.push(`/documents/${linkedInvoice.id}`)}
          />
        ) : (
          <Button
            title="Transformer en facture"
            variant="secondary"
            onPress={() => {
              const f = convertToInvoice(doc.id);
              if (f) router.push(`/documents/${f.id}`);
            }}
          />
        ))}

      {doc.type === 'facture' && doc.onlinePayment && (
        <Card style={{ borderWidth: 1, borderColor: t.success }}>
          <Txt variant="strong" style={{ color: t.success }}>
            ✅ Payée en ligne
          </Txt>
          <Txt variant="muted">
            {formatMoney(doc.onlinePayment.amount)} reçus via PayDunya le {formatDate(doc.onlinePayment.at)}
            {doc.onlinePayment.payerName ? ` · ${doc.onlinePayment.payerName}` : ''}.
          </Txt>
          {!!doc.onlinePayment.receiptUrl && (
            <Button
              title="Voir le reçu PayDunya"
              variant="secondary"
              onPress={() => Linking.openURL(doc.onlinePayment!.receiptUrl!)}
            />
          )}
        </Card>
      )}

      {doc.type !== 'devis' && !!doc.number && (
        <EInvoiceCard doc={doc} client={client} settings={settings} sourceInvoice={sourceInvoice} />
      )}

      {doc.type === 'facture' && !!doc.number && doc.status === 'envoye' && (
        <RemindersCard
          doc={doc}
          allDocs={allDocs}
          clientName={client?.name}
          onRemind={async () => {
            const level = Math.min(3, (doc.reminders?.length ?? 0) + 1);
            const due = amountDue(doc, allDocs, settings.vatExempt);
            const payUrl = await ensurePayUrl(doc.id);
            const res = await Share.share({ message: reminderMessage(doc, client, settings, due, level, payUrl) });
            // iOS indique si le partage a été annulé ; Android renvoie toujours « sharedAction ».
            if (res.action === Share.sharedAction) addManualReminder(doc.id, level);
          }}
          onSendPayLink={async () => {
            const due = amountDue(doc, allDocs, settings.vatExempt);
            const payUrl = await ensurePayUrl(doc.id);
            if (!payUrl && paymentLinksAvailable() && !getAccount().userId) {
              Alert.alert(
                'Lien de paiement',
                'Connectez-vous (Réglages > Compte) pour envoyer un lien de paiement en ligne. Le message contiendra en attendant vos numéros Wave / Orange Money.',
              );
            }
            await Share.share({ message: paymentRequestMessage(doc, client, settings, due, payUrl) });
          }}
        />
      )}

      {doc.type === 'facture' && locked && (
        <>
          {creditNotes.length > 0 && <Txt variant="subtitle">Avoirs</Txt>}
          {creditNotes.map((c) => (
            <Card key={c.id} onPress={() => router.push(`/documents/${c.id}`)}>
              <Row>
                <Txt variant="strong">{docLabel(c)}</Txt>
                <Txt variant="strong">{formatMoney(-computeTotals(c, settings.vatExempt).ttc)}</Txt>
              </Row>
            </Card>
          ))}
          {remaining > 0.005 && (
            <Button
              title="Établir un avoir"
              variant="secondary"
              onPress={() => {
                try {
                  const a = createCreditNote(doc.id);
                  router.push(`/documents/${a.id}`);
                } catch (e) {
                  Alert.alert('Impossible', e instanceof Error ? e.message : 'Erreur inconnue');
                }
              }}
            />
          )}
        </>
      )}

      {!locked && (
      <Button
        title="Supprimer"
        variant="danger"
        onPress={() =>
          confirm('Supprimer ce document ?', 'Cette action est définitive.', () => {
            deleteDoc(doc.id);
            router.back();
          })
        }
      />
      )}
    </Screen>
  );
}

function LineEditor({
  line,
  index,
  vatExempt,
  locked,
  onChange,
  onRemove,
}: {
  line: Line;
  index: number;
  vatExempt: boolean;
  locked: boolean;
  onChange: (patch: Partial<Line>) => void;
  onRemove?: () => void;
}) {
  const t = useTheme();
  return (
    <Card style={{ borderLeftWidth: 3, borderLeftColor: t.tint }}>
      <Row>
        <Txt variant="small">Ligne {index + 1}</Txt>
        <Txt variant="strong">{formatMoney(lineTotalHT(line))} HT</Txt>
      </Row>
      <Field
        label="Désignation"
        placeholder="Ex : Pose carrelage 60x60"
        multiline
        editable={!locked}
        value={line.label}
        onChangeText={(label) => onChange({ label })}
      />
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <NumberField label="Quantité" editable={!locked} value={line.qty} onChange={(qty) => onChange({ qty })} />
        </View>
        <View style={{ width: 70 }}>
          <Field label="Unité" editable={!locked} value={line.unit} onChangeText={(unit) => onChange({ unit })} />
        </View>
        <View style={{ flex: 1.3 }}>
          <NumberField label={`Prix U. HT (${currentCountry().currencyLabel})`} editable={!locked} value={line.unitPrice} onChange={(unitPrice) => onChange({ unitPrice })} />
        </View>
      </View>
      {!vatExempt && (
        <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
          {currentCountry().vatRates.map((r) => (
            <Chip
              key={r}
              label={`TVA ${String(r).replace('.', ',')} %`}
              selected={line.vatRate === r}
              onPress={() => !locked && onChange({ vatRate: r })}
            />
          ))}
        </View>
      )}
      {onRemove && <Button title="Retirer la ligne" variant="danger" onPress={onRemove} />}
    </Card>
  );
}

/** Champ numérique qui accepte la virgule et garde la saisie en cours (ex : « 12, »). */
function NumberField({
  label,
  value,
  onChange,
  editable = true,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  editable?: boolean;
}) {
  const [text, setText] = useState(value ? String(value).replace('.', ',') : '');
  return (
    <Field
      label={label}
      keyboardType="decimal-pad"
      editable={editable}
      placeholder="0"
      value={text}
      onChangeText={(v) => {
        setText(v);
        onChange(parseNumber(v));
      }}
    />
  );
}

function SignaturePreview({ signature, color }: { signature: Signature; color: string }) {
  const h = 90;
  const w = (signature.width / signature.height) * h;
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Svg width={w} height={h} viewBox={`0 0 ${signature.width} ${signature.height}`}>
        {signature.paths.map((d, i) => (
          <Path key={i} d={d} stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ))}
      </Svg>
    </View>
  );
}

/** Lien de paiement de la facture ; au besoin on synchronise pour que le serveur l'attribue. */
async function ensurePayUrl(docId: string) {
  const existing = payUrlFor(docId);
  if (existing || !paymentLinksAvailable() || !getAccount().userId) return existing;
  await syncNow();
  return payUrlFor(docId);
}

/** Suivi du paiement d'une facture émise : échéance, retard, relances envoyées. */
/** Facture électronique : conformité, export du XML et transmission via la plateforme agréée. */
function EInvoiceCard({
  doc,
  client,
  settings,
  sourceInvoice,
}: {
  doc: Doc;
  client: Client | undefined;
  settings: Settings;
  sourceInvoice: Doc | undefined;
}) {
  const t = useTheme();
  const sub = useAppState((s) => s.einvoice.submissions[doc.id]);
  const accountStatus = useAppState((s) => s.einvoice.account?.status);
  const [busy, setBusy] = useState(false);
  const issues = einvoiceIssues(doc, client, settings);
  const transmit = transmitApplies(settings, client);
  const transmitBlockers = transmit ? transmitIssues(doc, client, settings) : [];
  const canResend = !sub || sub.state === 'error' || sub.state === 'invalid';

  const send = () =>
    confirm(
      'Transmettre la facture ?',
      `${DOC_TYPE_LABELS[doc.type]} ${doc.number} sera déposée sur la plateforme de ${client?.name ?? 'votre client'} via B2Brouter. Une facture transmise ne peut plus être retirée : corrigez-la ensuite par un avoir.`,
      () => {
        setBusy(true);
        transmitInvoice(doc.id)
          .catch((e) => Alert.alert('Transmission impossible', e instanceof Error ? e.message : 'Erreur inconnue'))
          .finally(() => setBusy(false));
      },
      'Transmettre',
    );

  return (
    <Card>
      <Row>
        <Txt variant="strong">🧾 Facture électronique</Txt>
        <Txt
          variant="small"
          style={{ color: issues.length || (sub && EINVOICE_PROBLEM_STATES.has(sub.state)) ? t.danger : undefined }}>
          {sub
            ? (EINVOICE_STATE_LABELS[sub.state] ?? sub.state)
            : issues.length
              ? `${issues.length} info${issues.length > 1 ? 's' : ''} manquante${issues.length > 1 ? 's' : ''}`
              : '✓ Conforme EN 16931'}
        </Txt>
      </Row>

      {sub ? (
        <>
          <Txt variant="muted">
            Transmise le {formatDate(sub.sentAt)} via B2Brouter{sub.paymentReported ? ' · encaissement déclaré' : ''}.
          </Txt>
          {sub.reasons.map((r) => (
            <Txt key={r.code + r.text} variant="small" style={{ color: t.danger }}>
              • {r.text || r.code}
            </Txt>
          ))}
          {!!sub.lastError && (sub.state === 'error' || sub.state === 'invalid') && (
            <Txt variant="small" style={{ color: t.danger }}>
              {sub.lastError}
            </Txt>
          )}
          {(sub.state === 'refused' || sub.state === 'annotated') && (
            <Txt variant="small">Corrigez par un avoir puis une nouvelle facture si nécessaire.</Txt>
          )}
        </>
      ) : issues.length > 0 ? (
        issues.map((i) => (
          <Txt key={i} variant="small">
            • {i}
          </Txt>
        ))
      ) : (
        <Txt variant="muted">Le PDF partagé est au format Factur-X : lisible par votre client et contenant les données structurées.</Txt>
      )}

      {transmit && canResend && (
        <>
          {transmitBlockers.map((i) => (
            <Txt key={i} variant="small">
              • {i}
            </Txt>
          ))}
          {accountStatus !== 'active' ? (
            <Button title="Activer la transmission" variant="secondary" onPress={() => router.push('/reglages/facture-electronique')} />
          ) : (
            <Button
              title={busy ? 'Transmission…' : sub ? '📡 Retransmettre' : '📡 Transmettre via la plateforme agréée'}
              disabled={busy || transmitBlockers.length > 0 || !settings.isPro}
              onPress={send}
            />
          )}
        </>
      )}

      <Button
        title="Exporter le XML (EN 16931)"
        variant="secondary"
        onPress={() =>
          void shareInvoiceXml(doc, client, settings, sourceInvoice).catch((e) =>
            Alert.alert('Export impossible', e instanceof Error ? e.message : 'Erreur inconnue'),
          )
        }
      />
    </Card>
  );
}

function RemindersCard({
  doc,
  allDocs,
  clientName,
  onRemind,
  onSendPayLink,
}: {
  doc: Doc;
  allDocs: Doc[];
  clientName?: string;
  onRemind: () => Promise<void>;
  onSendPayLink: () => Promise<void>;
}) {
  const t = useTheme();
  const settings = useAppState((s) => s.settings);
  const declared = useAppState((s) => s.reminders.declared[doc.id]);
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert('Impossible', e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setBusy(false);
    }
  };
  const autoSent = useAppState((s) => s.reminders.log[doc.id]);
  const late = isOverdue(doc, allDocs, settings.vatExempt);
  const days = daysOverdue(doc);
  const history = [
    ...(doc.reminders ?? []).map((r) => ({ at: r.at, level: r.level, how: 'partagée' })),
    ...(autoSent ?? []).map((r) => ({ at: r.at, level: r.level, how: 'e-mail auto' })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const nextLevel = Math.min(3, (doc.reminders?.length ?? 0) + 1);

  return (
    <Card style={late ? { borderWidth: 1, borderColor: t.danger } : undefined}>
      <Row>
        <Txt variant="strong">Paiement</Txt>
        <Txt variant="strong" style={{ color: late ? t.danger : t.textSecondary }}>
          {late ? `En retard de ${days} j` : `Échéance le ${formatDate(dueDate(doc))}`}
        </Txt>
      </Row>
      <Txt variant="muted">
        Reste dû : {formatMoney(amountDue(doc, allDocs, settings.vatExempt))}
        {late ? ` · échue le ${formatDate(dueDate(doc))}` : ''}
      </Txt>
      {history.map((h, i) => (
        <Txt key={i} variant="small">
          Relance {h.level} ({h.how}) le {formatDate(h.at)}
        </Txt>
      ))}
      {declared ? (
        <View style={{ gap: Spacing.two, padding: Spacing.two, borderRadius: 10, backgroundColor: t.backgroundElement }}>
          <Txt variant="strong">💰 Paiement déclaré par le client</Txt>
          <Txt variant="muted">
            {declared.payerName} dit avoir payé par {PAYMENT_METHOD_LABELS[declared.method] ?? declared.method}
            {declared.reference ? ` (réf. ${declared.reference})` : ''} le {formatDate(declared.at)}. Vérifiez la
            réception sur votre compte avant de confirmer.
          </Txt>
          <Button
            title="✓ J’ai bien reçu le paiement"
            disabled={busy}
            onPress={run(() => confirmDeclaredPayment(doc.id))}
          />
          <Button
            title="Je n’ai rien reçu"
            variant="secondary"
            disabled={busy}
            onPress={() =>
              Alert.alert('Paiement non reçu', 'La déclaration sera effacée et les relances reprendront.', [
                { text: 'Annuler', style: 'cancel' },
                { text: 'Confirmer', style: 'destructive', onPress: run(() => rejectDeclaredPayment(doc.id)) },
              ])
            }
          />
        </View>
      ) : (
        <>
          <Button title="💳 Envoyer le lien de paiement" disabled={busy} onPress={run(onSendPayLink)} />
          {late && (
            <Button
              title={`📣 Relancer ${clientName ?? 'le client'} (relance ${nextLevel})`}
              variant="secondary"
              disabled={busy}
              onPress={run(onRemind)}
            />
          )}
        </>
      )}
      {late && !declared && settings.autoReminders && settings.isPro && (
        <Txt variant="small">Relances e-mail automatiques activées (J+1, J+8, J+15 après l’échéance).</Txt>
      )}
    </Card>
  );
}
