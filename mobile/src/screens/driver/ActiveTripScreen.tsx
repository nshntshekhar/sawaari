import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ApiError } from '../../services';
import { formatInr } from '@sawaari/shared';

import {
  Button,
  ErrorState,
  LoadingState,
  MapCanvas,
  OtpEntry,
  Pill,
  ProgressSegments,
  RiderCard,
  RouteStops,
  Sheet,
} from '../../components';
import { useCompleteTrip, useMarkArrived, useStartTrip, useTrip } from '../../hooks';
import { colors, spacing } from '../../theme';
import { type } from '../../theme/typography';
import type { DriverStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<DriverStackParamList, 'ActiveTrip'>;

/**
 * Screen 8 — the driver's side of the ride.
 *
 * The OTP keypad is the gate into the trip: the database refuses to move a trip
 * to in_progress without a verified OTP, so this screen does not offer "Start"
 * until the four digits match. A wrong code is answered here the same way the
 * API answers it — SAWAARI_OTP_MISMATCH, shown as text the driver can act on.
 */
export function ActiveTripScreen({ navigation, route }: Props): React.JSX.Element {
  const { tripId } = route.params;
  const trip = useTrip(tripId);
  const markArrived = useMarkArrived();
  const startTrip = useStartTrip();
  const completeTrip = useCompleteTrip();

  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);

  if (trip.isPending) return <LoadingState label="Loading the trip…" />;
  if (trip.isError) return <ErrorState error={trip.error} onRetry={() => void trip.refetch()} />;

  const details = trip.data;
  const step =
    details.status === 'accepted' ? 1 : details.status === 'arrived' ? 2 : details.status === 'in_progress' ? 3 : 4;

  const onStart = (): void => {
    setOtpError(null);
    startTrip.mutate(
      { tripId, otp },
      {
        onError: (error) => {
          setOtpError(
            error instanceof ApiError && error.code === 'SAWAARI_OTP_MISMATCH'
              ? 'That code does not match. Ask the rider again.'
              : 'Could not start the trip. Try again.',
          );
          setOtp('');
        },
      },
    );
  };

  const onComplete = (): void => {
    completeTrip.mutate(
      {
        tripId,
        distanceKm: details.estimatedDistanceKm,
        durationMinutes: details.estimatedDurationMinutes,
      },
      { onSuccess: () => navigation.navigate('DriverTabs') },
    );
  };

  return (
    <View style={styles.screen}>
      <MapCanvas
        dim
        seed="active"
        markers={[
          {
            x: 0.48,
            y: 0.2,
            kind: details.status === 'in_progress' ? 'drop' : 'pickup',
            label: (details.status === 'in_progress' ? details.dropAddress : details.pickupAddress).split(',')[0],
          },
          { x: 0.52, y: 0.36, kind: 'vehicle' },
        ]}
      />

      <Sheet>
        <ProgressSegments step={step} />

        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={type.title}>
              {details.status === 'accepted'
                ? 'Head to the pickup'
                : details.status === 'arrived'
                  ? 'Arrived at pickup'
                  : 'Trip in progress'}
            </Text>
            <Text style={styles.sub}>
              {details.status === 'arrived'
                ? `Ask ${details.rider.fullName.split(' ')[0]} for the 4-digit start OTP`
                : details.status === 'accepted'
                  ? details.pickupAddress
                  : `Driving to ${details.dropAddress}`}
            </Text>
          </View>
          <Pill label={details.tripCode} tone="info" />
        </View>

        <RiderCard
          fullName={details.rider.fullName}
          ratingAverage={details.rider.ratingAverage}
          meta={`${details.paymentMethod === 'cash' ? 'Cash' : details.paymentMethod.toUpperCase()} · ${formatInr(details.estimatedDistanceKm * 30)}`}
          onCall={() => void Linking.openURL(`tel:${details.rider.phone}`)}
        />

        {details.status === 'arrived' ? (
          <View style={styles.otp}>
            <OtpEntry value={otp} onChange={setOtp} error={otpError} />
          </View>
        ) : null}

        <View style={styles.route}>
          <RouteStops
            stops={[
              {
                kind: 'drop',
                label: 'Drop',
                value: details.dropAddress,
                detail: `${details.estimatedDistanceKm} km · about ${details.estimatedDurationMinutes} min`,
              },
            ]}
          />
        </View>

        {markArrived.isError ? <ErrorState error={markArrived.error} /> : null}
        {completeTrip.isError ? <ErrorState error={completeTrip.error} /> : null}

        {details.status === 'accepted' ? (
          <Button
            label="I've arrived"
            loading={markArrived.isPending}
            onPress={() => markArrived.mutate({ tripId })}
          />
        ) : details.status === 'arrived' ? (
          <Button
            label="Start trip"
            disabled={otp.length !== 4}
            loading={startTrip.isPending}
            onPress={onStart}
            testID="start-trip"
          />
        ) : (
          <Button
            label="Complete trip"
            loading={completeTrip.isPending}
            onPress={onComplete}
            testID="complete-trip"
          />
        )}

        <Button
          label="Open navigation"
          icon="🧭"
          variant="ghost"
          size="sm"
          style={styles.secondary}
          onPress={() =>
            void Linking.openURL(
              `https://www.google.com/maps/dir/?api=1&destination=${details.dropLocation.latitude},${details.dropLocation.longitude}`,
            )
          }
        />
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
  otp: { marginTop: spacing.xl },
  route: { marginTop: spacing.xl },
  secondary: { marginTop: spacing.md },
});
