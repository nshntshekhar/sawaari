import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { type FareQuote, formatInr } from '@sawaari/shared';
import { colors, fontSize, radius, spacing, weight } from '../theme';
import { type } from '../theme/typography';

/** Emoji stand in for the illustration set the design system will ship. */
const GLYPHS: Record<string, string> = {
  bike: '🛵',
  auto: '🛺',
  car: '🚗',
  sedan: '🚙',
  suv: '🚐',
};

export function RideTypeRow({
  quote,
  selected,
  onPress,
}: {
  quote: FareQuote;
  selected: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${quote.vehicleTypeName}, ${formatInr(quote.fare.totalFare)}, ${quote.etaMinutes} minutes away`}
      onPress={onPress}
      style={[styles.row, selected && styles.rowSelected]}
    >
      <View style={[styles.icon, selected && styles.iconSelected]}>
        <Text style={styles.glyph}>{GLYPHS[quote.iconKey] ?? '🚗'}</Text>
      </View>

      <View style={styles.main}>
        <View style={styles.nameRow}>
          <Text style={type.bodyStrong}>{quote.vehicleTypeName}</Text>
          <Text style={styles.seats}>· {quote.seatCapacity}</Text>
          {quote.surgeMultiplier > 1 ? (
            <View style={styles.surge}>
              <Text style={styles.surgeText}>{quote.surgeMultiplier.toFixed(1)}× SURGE</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.meta} numberOfLines={1}>
          {quote.tagline ? `${quote.tagline} · ` : ''}
          {quote.etaMinutes} min away
        </Text>
      </View>

      <View style={styles.fare}>
        <Text style={styles.price}>{formatInr(quote.fare.totalFare)}</Text>
        {quote.fare.discountAmount > 0 ? (
          <Text style={styles.saved}>−{formatInr(quote.fare.discountAmount)}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  rowSelected: { borderColor: colors.brand600, backgroundColor: colors.brand50 },
  icon: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.ink100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSelected: { backgroundColor: colors.brand100 },
  glyph: { fontSize: 22 },
  main: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  seats: { ...type.caption, fontSize: fontSize.xs, color: colors.ink400, fontWeight: weight.semibold },
  meta: { ...type.caption, fontSize: fontSize.xs, marginTop: 2 },
  surge: {
    backgroundColor: colors.accent100,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: spacing.sm,
  },
  surgeText: { fontSize: 10, fontWeight: weight.extrabold, color: colors.accent700, letterSpacing: 0.4 },
  fare: { alignItems: 'flex-end' },
  price: { fontSize: fontSize.md, fontWeight: weight.bold, color: colors.ink900, letterSpacing: -0.4 },
  saved: { fontSize: fontSize.xs, color: colors.success, fontWeight: weight.semibold },
});
