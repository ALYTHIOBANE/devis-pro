import type { ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DocStatus, DocType } from '@/lib/types';
import { statusLabel } from '@/lib/types';

export function Screen({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: t.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.screen}>
      {children}
    </ScrollView>
  );
}

export function Txt({
  children,
  variant = 'body',
  style,
  numberOfLines,
}: {
  children: ReactNode;
  variant?: 'title' | 'subtitle' | 'body' | 'muted' | 'small' | 'strong';
  style?: object;
  numberOfLines?: number;
}) {
  const t = useTheme();
  const color = variant === 'muted' || variant === 'small' ? t.textSecondary : t.text;
  return (
    <Text numberOfLines={numberOfLines} style={[styles[variant], { color }, style]}>
      {children}
    </Text>
  );
}

export function Card({ children, onPress, style }: { children: ReactNode; onPress?: () => void; style?: ViewStyle }) {
  const t = useTheme();
  const base = [styles.card, { backgroundColor: t.backgroundElement }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [...base, pressed && { opacity: 0.7 }]}>
      {children}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: Spacing.one }}>
      <Txt variant="small">{label}</Txt>
      <TextInput
        placeholderTextColor={t.textSecondary}
        {...props}
        style={[
          styles.input,
          { color: t.text, backgroundColor: t.backgroundElement, borderColor: t.border },
          props.multiline && { minHeight: 80, textAlignVertical: 'top' },
          props.style,
        ]}
      />
    </View>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
}) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.tint : variant === 'danger' ? 'transparent' : t.backgroundElement;
  const fg = variant === 'primary' ? '#fff' : variant === 'danger' ? t.danger : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        variant === 'danger' && { borderWidth: 1, borderColor: t.danger },
      ]}>
      <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, { backgroundColor: selected ? t.tint : t.backgroundElement }]}>
      <Text style={{ color: selected ? '#fff' : t.text, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

const STATUS_COLORS: Record<DocStatus, string> = {
  brouillon: '#8A8F98',
  envoye: '#1F7AE0',
  accepte: '#1E8E4E',
  refuse: '#D12F2F',
  paye: '#1E8E4E',
};

export function StatusBadge({ status, type }: { status: DocStatus; type: DocType }) {
  const c = STATUS_COLORS[status];
  return (
    <View style={[styles.badge, { backgroundColor: c + '22' }]}>
      <Text style={{ color: c, fontSize: 12, fontWeight: '700' }}>{statusLabel(type, status)}</Text>
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function Empty({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: Spacing.six, gap: Spacing.two }}>
      <Txt variant="subtitle">{title}</Txt>
      <Txt variant="muted" style={{ textAlign: 'center' }}>
        {subtitle}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    padding: Spacing.three,
    gap: Spacing.three,
    paddingBottom: Spacing.six * 2,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  title: { fontSize: 28, fontWeight: '800' },
  subtitle: { fontSize: 18, fontWeight: '700' },
  body: { fontSize: 16 },
  strong: { fontSize: 16, fontWeight: '700' },
  muted: { fontSize: 15 },
  small: { fontSize: 13, fontWeight: '600' },
  card: { borderRadius: 14, padding: Spacing.three, gap: Spacing.two },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  button: { borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
});
