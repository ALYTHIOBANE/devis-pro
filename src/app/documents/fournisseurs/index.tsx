import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Card, Chip, Empty, Row, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { needsAction, receivedAmount, receivedStatus } from '@/lib/einvoice-transmit';
import { formatDate, formatMoney } from '@/lib/money';
import { useAppState } from '@/lib/store';
import { syncNow } from '@/lib/sync';

type Filter = 'todo' | 'all';

/** Factures fournisseurs reçues via la plateforme agréée. */
export default function FournisseursScreen() {
  const t = useTheme();
  const inbox = useAppState((st) => st.einvoice.inbox);
  const active = useAppState((st) => st.einvoice.account?.status === 'active');
  const [filter, setFilter] = useState<Filter>('todo');
  const [refreshing, setRefreshing] = useState(false);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  const todo = inbox.filter(needsAction);
  const shown = filter === 'todo' ? todo : inbox;
  const toPay = todo.reduce((sum, r) => sum + (r.currency === 'EUR' ? (r.total ?? 0) : 0), 0);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await syncNow();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      contentContainerStyle={{ padding: Spacing.three, gap: Spacing.three }}>
      {!active && (
        <Card onPress={() => router.navigate('/reglages/facture-electronique')}>
          <Txt variant="strong">Activez la facture électronique</Txt>
          <Txt variant="muted">
            Une fois votre entreprise inscrite à l’annuaire, les factures de vos fournisseurs arrivent ici
            automatiquement.
          </Txt>
        </Card>
      )}

      {todo.length > 0 && (
        <Card>
          <Txt variant="muted">À traiter</Txt>
          <Txt variant="title">{formatMoney(toPay)}</Txt>
          <Txt variant="small">
            {todo.length} facture{todo.length > 1 ? 's' : ''} en attente de votre réponse
          </Txt>
        </Card>
      )}

      <Row style={{ justifyContent: 'flex-start', gap: Spacing.two }}>
        <Chip label={`À traiter (${todo.length})`} selected={filter === 'todo'} onPress={() => setFilter('todo')} />
        <Chip label={`Toutes (${inbox.length})`} selected={filter === 'all'} onPress={() => setFilter('all')} />
      </Row>

      {shown.length === 0 ? (
        <Empty
          title={filter === 'todo' ? 'Rien à traiter' : 'Aucune facture reçue'}
          subtitle={
            filter === 'todo'
              ? 'Toutes les factures de vos fournisseurs ont reçu une réponse.'
              : 'Les factures que vos fournisseurs vous adressent par la plateforme agréée apparaîtront ici.'
          }
        />
      ) : (
        shown.map((r) => {
          const late = needsAction(r) && r.dueDate !== null && r.dueDate < today;
          return (
            <Card key={r.id} onPress={() => router.navigate(`/documents/fournisseurs/${r.id}`)}>
              <Row>
                <Txt variant="strong" style={{ flex: 1 }} numberOfLines={1}>
                  {r.supplierName || 'Fournisseur'}
                </Txt>
                <Txt variant="strong">{receivedAmount(r)}</Txt>
              </Row>
              <Row>
                <Txt variant="small">
                  {r.number}
                  {r.issueDate ? ` · ${formatDate(r.issueDate)}` : ''}
                </Txt>
                <View>
                  <Txt
                    variant="small"
                    style={{
                      color: late
                        ? t.danger
                        : r.decision === 'refused' || r.decision === 'annotated'
                          ? t.danger
                          : r.decision
                            ? t.success
                            : t.textSecondary,
                    }}>
                    {late ? `Échue le ${formatDate(r.dueDate!)}` : receivedStatus(r)}
                  </Txt>
                </View>
              </Row>
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}
