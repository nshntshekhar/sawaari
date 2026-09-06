import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fontSize, radius, spacing, weight } from '../theme';
import { type } from '../theme/typography';

export function StatRow({
  stats,
}: {
  stats: Array<{ value: string; label: string }>;
}): React.JSX.Element {
  return (
    <View style={styles.grid}>
      {stats.map((stat) => (
        <View key={stat.label} style={styles.stat}>
          <Text style={styles.value} numberOfLines={1}>
            {stat.value}
          </Text>
          <Text style={styles.label} numberOfLines={1}>
            {stat.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function Money({
  amount,
  caption,
  size = 'lg',
}: {
  amount: string;
  caption?: string;
  size?: 'lg' | 'md';
}): React.JSX.Element {
  return (
    <View>
      <Text style={size === 'lg' ? type.display : type.money}>{amount}</Text>
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
    </View>
  );
}

/**
 * Last seven days, drawn with plain Views.
 *
 * A chart library is a dependency decision; seven bars are not worth one.
 */
export function BarChart({
  bars,
}: {
  bars: Array<{ label: string; value: number; highlight?: boolean }>;
}): React.JSX.Element {
  const max = Math.max(...bars.map((bar) => bar.value), 1);

  return (
    <View style={styles.bars}>
      {bars.map((bar, index) => (
        <View key={index} style={styles.barCol}>
          <View
            style={[
              styles.bar,
              { height: `${Math.max((bar.value / max) * 100, 4)}%` },
              bar.highlight && styles.barToday,
            ]}
          />
          <Text style={[styles.barLabel, bar.highlight && styles.barLabelToday]}>{bar.label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', gap: spacing.md },
  stat: {
    flex: 1,
    backgroundColor: colors.canvas,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: 'center',
  },
  value: { fontSize: fontSize.md, fontWeight: weight.bold, color: colors.ink900, letterSpacing: -0.4 },
  label: { ...type.caption, fontSize: fontSize.xs, marginTop: 2 },
  caption: { ...type.caption, marginTop: 2 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md, height: 140, marginTop: spacing.xl },
  barCol: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', gap: 6 },
  bar: { width: '100%', borderRadius: 6, backgroundColor: colors.brand100 },
  barToday: { backgroundColor: colors.brand600 },
  barLabel: { fontSize: fontSize.xs, color: colors.ink400, fontWeight: weight.semibold },
  barLabelToday: { color: colors.brand700 },
});
