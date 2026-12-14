/**
 * Graphiques du tableau de bord des encaissements, en vues natives (pas de bibliothèque).
 * Une seule série : une seule teinte ; le mois touché est mis en avant, les autres atténués.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { MonthBucket } from '@/lib/cashflow';
import { formatMoney } from '@/lib/money';

const CHART_HEIGHT = 140;

/** « 1,2 M », « 350 k » : pour les graduations, jamais pour les montants affichés en clair. */
export function compact(n: number) {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',')} M`;
  if (a >= 1e3) return `${Math.round(n / 1e3)} k`;
  return String(Math.round(n));
}

export function MonthlyBars({ months }: { months: MonthBucket[] }) {
  const t = useTheme();
  const [selected, setSelected] = useState(months.length - 1);
  const max = Math.max(...months.map((m) => m.net), 0);
  const m = months[selected];

  return (
    <View style={{ gap: Spacing.two }}>
      {/* Valeur du mois sélectionné (remplace l'infobulle au survol, inexistante au doigt). */}
      <View>
        <Txt variant="small">
          {m.label} {m.year}
          {m.refunded > 0 ? ` · ${formatMoney(m.received)} reçus, ${formatMoney(m.refunded)} remboursés` : ''}
        </Txt>
        <Txt variant="strong" style={{ fontSize: 20 }}>
          {formatMoney(m.net)}
        </Txt>
      </View>

      <View style={{ height: CHART_HEIGHT + 20 }}>
        {/* Graduations discrètes : le maximum et zéro. */}
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, height: 1, backgroundColor: t.border }} />
          <Txt variant="small" style={{ fontSize: 10, marginLeft: 4 }}>
            {compact(max)}
          </Txt>
        </View>
        <View
          style={{ position: 'absolute', left: 0, right: 30, top: CHART_HEIGHT, height: 1, backgroundColor: t.border }}
        />

        <View style={{ flexDirection: 'row', height: CHART_HEIGHT, alignItems: 'flex-end', marginRight: 30, gap: 2 }}>
          {months.map((mo, i) => {
            const h = max > 0 ? Math.max(mo.net > 0 ? 3 : 0, (Math.max(0, mo.net) / max) * CHART_HEIGHT) : 0;
            const active = i === selected;
            return (
              <Pressable
                key={mo.key}
                onPress={() => setSelected(i)}
                accessibilityRole="button"
                accessibilityLabel={`${mo.label} ${mo.year} : ${formatMoney(mo.net)}`}
                // Zone de toucher plus grande que la barre : toute la colonne.
                style={{ flex: 1, height: CHART_HEIGHT, justifyContent: 'flex-end', alignItems: 'center' }}>
                <View
                  style={{
                    width: '70%',
                    maxWidth: 22,
                    height: h,
                    backgroundColor: t.tint,
                    opacity: active ? 1 : 0.35,
                    borderTopLeftRadius: 4,
                    borderTopRightRadius: 4,
                  }}
                />
              </Pressable>
            );
          })}
        </View>

        <View style={{ flexDirection: 'row', marginRight: 30, marginTop: 4, gap: 2 }}>
          {months.map((mo, i) => (
            <Txt
              key={mo.key}
              variant="small"
              numberOfLines={1}
              style={{
                flex: 1,
                textAlign: 'center',
                fontSize: 9,
                color: i === selected ? t.text : t.textSecondary,
                fontWeight: i === selected ? '700' : '400',
              }}>
              {/* Initiale seulement : 12 mois tiennent sur un téléphone. */}
              {mo.label.charAt(0).toUpperCase()}
            </Txt>
          ))}
        </View>
      </View>
    </View>
  );
}

/** Répartition par moyen de paiement : barres horizontales triées, étiquetées en clair. */
export function MethodBars({ items }: { items: { label: string; total: number; count: number }[] }) {
  const t = useTheme();
  const sum = items.reduce((s, x) => s + x.total, 0);
  const max = Math.max(...items.map((x) => x.total), 0);
  return (
    <View style={{ gap: Spacing.two + 2 }}>
      {items.map((x) => (
        <View key={x.label} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two }}>
            <Txt style={{ flex: 1 }} numberOfLines={1}>
              {x.label}
              <Txt variant="small"> · {x.count} facture{x.count > 1 ? 's' : ''}</Txt>
            </Txt>
            <Txt variant="strong">{formatMoney(x.total)}</Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: t.backgroundElement }}>
              <View
                style={{
                  width: `${max > 0 ? Math.max(2, (x.total / max) * 100) : 0}%`,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: t.tint,
                }}
              />
            </View>
            <Txt variant="small" style={{ width: 38, textAlign: 'right' }}>
              {sum > 0 ? Math.round((x.total / sum) * 100) : 0} %
            </Txt>
          </View>
        </View>
      ))}
    </View>
  );
}
