import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/**
 * Couleurs proposées à l'artisan. Chaque teinte a une variante pour le mode clair et une pour le mode sombre,
 * toutes deux lisibles (contraste ≥ 4,5:1 sur le fond correspondant).
 */
export const BRAND_COLORS = {
  bleu: { label: 'Bleu', light: '#1F4FD1', dark: '#6B8CFF' },
  vert: { label: 'Vert', light: '#1B7F4B', dark: '#4CC38A' },
  bordeaux: { label: 'Bordeaux', light: '#9B1C3C', dark: '#F27A9A' },
  orange: { label: 'Orange', light: '#B54708', dark: '#FDA45C' },
  violet: { label: 'Violet', light: '#6E3AD6', dark: '#A98BFF' },
  turquoise: { label: 'Turquoise', light: '#0F7B8A', dark: '#3CC6D6' },
  ardoise: { label: 'Ardoise', light: '#374151', dark: '#A8B3C4' },
} as const;

export type BrandColor = keyof typeof BRAND_COLORS;

export const DEFAULT_BRAND_COLOR: BrandColor = 'bleu';

export function brandColorOf(key: string | undefined) {
  return BRAND_COLORS[(key && key in BRAND_COLORS ? key : DEFAULT_BRAND_COLOR) as BrandColor];
}

/** Taille maximale du logo stocké (il est synchronisé avec les réglages et inclus dans chaque PDF). */
const LOGO_MAX_WIDTH = 400;
const LOGO_MAX_BYTES = 150_000;
const LOGO_RE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Seuls des logos PNG/JPEG encodés en base64 sont acceptés : rien d'autre ne peut être injecté dans le PDF. */
export function safeLogo(logo: string | undefined): string | null {
  return logo && logo.length <= LOGO_MAX_BYTES * 1.4 && LOGO_RE.test(logo) ? logo : null;
}

/**
 * Choisit une image dans la photothèque, la réduit à 400 px de large et la renvoie en data URI PNG
 * (le PNG garde la transparence des logos). Renvoie null si l'utilisateur annule.
 */
export async function pickLogo(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const ctx = ImageManipulator.manipulate(asset.uri);
  if (asset.width > LOGO_MAX_WIDTH) ctx.resize({ width: LOGO_MAX_WIDTH });
  const image = await ctx.renderAsync();
  let saved = await image.saveAsync({ format: SaveFormat.PNG, base64: true });
  let uri = `data:image/png;base64,${saved.base64 ?? ''}`;
  // Photo plutôt que logo : le PNG est trop lourd, on passe en JPEG compressé.
  if (uri.length > LOGO_MAX_BYTES * 1.33) {
    saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
    uri = `data:image/jpeg;base64,${saved.base64 ?? ''}`;
  }
  if (!safeLogo(uri)) throw new Error('Image trop lourde : choisissez un logo plus simple ou plus petit.');
  return uri;
}
