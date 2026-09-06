import React, { useEffect } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { calculateFareFromRule } from '@sawaari/shared';

import {
  Button,
  DriverCard,
  ErrorState,
  LoadingState,
  MapCanvas,
  Pill,
  ProgressSegments,
  Sheet,
} from '../../components';
import { FareBreakdownCard } from '../../components/FareBreakdownCard';
import { useTrip } from '../../hooks';
import { colors, fontSize, spacing, weight } from '../../theme';
import { type } from '../../theme/typography';
import type { RiderStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RiderStackParamList, 'OnTrip'>;

/**
 * Screen 4 — the ride itself.
 *
 * The fare card builds up as the ride runs, using the same formula the database
 * will apply on completion, so the number the rider watches is the number they
 * pay. It says "so far" because it is: the final fare is written server-side.
 */
export function OnTripScreen({ navigation, route }: Props): React.JSX.Element {
  const { tripId } = route.params;
  const trip = useTrip(tripId);

  useEffect(() => {
    const timer = setInterval(() => void trip.refetch(), 3000);
    return () => clearInterval(timer);
  }, [trip]);

  useEffect(() => {
    const status = trip.data?.status;
    if (status === 'completed') navigation.replace('Rating', { tripId });
    else if (status === 'cancelled') navigation.replace('Home');
  }, [trip.data?.status, navigation, tripId]);

  if (trip.isPending) return <LoadingState label="Loading your trip…" />;
  if (trip.isError) return <ErrorState error={trip.error} onRetry={() => void trip.refetch()} />;

  const details = trip.data;
  const driver = details.driver;

  // Minutes so far, from when the ride actually started.
  const minutesSoFar = details.startedAt
    ? Math.max(1, Math.round((Date.now() - Date.parse(details.startedAt)) / 60000))
    : 0;

  const projected = calculateFareFromRule(
    {
      // Only the rate fields matter here; the rest are along for the ride.
      id: '',
      city: details.city,
      vehicleTypeId: details.vehicleTypeId,
      baseFare: details.baseFare || 40,
      baseDistanceKm: 1,
      perKmRate: 16,
      perMinuteRate: 1.5,
      minimumFare: 0,
      waitingChargePerMinute: 1,
      freeWaitingMinutes: 3,
      nightSurchargePercent: 0,
      nightStartTime: '23:00',
      nightEndTime: '05:00',
      platformFee: 0,
      cancellationFee: 0,
      cancellationGraceSeconds: 120,
      currency: 'INR',
      effectiveFrom: details.requestedAt,
      effectiveTo: null,
      isActive: true,
    },
    {
      distanceKm: details.estimatedDistanceKm,
      durationMinutes: Math.max(minutesSoFar, details.estimatedDurationMinutes),
      surgeMultiplier: details.surgeMultiplier,
    },
    null,
    new Date().toISOString(),
  );

  return (
    <View style={styles.screen}>
      <MapCanvas
        dim
        seed="ontrip"
        markers={[
          { x: 0.45, y: 0.34, kind: 'drop', label: details.dropAddress.split(',')[0] },
          { x: 0.6, y: 0.18, kind: 'vehicle' },
        ]}
      />

      <SafeAreaView style={styles.overlay} edges={['top']} pointerEvents="box-none">
        <View style={styles.topRow}>
          <View />
          <Pressable accessibilityRole="button" accessibilityLabel="Emergency SOS" style={styles.sos}>
            <Text style={styles.sosText}>SOS</Text>
          </Pressable>
        </View>
      </SafeAreaView>

      <Sheet>
        <ProgressSegments step={3} />

        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={type.title}>On the way to {details.dropAddress.split(',')[0]}</Text>
            <Text style={styles.sub}>
              {details.estimatedDurationMinutes} min trip · {details.estimatedDistanceKm} km
            </Text>
          </View>
          <Pill label="On trip" tone="live" dot />
        </View>

        {driver ? (
          <DriverCard
            driver={driver}
            meta={details.vehicleType.name}
            onCall={() => void Linking.openURL(`tel:${driver.phone}`)}
          />
        ) : null}

        <View style={styles.fare}>
          <FareBreakdownCard
            fare={projected}
            distanceKm={details.estimatedDistanceKm}
            durationMinutes={Math.max(minutesSoFar, details.estimatedDurationMinutes)}
            totalLabel="Fare so far"
            footnote="The final fare is confirmed by Sawaari when the trip ends."
          />
        </View>

        <View style={styles.actions}>
          <Button label="Share trip" icon="↗" variant="ghost" size="sm" style={styles.action} />
          <Button
            label="Trip details"
            variant="ghost"
            size="sm"
            style={styles.action}
            onPress={() => void trip.refetch()}
          />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  overlay: { ...StyleSheet.absoluteFillObject },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', padding: spacing.xxl },
  sos: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosText: { color: colors.surface, fontSize: fontSize.xs, fontWeight: weight.extrabold },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
  headerText: { flex: 1 },
  sub: { ...type.caption, marginTop: 2 },
  fare: { marginTop: spacing.xl },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl },
  action: { flex: 1 },
});
