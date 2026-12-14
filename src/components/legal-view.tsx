import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { Screen, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EDITOR, type LegalDoc } from '@/lib/legal-content';

/** Liens « CGU · Confidentialité », exigés par Apple sur l'écran d'abonnement. */
export function LegalLinks() {
  const t = useTheme();
  const link = { color: t.tint, fontSize: 13, fontWeight: '600' as const };
  return (
    <Text style={{ textAlign: 'center', color: t.textSecondary, fontSize: 13 }}>
      <Text style={link} onPress={() => router.push('/reglages/cgu')} accessibilityRole="link">
        Conditions d’utilisation
      </Text>
      {'  ·  '}
      <Text style={link} onPress={() => router.push('/reglages/confidentialite')} accessibilityRole="link">
        Confidentialité
      </Text>
    </Text>
  );
}

export function LegalView({ doc }: { doc: LegalDoc }) {
  return (
    <Screen>
      <Txt variant="small">Dernière mise à jour : {EDITOR.lastUpdate}</Txt>
      <Txt variant="muted">{doc.intro}</Txt>
      {doc.sections.map((s) => (
        <View key={s.title} style={{ gap: Spacing.two }}>
          <Txt variant="strong">{s.title}</Txt>
          {s.paragraphs.map((p, i) => (
            <Txt key={i} style={{ lineHeight: 22 }}>
              {p}
            </Txt>
          ))}
        </View>
      ))}
    </Screen>
  );
}
