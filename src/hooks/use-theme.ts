/**
 * Learn more about light and dark modes:
 * https://docs.expo.dev/guides/color-schemes/
 */

import { useMemo } from 'react';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { brandColorOf } from '@/lib/branding';
import { useAppState } from '@/lib/store';

/** Couleurs de l'app, avec la couleur choisie par l'artisan comme couleur d'accent. */
export function useTheme() {
  const scheme = useColorScheme();
  const theme = scheme === 'dark' ? 'dark' : 'light';
  const brand = useAppState((s) => s.settings.brandColor);

  return useMemo(() => ({ ...Colors[theme], tint: brandColorOf(brand)[theme] }), [theme, brand]);
}
