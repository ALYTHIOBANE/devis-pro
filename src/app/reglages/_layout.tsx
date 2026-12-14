import { Stack } from 'expo-router';

export default function ReglagesLayout() {
  return (
    <Stack screenOptions={{ headerLargeTitle: true }}>
      <Stack.Screen name="index" options={{ title: 'Réglages' }} />
      <Stack.Screen name="compte" options={{ title: 'Compte', headerLargeTitle: false }} />
      <Stack.Screen name="paydunya" options={{ title: 'Paiement en ligne', headerLargeTitle: false }} />
      <Stack.Screen name="facture-electronique" options={{ title: 'Facture électronique', headerLargeTitle: false }} />
      <Stack.Screen name="admin" options={{ title: 'Console éditeur' }} />
      <Stack.Screen name="pro"options={{ title: 'Devis Pro', presentation: 'modal', headerLargeTitle: false }} />
      {/* En modal aussi : ces pages s'ouvrent depuis l'écran Pro, lui-même en modal. */}
      <Stack.Screen name="cgu" options={{ title: 'Conditions d’utilisation', presentation: 'modal', headerLargeTitle: false }} />
      <Stack.Screen
        name="confidentialite"
        options={{ title: 'Confidentialité', presentation: 'modal', headerLargeTitle: false }}
      />
    </Stack>
  );
}
