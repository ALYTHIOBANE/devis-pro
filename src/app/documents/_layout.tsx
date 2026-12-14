import { Stack } from 'expo-router';

export default function DocumentsLayout() {
  return (
    <Stack screenOptions={{ headerLargeTitle: true, headerBackTitle: 'Retour' }}>
      <Stack.Screen name="index" options={{ title: 'Documents' }} />
      <Stack.Screen name="new" options={{ title: 'Nouveau document', presentation: 'modal', headerLargeTitle: false }} />
      <Stack.Screen name="[id]" options={{ title: '', headerLargeTitle: false }} />
      <Stack.Screen name="fournisseurs/index" options={{ title: 'Factures fournisseurs' }} />
      <Stack.Screen name="fournisseurs/[id]" options={{ title: '', headerLargeTitle: false }} />
      {/* Plein écran sans geste de fermeture : le geste de signature ne doit pas fermer la page. */}
      <Stack.Screen
        name="signer/[id]"
        options={{
          title: 'Signature du client',
          presentation: 'fullScreenModal',
          gestureEnabled: false,
          headerLargeTitle: false,
        }}
      />
    </Stack>
  );
}
