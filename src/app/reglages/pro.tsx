import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, Text, View } from 'react-native';
import { PACKAGE_TYPE, type PurchasesPackage } from 'react-native-purchases';

import { LegalLinks } from '@/components/legal-view';
import { Button, Card, Row, Screen, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { buy, getPackages, MANAGE_SUBSCRIPTIONS_URL, purchasesEnabled, restore } from '@/lib/purchases';
import { FREE_MONTHLY_LIMIT, setPro, useAppState } from '@/lib/store';

const BENEFITS = [
  'Devis et factures illimités',
  'Transformation devis → facture en un tap',
  'PDF professionnels à votre nom',
  'Relances automatiques des factures impayées',
];

function periodLabel(pkg: PurchasesPackage) {
  switch (pkg.packageType) {
    case PACKAGE_TYPE.ANNUAL:
      return '/ an';
    case PACKAGE_TYPE.MONTHLY:
      return '/ mois';
    case PACKAGE_TYPE.WEEKLY:
      return '/ semaine';
    default:
      return '';
  }
}

export default function ProScreen() {
  const t = useTheme();
  const isPro = useAppState((s) => s.settings.isPro);
  const enabled = purchasesEnabled();
  const [packages, setPackages] = useState<PurchasesPackage[] | null>(enabled ? null : []);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    getPackages()
      .then((pkgs) => {
        setPackages(pkgs);
        const annual = pkgs.find((p) => p.packageType === PACKAGE_TYPE.ANNUAL);
        setSelected((annual ?? pkgs[0])?.identifier ?? null);
      })
      .catch((e) => {
        console.warn(e);
        setPackages([]);
      });
  }, [enabled]);

  const onBuy = async () => {
    const pkg = packages?.find((p) => p.identifier === selected);
    if (!pkg) return;
    setBusy(true);
    const result = await buy(pkg);
    setBusy(false);
    if (result === 'success') {
      Alert.alert('Merci !', 'Devis Pro est activé.');
      router.back();
    } else if (result === 'error') {
      Alert.alert('Achat impossible', 'Le paiement n’a pas abouti. Réessayez plus tard.');
    }
  };

  const onRestore = async () => {
    setBusy(true);
    try {
      const ok = await restore();
      Alert.alert(ok ? 'Abonnement restauré' : 'Aucun abonnement', ok ? 'Devis Pro est activé.' : 'Aucun abonnement actif n’a été trouvé pour ce compte.');
    } catch {
      Alert.alert('Erreur', 'Impossible de restaurer les achats.');
    } finally {
      setBusy(false);
    }
  };

  if (isPro) {
    return (
      <Screen>
        <Txt variant="title">Devis Pro actif ✓</Txt>
        <Txt variant="muted">Merci pour votre confiance. Vous profitez de toutes les fonctionnalités.</Txt>
        {MANAGE_SUBSCRIPTIONS_URL && enabled && (
          <Button title="Gérer mon abonnement" variant="secondary" onPress={() => Linking.openURL(MANAGE_SUBSCRIPTIONS_URL!)} />
        )}
        {!enabled && __DEV__ && (
          <Button title="(Dev) Repasser en gratuit" variant="secondary" onPress={() => setPro(false)} />
        )}
      </Screen>
    );
  }

  return (
    <Screen>
      <Txt variant="title">Passez à Devis Pro</Txt>
      <Txt variant="muted">
        L’offre gratuite est limitée à {FREE_MONTHLY_LIMIT} documents par mois. Avec Pro, facturez sans limite.
      </Txt>

      <Card>
        {BENEFITS.map((b) => (
          <Txt key={b}>✓ {b}</Txt>
        ))}
      </Card>

      {packages === null ? (
        <ActivityIndicator />
      ) : packages.length === 0 ? (
        enabled ? (
          <Txt variant="muted">Aucune offre disponible pour le moment.</Txt>
        ) : __DEV__ ? (
          <>
            <Txt variant="small">
              Mode développement : RevenueCat n’est pas configuré (voir .env.example). L’abonnement est simulé.
            </Txt>
            <Button title="(Dev) Activer Pro" onPress={() => setPro(true)} />
          </>
        ) : (
          <Txt variant="muted">Les abonnements ne sont pas disponibles sur cet appareil.</Txt>
        )
      ) : (
        <>
          {packages.map((p) => {
            const isSel = p.identifier === selected;
            return (
              <Pressable
                key={p.identifier}
                onPress={() => setSelected(p.identifier)}
                style={{
                  borderWidth: 2,
                  borderColor: isSel ? t.tint : t.border,
                  borderRadius: 14,
                  padding: Spacing.three,
                  backgroundColor: t.backgroundElement,
                }}>
                <Row>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt variant="strong">{p.packageType === PACKAGE_TYPE.ANNUAL ? 'Annuel' : p.packageType === PACKAGE_TYPE.MONTHLY ? 'Mensuel' : p.product.title}</Txt>
                    {p.packageType === PACKAGE_TYPE.ANNUAL && (
                      <Text style={{ color: t.success, fontWeight: '700', fontSize: 13 }}>Le plus avantageux</Text>
                    )}
                  </View>
                  <Txt variant="strong">
                    {p.product.priceString} {periodLabel(p)}
                  </Txt>
                </Row>
              </Pressable>
            );
          })}
          <Button title={busy ? 'Patientez…' : 'S’abonner'} disabled={busy || !selected} onPress={onBuy} />
          <Txt variant="small" style={{ textAlign: 'center' }}>
            Abonnement renouvelé automatiquement, résiliable à tout moment depuis les réglages de votre store.
          </Txt>
        </>
      )}

      {enabled && <Button title="Restaurer mes achats" variant="secondary" disabled={busy} onPress={onRestore} />}
      <LegalLinks />
    </Screen>
  );
}
