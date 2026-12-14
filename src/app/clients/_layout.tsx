import { Stack } from 'expo-router';

export default function ClientsLayout() {
  return (
    <Stack screenOptions={{ headerLargeTitle: true, headerBackTitle: 'Retour' }}>
      <Stack.Screen name="index" options={{ title: 'Clients' }} />
      <Stack.Screen name="[id]" options={{ title: 'Client', headerLargeTitle: false }} />
    </Stack>
  );
}
