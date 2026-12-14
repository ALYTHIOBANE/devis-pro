import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';

import { MethodBars, MonthlyBars } from '@/components/cash-charts';
import { Card, Empty, Row, Screen, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cashflowStats } from '@/lib/cashflow';
import { formatDate, formatMoney } from '@/lib/money';
import { PAYMENT_METHOD_LABELS } from '@/lib/payments';
import { useAppState } from '@/lib/store';

const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export default function EncaissementsScreen() {
  const t = useTheme();
  const docs = useAppState((s) => s.docs);
  const clients = useAppState((s) => s.clients);
  const vatExempt = useAppState((s) => s.settings.vatExempt);
  const stats = useMemo(() => cashflowStats(docs, vatExempt), [docs, vatExempt]);
  const clientName = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);
  const now = new Date();

  const hasData = stats.recent.length > 0 || stats.toCollectCount > 0;
  if (!hasData) {
    return (
      <Screen>
        <Empty
          title="Aucun encaissement"
          subtitle="Marquez vos factures « Payée » (ou laissez vos clients payer en ligne) : vos encaissements s’afficheront ici, mois par mois."
        />
      </Screen>
    );
  }

  const diff = stats.thisMonth - stats.lastMonth;
  const methods = stats.byMethod.map((m) => ({
    label: m.method === 'inconnu' ? 'Non précisé' : PAYMENT_METHOD_LABELS[m.method],
    total: m.total,
    count: m.count,
  }));

  return (
    <Screen>
      {/* Chiffres clés */}
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <Kpi
          label={`Encaissé en ${MONTH_NAMES[now.getMonth()]}`}
          value={formatMoney(stats.thisMonth)}
          sub={
            stats.lastMonth === 0 && stats.thisMonth === 0
              ? undefined
              : `${diff >= 0 ? '+' : '−'}${formatMoney(Math.abs(diff))} vs mois dernier`
          }
        />
        <Kpi label="Sur 12 mois" value={formatMoney(stats.last12)} sub={`${now.getFullYear()} : ${formatMoney(stats.thisYear)}`} />
      </View>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <Kpi
          label="À encaisser"
          value={formatMoney(stats.toCollect)}
          sub={`${stats.toCollectCount} facture${stats.toCollectCount > 1 ? 's' : ''} envoyée${stats.toCollectCount > 1 ? 's' : ''}`}
        />
        <Kpi
          label="En retard"
          value={formatMoney(stats.overdue)}
          sub={stats.overdueCount ? `⚠️ ${stats.overdueCount} facture${stats.overdueCount > 1 ? 's' : ''} échue${stats.overdueCount > 1 ? 's' : ''}` : '✓ Aucune'}
          tone={stats.overdueCount ? t.danger : undefined}
          onPress={stats.overdueCount ? () => router.navigate('/documents') : undefined}
        />
      </View>

      <Card>
        <Row>
          <Txt variant="strong">Encaissé par mois</Txt>
          <Txt variant="small">12 derniers mois</Txt>
        </Row>
        <MonthlyBars months={stats.months} />
        <Txt variant="small">Touchez un mois pour voir son montant. Montants nets des remboursements.</Txt>
      </Card>

      {methods.length > 0 && (
        <Card>
          <Row>
            <Txt variant="strong">Par moyen de paiement</Txt>
            <Txt variant="small">12 derniers mois</Txt>
          </Row>
          <MethodBars items={methods} />
          {stats.refunds12 > 0 && <Txt variant="small">Remboursements (avoirs) : −{formatMoney(stats.refunds12)}</Txt>}
        </Card>
      )}

      {stats.avgDelayDays !== null && (
        <Card>
          <Row>
            <Txt variant="strong">Délai moyen de paiement</Txt>
            <Txt variant="strong">{stats.avgDelayDays} j</Txt>
          </Row>
          <Txt variant="muted">Entre la date de la facture et son encaissement, sur 12 mois.</Txt>
        </Card>
      )}

      <Card onPress={() => router.push('/encaissements/export')}>
        <Row>
          <Txt variant="strong">📊 Export comptable</Txt>
          <Txt variant="muted">›</Txt>
        </Row>
        <Txt variant="muted">Journal des ventes et encaissements en CSV, à envoyer à votre comptable.</Txt>
      </Card>

      {stats.recent.length > 0 && (
        <>
          <Txt variant="subtitle">Derniers encaissements</Txt>
          {stats.recent.map((e) => (
            <Card key={e.doc.id} onPress={() => router.navigate(`/documents/${e.doc.id}`)}>
              <Row>
                <Txt variant="strong">{e.doc.number}</Txt>
                <Txt variant="strong" style={e.amount < 0 ? { color: t.danger } : undefined}>
                  {e.amount < 0 ? '−' : '+'}
                  {formatMoney(Math.abs(e.amount))}
                </Txt>
              </Row>
              <Row>
                <Txt variant="muted" numberOfLines={1} style={{ flex: 1 }}>
                  {clientName.get(e.doc.clientId) ?? 'Client supprimé'}
                </Txt>
                <Txt variant="small">
                  {formatDate(e.at)} ·{' '}
                  {e.method === 'remboursement'
                    ? 'Remboursement'
                    : e.method === 'inconnu'
                      ? 'Non précisé'
                      : PAYMENT_METHOD_LABELS[e.method]}
                </Txt>
              </Row>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone,
  onPress,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
  onPress?: () => void;
}) {
  return (
    <Card style={{ flex: 1, padding: Spacing.two + 4, gap: 2 }} onPress={onPress}>
      <Txt variant="small" numberOfLines={1}>
        {label}
      </Txt>
      <Txt variant="strong" style={{ fontSize: 15, color: tone }} numberOfLines={1}>
        {value}
      </Txt>
      {sub && (
        <Txt variant="small" numberOfLines={2}>
          {sub}
        </Txt>
      )}
    </Card>
  );
}
