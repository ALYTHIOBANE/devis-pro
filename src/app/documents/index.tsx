import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chip, Empty, Row, Screen, StatusBadge, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { amountDue, daysOverdue, isOverdue } from '@/lib/invoices';
import { computeTotals, formatDate, formatMoney } from '@/lib/money';
import { needsAction } from '@/lib/einvoice-transmit';
import { docLabel, docsCreatedThisMonth, FREE_MONTHLY_LIMIT, useAppState } from '@/lib/store';
import type { DocType } from '@/lib/types';

type Filter = 'tous' | 'retard' | DocType;

export default function DocumentsScreen() {
  const docs = useAppState((s) => s.docs);
  const clients = useAppState((s) => s.clients);
  const settings = useAppState((s) => s.settings);
  const inbox = useAppState((s) => s.einvoice.inbox);
  const inboxActive = useAppState((s) => s.einvoice.account?.status === 'active');
  const inboxTodo = inbox.filter(needsAction).length;
  const [filter, setFilter] = useState<Filter>('tous');
  const t = useTheme();
  const declared = useAppState((s) => s.reminders.declared);

  const clientName = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);

  const stats = useMemo(() => {
    let encaisse = 0;
    let enAttente = 0;
    let devisEnCours = 0;
    const invoiceStatus = new Map(docs.filter((d) => d.type === 'facture').map((d) => [d.id, d.status]));
    for (const d of docs) {
      const { ttc } = computeTotals(d, settings.vatExempt);
      if (d.type === 'facture' && d.status === 'paye') encaisse += ttc;
      if (d.type === 'facture' && d.status === 'envoye') enAttente += ttc;
      if (d.type === 'devis' && d.status === 'envoye') devisEnCours += ttc;
      if (d.type === 'avoir' && d.number) {
        // Avoir remboursé : sort de l'encaissé. Avoir émis sur une facture non payée : réduit ce qui reste dû.
        if (d.status === 'paye') encaisse -= ttc;
        else if (invoiceStatus.get(d.sourceInvoiceId ?? '') === 'envoye') enAttente -= ttc;
      }
    }
    return { encaisse, enAttente, devisEnCours };
  }, [docs, settings.vatExempt]);

  const usedThisMonth = useMemo(() => docsCreatedThisMonth(docs), [docs]);

  // Factures en retard : id -> jours de retard, et montant total dû.
  const overdue = useMemo(() => {
    const days = new Map<string, number>();
    let total = 0;
    for (const d of docs) {
      if (isOverdue(d, docs, settings.vatExempt)) {
        days.set(d.id, daysOverdue(d));
        total += amountDue(d, docs, settings.vatExempt);
      }
    }
    return { days, total };
  }, [docs, settings.vatExempt]);

  const visible =
    filter === 'tous'
      ? docs
      : filter === 'retard'
        ? docs.filter((d) => overdue.days.has(d.id))
        : docs.filter((d) => d.type === filter);

  return (
    <Screen>
      <Row style={{ alignItems: 'stretch' }}>
        <Stat label="Encaissé" value={stats.encaisse} />
        <Stat label="À encaisser" value={stats.enAttente} />
        <Stat label="Devis envoyés" value={stats.devisEnCours} />
      </Row>

      {settings.country === 'FR' && (inboxActive || inbox.length > 0) && (
        <Card
          onPress={() => router.navigate('/documents/fournisseurs')}
          style={inboxTodo > 0 ? { borderWidth: 1, borderColor: t.tint } : undefined}>
          <Row>
            <Txt variant="strong">📥 Factures fournisseurs</Txt>
            <Txt variant="small" style={inboxTodo > 0 ? { color: t.tint } : undefined}>
              {inboxTodo > 0 ? `${inboxTodo} à traiter` : `${inbox.length} reçue${inbox.length > 1 ? 's' : ''}`}
            </Txt>
          </Row>
        </Card>
      )}

      {Object.keys(declared).some((id) => docs.some((d) => d.id === id && d.status === 'envoye')) && (
        <Card style={{ borderWidth: 1, borderColor: t.success }}>
          <Txt variant="strong" style={{ color: t.success }}>
            💰 Paiement à vérifier
          </Txt>
          <Txt variant="muted">Un client a signalé un paiement : ouvrez la facture pour le confirmer.</Txt>
        </Card>
      )}

      {overdue.days.size > 0 && (
        <Card onPress={() => setFilter('retard')} style={{ borderWidth: 1, borderColor: t.danger }}>
          <Row>
            <Txt variant="strong" style={{ color: t.danger }}>
              {overdue.days.size} facture{overdue.days.size > 1 ? 's' : ''} en retard
            </Txt>
            <Txt variant="strong" style={{ color: t.danger }}>
              {formatMoney(overdue.total)}
            </Txt>
          </Row>
          <Txt variant="muted">Touchez pour les voir et relancer vos clients.</Txt>
        </Card>
      )}

      {!settings.isPro && (
        <Txt variant="small">
          Offre gratuite : {Math.min(usedThisMonth, FREE_MONTHLY_LIMIT)}/{FREE_MONTHLY_LIMIT} documents ce mois-ci
        </Txt>
      )}

      <Button title="+ Nouveau devis ou facture" onPress={() => router.push('/documents/new')} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        <Chip label="Tous" selected={filter === 'tous'} onPress={() => setFilter('tous')} />
        <Chip label="Devis" selected={filter === 'devis'} onPress={() => setFilter('devis')} />
        <Chip label="Factures" selected={filter === 'facture'} onPress={() => setFilter('facture')} />
        {overdue.days.size > 0 && (
          <Chip label="En retard" selected={filter === 'retard'} onPress={() => setFilter('retard')} />
        )}
        {docs.some((d) => d.type === 'avoir') && (
          <Chip label="Avoirs" selected={filter === 'avoir'} onPress={() => setFilter('avoir')} />
        )}
      </View>

      {visible.length === 0 ? (
        <Empty
          title="Aucun document"
          subtitle="Créez votre premier devis en moins d'une minute, directement sur le chantier."
        />
      ) : (
        visible.map((d) => (
          <Card key={d.id} onPress={() => router.push(`/documents/${d.id}`)}>
            <Row>
              <Txt variant="strong">
                {docLabel(d)}
              </Txt>
              <StatusBadge status={d.status} type={d.type} />
            </Row>
            <Row>
              <Txt variant="muted" numberOfLines={1} style={{ flex: 1 }}>
                {clientName.get(d.clientId) ?? 'Client supprimé'}
                {d.title ? ` · ${d.title}` : ''}
              </Txt>
              <Txt variant="strong">
                {formatMoney((d.type === 'avoir' ? -1 : 1) * computeTotals(d, settings.vatExempt).ttc)}
              </Txt>
            </Row>
            <Row>
              <Txt variant="small">{formatDate(d.date)}</Txt>
              {declared[d.id] && d.status === 'envoye' ? (
                <Txt variant="small" style={{ color: t.success }}>
                  Paiement à vérifier
                </Txt>
              ) : overdue.days.has(d.id) && (
                <Txt variant="small" style={{ color: t.danger }}>
                  En retard de {overdue.days.get(d.id)} j
                </Txt>
              )}
            </Row>
          </Card>
        ))
      )}
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card style={{ flex: 1, padding: Spacing.two + 4, gap: Spacing.one }}>
      <Txt variant="small">{label}</Txt>
      <Txt variant="strong" style={{ fontSize: 15 }}>
        {formatMoney(value)}
      </Txt>
    </Card>
  );
}
