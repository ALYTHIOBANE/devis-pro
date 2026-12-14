import { useMemo, useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Card, Chip, Row, Screen, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { PERIOD_KEYS, paymentsCsv, periodFor, salesJournalCsv, type PeriodKey } from '@/lib/accounting-export';
import { formatMoney } from '@/lib/money';
import { shareTextFile } from '@/lib/share-file';
import { useAppState } from '@/lib/store';

export default function ExportScreen() {
  const docs = useAppState((s) => s.docs);
  const clients = useAppState((s) => s.clients);
  const vatExempt = useAppState((s) => s.settings.vatExempt);
  const [key, setKey] = useState<PeriodKey>('lastMonth');
  const [busy, setBusy] = useState(false);

  const period = useMemo(() => periodFor(key), [key]);
  const sales = useMemo(() => salesJournalCsv(docs, clients, vatExempt, period), [docs, clients, vatExempt, period]);
  const pays = useMemo(() => paymentsCsv(docs, clients, vatExempt, period), [docs, clients, vatExempt, period]);

  const share = async (kind: 'ventes' | 'encaissements') => {
    setBusy(true);
    try {
      const csv = kind === 'ventes' ? sales.csv : pays.csv;
      await shareTextFile(
        `devis-pro-${kind}-${period.slug}.csv`,
        csv,
        'text/csv',
        'public.comma-separated-values-text',
        kind === 'ventes' ? `Journal des ventes — ${period.label}` : `Encaissements — ${period.label}`,
      );
    } catch (e) {
      Alert.alert('Export impossible', e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Txt variant="muted">
        Envoyez à votre comptable vos factures et vos encaissements au format CSV (ouvrable dans Excel, LibreOffice ou
        Google Sheets).
      </Txt>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {PERIOD_KEYS.map((k) => (
          <Chip key={k} label={periodFor(k).label} selected={k === key} onPress={() => setKey(k)} />
        ))}
      </View>

      <Card>
        <Txt variant="strong">Journal des ventes</Txt>
        <Txt variant="muted">
          {sales.count === 0
            ? 'Aucune facture ni aucun avoir émis sur la période.'
            : `${sales.count} document${sales.count > 1 ? 's' : ''} émis (avoirs déduits)`}
        </Txt>
        {sales.count > 0 && (
          <>
            <Row>
              <Txt>Chiffre d’affaires HT</Txt>
              <Txt variant="strong">{formatMoney(sales.ht)}</Txt>
            </Row>
            {!vatExempt && (
              <Row>
                <Txt>TVA collectée</Txt>
                <Txt variant="strong">{formatMoney(sales.vat)}</Txt>
              </Row>
            )}
            <Row>
              <Txt>Total TTC</Txt>
              <Txt variant="strong">{formatMoney(sales.ttc)}</Txt>
            </Row>
          </>
        )}
        <Button
          title="📤 Partager le journal des ventes"
          disabled={busy || sales.count === 0}
          onPress={() => void share('ventes')}
        />
      </Card>

      <Card>
        <Txt variant="strong">Encaissements</Txt>
        <Txt variant="muted">
          {pays.count === 0
            ? 'Aucun encaissement sur la période.'
            : `${pays.count} mouvement${pays.count > 1 ? 's' : ''} (remboursements déduits)`}
        </Txt>
        {pays.count > 0 && (
          <Row>
            <Txt>Total encaissé</Txt>
            <Txt variant="strong">{formatMoney(pays.total)}</Txt>
          </Row>
        )}
        <Button
          title="📤 Partager les encaissements"
          variant="secondary"
          disabled={busy || pays.count === 0}
          onPress={() => void share('encaissements')}
        />
      </Card>

      <Txt variant="small">
        Les factures sont classées par date d’émission, les encaissements par date de paiement. Les brouillons ne sont
        pas exportés. Les factures restent à conserver 10 ans : gardez aussi leurs PDF.
      </Txt>
    </Screen>
  );
}
