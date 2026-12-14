import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { useNotificationRouting } from '@/hooks/use-notification-routing';
import { useTheme } from '@/hooks/use-theme';
import { initPurchases } from '@/lib/purchases';
import { initSync } from '@/lib/sync';

export default function RootLayout() {
  const scheme = useColorScheme();

  useEffect(() => {
    // Achats d'abord : la synchro lie ensuite l'abonnement au compte connecté.
    initPurchases().finally(initSync);
  }, []);
  useNotificationRouting();
  const colors = useTheme();

  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <NativeTabs
        backgroundColor={colors.background}
        indicatorColor={colors.backgroundElement}
        tintColor={colors.tint}
        labelStyle={{ selected: { color: colors.tint } }}>
        <NativeTabs.Trigger name="index" hidden />
        <NativeTabs.Trigger name="documents">
          <NativeTabs.Trigger.Label>Documents</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="doc.text.fill" md="description" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="encaissements">
          <NativeTabs.Trigger.Label>Encaissements</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="chart.bar.fill" md="bar_chart" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="clients">
          <NativeTabs.Trigger.Label>Clients</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="person.2.fill" md="group" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="reglages">
          <NativeTabs.Trigger.Label>Réglages</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="gearshape.fill" md="settings" />
        </NativeTabs.Trigger>
      </NativeTabs>
    </ThemeProvider>
  );
}
