import { Stack } from 'expo-router';

export default function EncaissementsLayout() {
  return (
    <Stack screenOptions={{ headerLargeTitle: true }}>
      <Stack.Screen name="index" options={{ title: 'Encaissements' }} />
      <Stack.Screen name="export" options={{ title: 'Export comptable', headerLargeTitle: false }} />
    </Stack>
  );
}
