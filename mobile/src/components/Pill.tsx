import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fontSize, radius, spacing, weight } from '../theme';

type Tone = 'live' | 'warn' | 'info' | 'muted' | 'danger';

const TONES: Record<Tone, { bg: string; fg: string }> = {
  live: { bg: colors.successBg, fg: colors.success },
  warn: { bg: colors.warningBg, fg: colors.warning },
  info: { bg: colors.infoBg, fg: colors.info },
  muted: { bg: colors.ink100, fg: colors.ink600 },
  danger: { bg: colors.dangerBg, fg: colors.danger },
};

export function Pill({
  label,
  tone = 'muted',
  dot = false,
}: {
  label: string;
  tone?: Tone;
  dot?: boolean;
}): React.JSX.Element {
  const { bg, fg } = TONES[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      {dot ? <View style={[styles.dot, { backgroundColor: fg }]} /> : null}
      <Text style={[styles.label, { color: fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingVertical: 5,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  label: { fontSize: fontSize.xs, fontWeight: weight.bold },
});
