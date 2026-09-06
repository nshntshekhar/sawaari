import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { type FareBreakdown, type FareRule, formatInr } from '@sawaari/shared';
import { colors, fontSize, radius, spacing, weight } from '../theme';
import { type } from '../theme/typography';

interface Row {
  label: string;
  amount: number;
  hideWhenZero?: boolean;
}

/**
 * The fare, component by component.
 *
 * The rows name the rate they came from — "2.0 km × ₹16" — because a rider who
 * can see how ₹90 was reached does not need to ask support how ₹90 was reached.
 */
export function FareBreakdownCard({
  fare,
  rule,
  distanceKm,
  durationMinutes,
  totalLabel = 'Total',
  footnote,
}: {
  fare: FareBreakdown;
  rule?: FareRule | null;
  distanceKm?: number;
  durationMinutes?: number;
  totalLabel?: string;
  footnote?: string;
}): React.JSX.Element {
  const billableKm =
    rule && distanceKm !== undefined ? Math.max(distanceKm - rule.baseDistanceKm, 0) : null;

  const rows: Row[] = [
    {
      label: rule ? `Base fare (first ${rule.baseDistanceKm} km)` : 'Base fare',
      amount: fare.baseFare,
    },
    {
      label:
        rule && billableKm !== null
          ? `Distance · ${billableKm.toFixed(1)} km × ${formatInr(rule.perKmRate)}`
          : 'Distance',
      amount: fare.distanceFare,
    },
    {
      label:
        rule && durationMinutes !== undefined
          ? `Time · ${durationMinutes} min × ${formatInr(rule.perMinuteRate, { alwaysPaise: true })}`
          : 'Time',
      amount: fare.timeFare,
    },
    { label: 'Waiting charge', amount: fare.waitingCharge, hideWhenZero: true },
    { label: 'Night surcharge', amount: fare.nightSurcharge, hideWhenZero: true },
    { label: 'Surge', amount: fare.surgeAmount, hideWhenZero: true },
    { label: 'Platform fee', amount: fare.platformFee, hideWhenZero: true },
  ];

  return (
    <View style={styles.wrap}>
      {rows
        .filter((row) => !(row.hideWhenZero && row.amount === 0))
        .map((row) => (
          <View key={row.label} style={styles.row}>
            <Text style={styles.label} numberOfLines={1}>
              {row.label}
            </Text>
            <Text style={styles.value}>{formatInr(row.amount, { alwaysPaise: true })}</Text>
          </View>
        ))}

      {fare.discountAmount > 0 ? (
        <View style={styles.row}>
          <Text style={styles.label}>Promo discount</Text>
          <Text style={[styles.value, styles.discount]}>
            −{formatInr(fare.discountAmount, { alwaysPaise: true })}
          </Text>
        </View>
      ) : null}

      <View style={styles.total}>
        <Text style={type.heading}>{totalLabel}</Text>
        <Text style={styles.totalValue}>{formatInr(fare.totalFare)}</Text>
      </View>

      {footnote ? <Text style={styles.footnote}>{footnote}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.canvas, borderRadius: radius.md, padding: spacing.xl },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, gap: spacing.lg },
  label: { ...type.caption, flex: 1 },
  value: { fontSize: fontSize.sm, fontWeight: weight.semibold, color: colors.ink800 },
  discount: { color: colors.success },
  total: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.ink200,
    marginTop: spacing.md,
    paddingTop: spacing.lg,
  },
  totalValue: {
    fontSize: fontSize.lg,
    fontWeight: weight.extrabold,
    color: colors.ink900,
    letterSpacing: -0.5,
  },
  footnote: { ...type.caption, textAlign: 'center', marginTop: spacing.md, fontSize: fontSize.xs },
});
