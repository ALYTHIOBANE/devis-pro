import { Image } from 'expo-image';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Button, Card, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { BRAND_COLORS, brandColorOf, pickLogo, safeLogo, type BrandColor } from '@/lib/branding';
import { updateSettings, useAppState } from '@/lib/store';

/** Logo et couleur de l'entreprise : appliqués à l'app et aux devis / factures PDF. */
export function BrandingSection() {
  const t = useTheme();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const s = useAppState((st) => st.settings);
  const [busy, setBusy] = useState(false);
  const logo = safeLogo(s.logo);
  const current = brandColorOf(s.brandColor);

  const choose = async () => {
    setBusy(true);
    try {
      const uri = await pickLogo();
      if (uri) updateSettings({ logo: uri });
    } catch (e) {
      Alert.alert('Logo non ajouté', e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Txt variant="subtitle">Personnalisation</Txt>
      <Txt variant="muted">Votre logo et votre couleur apparaissent sur vos devis et factures, et dans l’app.</Txt>
      <Card>
        <Txt variant="strong">Logo</Txt>
        {logo ? (
          <View style={{ backgroundColor: '#fff', borderRadius: 8, padding: Spacing.two, alignSelf: 'flex-start' }}>
            <Image source={{ uri: logo }} style={{ width: 160, height: 64 }} contentFit="contain" accessibilityLabel="Logo de l’entreprise" />
          </View>
        ) : (
          <Txt variant="small">Aucun logo : le nom de l’entreprise reste seul en en-tête.</Txt>
        )}
        <Button title={logo ? 'Changer le logo' : 'Ajouter un logo'} variant="secondary" onPress={choose} disabled={busy} />
        {!!logo && <Button title="Retirer le logo" variant="danger" onPress={() => updateSettings({ logo: undefined })} />}
      </Card>
      <Card>
        <Txt variant="strong">Couleur : {current.label}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
          {(Object.keys(BRAND_COLORS) as BrandColor[]).map((key) => {
            const c = BRAND_COLORS[key];
            const selected = current === c;
            return (
              <Pressable
                key={key}
                accessibilityRole="radio"
                accessibilityLabel={c.label}
                accessibilityState={{ selected }}
                onPress={() => updateSettings({ brandColor: key })}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  backgroundColor: c[scheme],
                  borderWidth: selected ? 3 : 0,
                  borderColor: t.text,
                }}
              />
            );
          })}
        </View>
      </Card>
    </>
  );
}
