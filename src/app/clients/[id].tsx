import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform } from 'react-native';

import { Button, Field, Screen } from '@/components/ui';
import { countryOf } from '@/lib/country';
import { canCreateDoc, createDoc, deleteClient, saveClient, useAppState } from '@/lib/store';

export default function ClientScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const existing = useAppState((s) => s.clients.find((c) => c.id === id));
  const hasDocs = useAppState((s) => s.docs.some((d) => d.clientId === id));

  const [form, setForm] = useState({
    name: existing?.name ?? '',
    email: existing?.email ?? '',
    phone: existing?.phone ?? '',
    address: existing?.address ?? '',
    companyId: existing?.companyId ?? '',
    vatNumber: existing?.vatNumber ?? '',
  });
  const countryCode = useAppState((s) => s.settings.country);
  const fr = countryCode === 'FR';
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = () => {
    if (!form.name.trim()) {
      Alert.alert('Nom requis', 'Indiquez au moins le nom du client.');
      return null;
    }
    return saveClient({ ...form, name: form.name.trim(), id: isNew ? undefined : id });
  };

  const remove = () => {
    const run = () => {
      deleteClient(id);
      router.back();
    };
    const msg = hasDocs
      ? 'Ses documents seront conservés mais n’afficheront plus son nom.'
      : 'Cette action est définitive.';
    if (Platform.OS === 'web') {
      if (window.confirm(`Supprimer ce client ?\n${msg}`)) run();
    } else {
      Alert.alert('Supprimer ce client ?', msg, [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Supprimer', style: 'destructive', onPress: run },
      ]);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: isNew ? 'Nouveau client' : form.name || 'Client' }} />
      <Field label="Nom / Raison sociale *" placeholder="Mme Dupont" value={form.name} onChangeText={set('name')} />
      <Field label="Téléphone" keyboardType="phone-pad" value={form.phone} onChangeText={set('phone')} />
      <Field
        label="E-mail"
        keyboardType="email-address"
        autoCapitalize="none"
        value={form.email}
        onChangeText={set('email')}
      />
      <Field
        label="Adresse du chantier / de facturation"
        multiline
        value={form.address}
        onChangeText={set('address')}
      />
      <Field
        label={`${fr ? 'SIREN' : countryOf(countryCode).idLabel} (client professionnel)`}
        placeholder={fr ? '552 100 554' : 'Laisser vide pour un particulier'}
        keyboardType={fr ? 'number-pad' : 'default'}
        autoCapitalize="characters"
        value={form.companyId}
        onChangeText={set('companyId')}
      />
      {fr && form.companyId.trim() !== '' && (
        <Field
          label="N° TVA intracommunautaire du client (optionnel)"
          placeholder="FR40552100554"
          autoCapitalize="characters"
          value={form.vatNumber}
          onChangeText={set('vatNumber')}
        />
      )}

      <Button
        title="Enregistrer"
        onPress={() => {
          if (save()) router.back();
        }}
      />
      <Button
        title="Enregistrer et créer un devis"
        variant="secondary"
        disabled={!canCreateDoc()}
        onPress={() => {
          const c = save();
          if (!c) return;
          const doc = createDoc('devis', c.id);
          router.back();
          router.navigate(`/documents/${doc.id}`);
        }}
      />
      {!isNew && <Button title="Supprimer le client" variant="danger" onPress={remove} />}
    </Screen>
  );
}
