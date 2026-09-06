import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type EarningsPeriod, formatInr } from '@sawaari/shared';

import {
  AppBar,
  BarChart,
  Card,
  ErrorState,
  LoadingState,
  Money,
  Pill,
} from '../../components';
import { useEarnings, useTripHistory } from '../../hooks';
import { colors, fontSize, radius, spacing, weight } from '../../theme';
import { type } from '../../theme/typography';

const PERIODS: Array<{ key: EarningsPeriod; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
];

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Screen 9 — the money, and where it came from.
 *
 * Tips are reported on their own line rather than folded into earnings,
 * because they are outside the fare and outside the commission base — a driver
 * comparing this screen against their cash should be able to reconcile it.
 */
export function EarningsScreen(): React.JSX.Element {
  const [period, setPeriod] = useState<EarningsPeriod>('today');
  const earnings = useEarnings(period);
  const history = useTripHistory(1, 10);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <AppBar title="Earnings" subtitle="Paid out daily" />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.tabs}>
          {PERIODS.map((option) => (
            <Pressable
              key={option.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: period === option.key }}
              onPress={() => setPeriod(option.key)}
              style={[styles.tab, period === option.key && styles.tabActive]}
            >
              <Text style={[styles.tabText, period === option.key && styles.tabTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {earnings.isPending ? (
          <LoadingState label="Adding it up…" />
        ) : earnings.isError ? (
          <ErrorState error={earnings.error} onRetry={() => void earnings.refetch()} />
        ) : (
          <>
            <Card title="Take-home" right={<Pill label="Paid out daily" tone="live" />}>
              <Money
                amount={formatInr(earnings.data.totalTakeHome, { alwaysPaise: true })}
                caption={`${earnings.data.tripsCount} trips · ${earnings.data.distanceKm} km`}
              />
              <BarChart
                bars={buildBars(earnings.data.daily)}
              />
            </Card>

            <Card title="Breakdown">
              <Row label="Gross fare collected" value={formatInr(earnings.data.grossFare, { alwaysPaise: true })} />
              <Row
                label="Platform commission (15%)"
                value={`−${formatInr(earnings.data.commission, { alwaysPaise: true })}`}
              />
              <Row label="Net trip earnings" value={formatInr(earnings.data.netTripEarning, { alwaysPaise: true })} />
              <Row label="Tips from riders" value={formatInr(earnings.data.tips, { alwaysPaise: true })} />
              <Row
                label="Total take-home"
                value={formatInr(earnings.data.totalTakeHome, { alwaysPaise: true })}
                emphasis
              />
              <View style={styles.divider} />
              <Row
                label="Cash collected from riders"
                value={formatInr(earnings.data.cashCollected, { alwaysPaise: true })}
              />
              <Row
                label={
                  earnings.data.settlementDue >= 0
                    ? 'To be settled to your account'
                    : 'You owe Sawaari'
                }
                value={formatInr(Math.abs(earnings.data.settlementDue), { alwaysPaise: true })}
              />
            </Card>
          </>
        )}

        <Card
          title="Recent trips"
          right={<Text style={type.caption}>{history.data?.total ?? 0}</Text>}
        >
          {history.isPending ? (
            <LoadingState label="Loading trips…" />
          ) : history.isError ? (
            <ErrorState error={history.error} onRetry={() => void history.refetch()} />
          ) : (
            history.data.items.map((trip) => (
              <View key={trip.id} style={styles.trip}>
                <Text style={styles.tripTime}>
                  {trip.completedAt
                    ? new Date(trip.completedAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                        timeZone: 'Asia/Kolkata',
                      })
                    : '—'}
                </Text>
                <View style={styles.tripRoute}>
                  <Text style={type.captionStrong} numberOfLines={1}>
                    {trip.pickupAddress.split(',')[0]} → {trip.dropAddress.split(',')[0]}
                  </Text>
                  <Text style={type.caption}>
                    {trip.distanceKm} km · {trip.paymentMethod === 'cash' ? 'Cash' : trip.paymentMethod.toUpperCase()}
                  </Text>
                </View>
                <Text style={styles.tripAmount}>
                  {formatInr(trip.driverEarning, { alwaysPaise: true })}
                </Text>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}): React.JSX.Element {
  return (
    <View style={[styles.row, emphasis && styles.rowEmphasis]}>
      <Text style={emphasis ? type.heading : type.caption}>{label}</Text>
      <Text style={[emphasis ? styles.rowValueStrong : styles.rowValue]}>{value}</Text>
    </View>
  );
}

/** Seven bars ending today, filling in the days with no trips. */
function buildBars(
  daily: Array<{ earningDate: string; netEarning: number }>,
): Array<{ label: string; value: number; highlight: boolean }> {
  const byDate = new Map(daily.map((day) => [day.earningDate, day.netEarning]));
  const today = new Date();

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    const key = date.toISOString().slice(0, 10);
    return {
      label: DAY_LABELS[date.getDay()] ?? '',
      value: byDate.get(key) ?? 0,
      highlight: index === 6,
    };
  });
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.xxl, paddingBottom: spacing.x6 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.ink100,
    borderRadius: radius.md,
    padding: 3,
    marginBottom: spacing.xl,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, borderRadius: radius.sm },
  tabActive: { backgroundColor: colors.surface },
  tabText: { fontSize: fontSize.sm, fontWeight: weight.bold, color: colors.ink500 },
  tabTextActive: { color: colors.ink900 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5, gap: spacing.lg },
  rowEmphasis: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.ink200,
    marginTop: spacing.md,
    paddingTop: spacing.lg,
  },
  rowValue: { fontSize: fontSize.sm, fontWeight: weight.semibold, color: colors.ink800 },
  rowValueStrong: { fontSize: fontSize.lg, fontWeight: weight.extrabold, color: colors.success },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.ink100, marginVertical: spacing.xl },
  trip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.ink100,
  },
  tripTime: { width: 44, fontSize: fontSize.xs, fontWeight: weight.bold, color: colors.ink400 },
  tripRoute: { flex: 1, minWidth: 0 },
  tripAmount: { fontSize: fontSize.base, fontWeight: weight.bold, color: colors.ink900 },
});
