import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chip, Empty, Screen, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { canCreateDoc, createDoc, FREE_MONTHLY_LIMIT, useAppState } from '@/lib/store';
import type { DocType } from '@/lib/types';

export default function NewDocumentScreen() {
  const clients = useAppState((s) => s.clients);
  const [type, setType] = useState<DocType>('devis');
  const allowed = canCreateDoc();

  if (!allowed) {
    return (
      <Screen>
        <Empty
          title="Limite gratuite atteinte"
          subtitle={`Vous avez créé ${FREE_MONTHLY_LIMIT} documents ce mois-ci. Passez à Devis Pro pour des devis et factures illimités.`}
        />
        <Button title="Découvrir Devis Pro" onPress={() => {
            router.dismiss();
            router.navigate('/reglages/pro');
          }}
        />
      </Screen>
    );
  }

  const create = (clientId: string) => {
    const doc = createDoc(type, clientId);
    router.dismiss();
    router.push(`/documents/${doc.id}`);
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <Chip label="Devis" selected={type === 'devis'} onPress={() => setType('devis')} />
        <Chip label="Facture" selected={type === 'facture'} onPress={() => setType('facture')} />
      </View>

      <Txt variant="subtitle">Pour quel client ?</Txt>

      <Button
        title="+ Nouveau client"
        variant="secondary"
        onPress={() => {
          router.dismiss();
          router.push('/clients/new');
        }}
      />

      {clients.length === 0 ? (
        <Txt variant="muted">Ajoutez d’abord un client pour créer un document.</Txt>
      ) : (
        clients.map((c) => (
          <Card key={c.id} onPress={() => create(c.id)}>
            <Txt variant="strong">{c.name}</Txt>
            {!!c.address && (
              <Txt variant="muted" numberOfLines={1}>
                {c.address}
              </Txt>
            )}
          </Card>
        ))
      )}
    </Screen>
  );
}
