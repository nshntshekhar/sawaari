import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { formatInr, RIDE_REQUEST_ACCEPT_SECONDS } from '@sawaari/shared';

import {
  Button,
  ErrorState,
  LoadingState,
  MapCanvas,
  Pill,
  RouteStops,
  Sheet,
} from '../../components';
import { useAcceptTrip, useDriverMe, useTrip } from '../../hooks';
import { colors, fontSize, radius, spacing, weight } from '../../theme';
import { type } from '../../theme/typography';
import type { DriverStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<DriverStackParamList, 'RideRequest'>;

/**
 * Screen 7 — fifteen seconds to decide.
 *
 * The headline is what the driver takes home, not the gross fare, because
 * take-home is what the decision is actually about. The countdown is real: run
 * it out and the request goes away.
 */
export function RideRequestScreen({ navigation, route }: Props): React.JSX.Element {
  const { tripId } = route.params;
  const trip = useTrip(tripId);
  const driver = useDriverMe();
  const acceptTrip = useAcceptTrip();

  const [secondsLeft, setSecondsLeft] = useState(RIDE_REQUEST_ACCEPT_SECONDS);

  useEffect(() => {
    if (acceptTrip.isPending || acceptTrip.isSuccess) return;
    if (secondsLeft <= 0) {
      navigation.goBack();
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((current) => current - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft, navigation, acceptTrip.isPending, acceptTrip.isSuccess]);

  if (trip.isPending || driver.isPending) return <LoadingState label="Loading the request…" />;
  if (trip.isError) return <ErrorState error={trip.error} onRetry={() => void trip.refetch()} />;
  if (driver.isError) return <ErrorState error={driver.error} />;

  const details = trip.data;
  const vehicleId = driver.data.activeVehicleId;

  // The API returns take-home only once a trip is priced, so before that the
  // driver sees the estimate minus the commission they already know about.
  const estimatedFare = details.totalFare;
  const estimatedEarning = Math.round(estimatedFare * 0.85 * 100) / 100;

  const onAccept = (): void => {
    if (!vehicleId) return;
    acceptTrip.mutate(
      { tripId, vehicleId },
      { onSuccess: () => navigation.replace('ActiveTrip', { tripId }) },
    );
  };

  return (
    <View style={styles.screen}>
      <MapCanvas
        dim
        seed="request"
        markers={[
          { x: 0.4, y: 0.2, kind: 'pickup', label: '1.2 km away' },
          { x: 0.58, y: 0.34, kind: 'vehicle' },
        ]}
      />

      <Sheet>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={type.title}>New ride request</Text>
            <Text style={styles.sub}>
              {details.vehicleType.name} ·{' '}
              {details.paymentMethod === 'cash' ? 'Cash' : details.paymentMethod.toUpperCase()} ·{' '}
              {details.rider.fullName.split(' ')[0]}
            </Text>
          </View>
          <View style={styles.countdown}>
            <Text style={styles.countdownNumber}>{secondsLeft}</Text>
          </View>
        </View>

        <View style={styles.earn}>
          <View style={styles.earnHead}>
            <Text style={type.label}>You earn</Text>
            <Pill label={`${details.surgeMultiplier.toFixed(1)}× fare`} tone="warn" />
          </View>
          <Text style={styles.earnValue}>{formatInr(estimatedEarning, { alwaysPaise: true })}</Text>
          <Text style={type.caption}>
            {formatInr(estimatedFare)} fare · {formatInr(estimatedFare - estimatedEarning, { alwaysPaise: true })}{' '}
            commission (15%)
          </Text>
        </View>

        <View style={styles.route}>
          <RouteStops
            stops={[
              {
                kind: 'pickup',
                label: 'Pickup',
                value: details.pickupAddress,
                detail: '1.2 km · about 4 min from you',
              },
              {
                kind: 'drop',
                label: 'Drop',
                value: details.dropAddress,
                detail: `${details.estimatedDistanceKm} km · about ${details.estimatedDurationMinutes} min`,
              },
            ]}
          />
        </View>

        {!vehicleId ? (
          <Text style={styles.warning}>
            No active vehicle on your account. Add one before accepting rides.
          </Text>
        ) : null}
        {acceptTrip.isError ? <ErrorState error={acceptTrip.error} /> : null}

        <View style={styles.actions}>
          <Button
            label="Decline"
            variant="ghost"
            style={styles.action}
            onPress={() => navigation.goBack()}
          />
          <Button
            label="Accept"
            style={styles.action}
            disabled={!vehicleId}
            loading={acceptTrip.isPending}
            onPress={onAccept}
            testID="accept-ride"
          />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
  headerText: { flex: 1 },
  sub: { ...type.caption, marginTop: 2 },
  countdown: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 6,
    borderColor: colors.brand600,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownNumber: { fontSize: fontSize.lg, fontWeight: weight.extrabold, color: colors.ink900 },
  earn: { backgroundColor: colors.canvas, borderRadius: radius.md, padding: spacing.xl },
  earnHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  earnValue: { ...type.money, marginVertical: spacing.md },
  route: { marginTop: spacing.xl },
  warning: { ...type.caption, color: colors.danger, marginTop: spacing.lg },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xxl },
  action: { flex: 1 },
});
