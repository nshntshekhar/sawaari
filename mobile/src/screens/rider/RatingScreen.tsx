import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { formatInr, RIDER_TO_DRIVER_TAGS, TIP_OPTIONS } from '@sawaari/shared';

import {
  AppBar,
  Button,
  Card,
  ErrorState,
  FareBreakdownCard,
  LoadingState,
  Pill,
} from '../../components';
import { useSubmitRating, useTrip } from '../../hooks';
import { colors, fontSize, radius, spacing, weight } from '../../theme';
import { type } from '../../theme/typography';
import type { RiderStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RiderStackParamList, 'Rating'>;

/**
 * Screen 5 — pay and rate.
 *
 * The fare shown here is the one the database wrote on completion, not a
 * recomputation: this is the receipt, so it reads from the trip row.
 */
export function RatingScreen({ navigation, route }: Props): React.JSX.Element {
  const { tripId } = route.params;
  const trip = useTrip(tripId);
  const submitRating = useSubmitRating();

  const [score, setScore] = useState(5);
  const [tags, setTags] = useState<string[]>([]);
  const [tip, setTip] = useState(0);

  if (trip.isPending) return <LoadingState label="Loading your receipt…" />;
  if (trip.isError) return <ErrorState error={trip.error} onRetry={() => void trip.refetch()} />;

  const details = trip.data;

  const toggleTag = (tag: string): void =>
    setTags((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag],
    );

  const onSubmit = (): void => {
    submitRating.mutate(
      { tripId, score, tags, tipAmount: tip },
      { onSuccess: () => navigation.replace('Home') },
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <AppBar
        title="Trip complete"
        subtitle={`${details.tripCode} · ${details.distanceKm} km`}
        right={<Pill label={details.paymentStatus === 'success' ? 'Paid' : 'Payment due'} tone="muted" />}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <Card>
          <View style={styles.receipt}>
            <Text style={type.caption}>
              {details.paymentMethod === 'cash' ? 'Paid in cash' : `Paid by ${details.paymentMethod}`}
            </Text>
            <Text style={styles.total}>{formatInr(details.totalFare)}</Text>
            <Text style={type.caption} numberOfLines={2}>
              {details.pickupAddress} → {details.actualDropAddress ?? details.dropAddress}
            </Text>
          </View>
        </Card>

        <Card>
          <View style={styles.receipt}>
            <Text style={type.heading}>
              How was your ride with {details.driver?.fullName.split(' ')[0] ?? 'your driver'}?
            </Text>
            <Text style={[type.caption, styles.gap]}>
              {details.vehicleType.name}
              {details.driver?.vehicle ? ` · ${details.driver.vehicle.registrationNumber}` : ''}
            </Text>
          </View>

          <View style={styles.stars}>
            {[1, 2, 3, 4, 5].map((value) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityLabel={`${value} star${value > 1 ? 's' : ''}`}
                accessibilityState={{ selected: value <= score }}
                onPress={() => setScore(value)}
                hitSlop={6}
              >
                <Text style={[styles.star, value <= score && styles.starOn]}>★</Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.tags}>
            {RIDER_TO_DRIVER_TAGS.map((tag) => (
              <Pressable
                key={tag}
                accessibilityRole="button"
                accessibilityState={{ selected: tags.includes(tag) }}
                onPress={() => toggleTag(tag)}
                style={[styles.tag, tags.includes(tag) && styles.tagOn]}
              >
                <Text style={[styles.tagText, tags.includes(tag) && styles.tagTextOn]}>{tag}</Text>
              </Pressable>
            ))}
          </View>
        </Card>

        <Card title="Add a tip" right={<Text style={type.caption}>Goes fully to the driver</Text>}>
          <View style={styles.tips}>
            {TIP_OPTIONS.map((amount) => (
              <Pressable
                key={amount}
                accessibilityRole="button"
                accessibilityState={{ selected: tip === amount }}
                onPress={() => setTip(amount)}
                style={[styles.tip, tip === amount && styles.tipOn]}
              >
                <Text style={[styles.tipText, tip === amount && styles.tipTextOn]}>
                  {formatInr(amount)}
                </Text>
              </Pressable>
            ))}
          </View>
        </Card>

        <Card title="Fare breakdown">
          <FareBreakdownCard
            fare={{
              baseFare: details.baseFare,
              distanceFare: details.distanceFare,
              timeFare: details.timeFare,
              waitingCharge: details.waitingCharge,
              nightSurcharge: details.nightSurcharge,
              surgeAmount: details.surgeAmount,
              platformFee: details.platformFee,
              subtotal:
                details.baseFare +
                details.distanceFare +
                details.timeFare +
                details.waitingCharge +
                details.nightSurcharge +
                details.surgeAmount +
                details.platformFee,
              discountAmount: details.discountAmount,
              totalFare: details.totalFare,
            }}
            distanceKm={details.distanceKm}
            durationMinutes={details.durationMinutes}
            totalLabel="Total paid"
          />
        </Card>

        {submitRating.isError ? <ErrorState error={submitRating.error} /> : null}

        <Button
          label={tip > 0 ? `Submit rating and ${formatInr(tip)} tip` : 'Submit rating'}
          onPress={onSubmit}
          loading={submitRating.isPending}
        />
        <Button
          label="Skip"
          variant="ghost"
          size="sm"
          style={styles.skip}
          onPress={() => navigation.replace('Home')}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.xxl, paddingBottom: spacing.x6 },
  receipt: { alignItems: 'center' },
  total: { ...type.display, marginVertical: spacing.md },
  gap: { marginTop: spacing.md },
  stars: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xl, marginVertical: spacing.xxl },
  star: { fontSize: 38, color: colors.ink200 },
  starOn: { color: colors.accent500 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, justifyContent: 'center' },
  tag: {
    borderWidth: 1,
    borderColor: colors.ink200,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  tagOn: { borderColor: colors.brand600, backgroundColor: colors.brand50 },
  tagText: { fontSize: fontSize.sm, fontWeight: weight.semibold, color: colors.ink700 },
  tagTextOn: { color: colors.brand700 },
  tips: { flexDirection: 'row', gap: spacing.md },
  tip: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.ink200,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  tipOn: { borderColor: colors.accent500, backgroundColor: colors.accent50 },
  tipText: { fontSize: fontSize.base, fontWeight: weight.bold, color: colors.ink800 },
  tipTextOn: { color: colors.accent700 },
  skip: { marginTop: spacing.md },
});
