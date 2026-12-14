import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { Button, Card, Empty, Field, Screen, Txt } from '@/components/ui';
import { useAppState } from '@/lib/store';

export default function ClientsScreen() {
  const clients = useAppState((s) => s.clients);
  const docs = useAppState((s) => s.docs);
  const [query, setQuery] = useState('');

  const docCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of docs) m.set(d.clientId, (m.get(d.clientId) ?? 0) + 1);
    return m;
  }, [docs]);

  const q = query.trim().toLowerCase();
  const visible = q
    ? clients.filter((c) => [c.name, c.email, c.phone, c.address].some((v) => v.toLowerCase().includes(q)))
    : clients;

  return (
    <Screen>
      <Button title="+ Nouveau client" onPress={() => router.push('/clients/new')} />
      {clients.length > 3 && (
        <Field label="Rechercher" placeholder="Nom, téléphone, ville…" value={query} onChangeText={setQuery} />
      )}
      {visible.length === 0 ? (
        <Empty title="Aucun client" subtitle="Ajoutez vos clients pour leur envoyer devis et factures." />
      ) : (
        visible.map((c) => (
          <Card key={c.id} onPress={() => router.push(`/clients/${c.id}`)}>
            <Txt variant="strong">{c.name}</Txt>
            <Txt variant="muted" numberOfLines={1}>
              {[c.phone, c.email].filter(Boolean).join(' · ') || 'Pas de coordonnées'}
            </Txt>
            <Txt variant="small">{docCount.get(c.id) ?? 0} document(s)</Txt>
          </Card>
        ))
      )}
    </Screen>
  );
}
