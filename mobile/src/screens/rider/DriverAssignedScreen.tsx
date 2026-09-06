import React, { useEffect } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import {
  Button,
  DriverCard,
  ErrorState,
  LoadingState,
  MapCanvas,
  OtpDisplay,
  Pill,
  Sheet,
} from '../../components';
import { useCancelTrip, useTrip } from '../../hooks';
import { colors, fontSize, spacing, weight } from '../../theme';
import { type } from '../../theme/typography';
import type { RiderStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RiderStackParamList, 'DriverAssigned'>;

/**
 * Screen 3 — a driver is coming.
 *
 * The OTP is the point of this screen. It is the rider's proof they are getting
 * into the right vehicle, and the database will not let the trip start without
 * it, so it is shown large and explained rather than tucked away.
 */
export function DriverAssignedScreen({ navigation, route }: Props): React.JSX.Element {
  const { tripId } = route.params;
  const trip = useTrip(tripId);
  const cancelTrip = useCancelTrip();

  useEffect(() => {
    const timer = setInterval(() => void trip.refetch(), 2500);
    return () => clearInterval(timer);
  }, [trip]);

  useEffect(() => {
    const status = trip.data?.status;
    if (status === 'in_progress') navigation.replace('OnTrip', { tripId });
    else if (status === 'completed') navigation.replace('Rating', { tripId });
    else if (status === 'cancelled') navigation.replace('Home');
  }, [trip.data?.status, navigation, tripId]);

  if (trip.isPending) return <LoadingState label="Finding your driver…" />;
  if (trip.isError) return <ErrorState error={trip.error} onRetry={() => void trip.refetch()} />;

  const details = trip.data;
  const driver = details.driver;
  const arrived = details.status === 'arrived';

  return (
    <View style={styles.screen}>
      <MapCanvas
        dim
        seed="assigned"
        markers={[
          { x: 0.52, y: 0.2, kind: 'pickup', label: 'Pickup' },
          { x: arrived ? 0.5 : 0.3, y: arrived ? 0.24 : 0.36, kind: 'vehicle' },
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
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={type.title}>
              {arrived
                ? `${driver?.fullName.split(' ')[0] ?? 'Your driver'} has arrived`
                : `${driver?.fullName.split(' ')[0] ?? 'Your driver'} is on the way`}
            </Text>
            <Text style={styles.sub}>
              {arrived ? 'Waiting at ' : 'Arriving at '}
              {details.pickupAddress}
            </Text>
          </View>
          <Pill label={arrived ? 'Arrived' : 'Live'} tone="live" dot />
        </View>

        {driver ? (
          <DriverCard
            driver={driver}
            onCall={() => void Linking.openURL(`tel:${driver.phone}`)}
          />
        ) : null}

        <OtpDisplay otp={details.otp} />

        <View style={styles.actions}>
          <Button
            label="Call"
            icon="📞"
            variant="dark"
            size="sm"
            style={styles.action}
            onPress={() => driver && void Linking.openURL(`tel:${driver.phone}`)}
          />
          <Button label="Share ride" icon="↗" variant="ghost" size="sm" style={styles.action} />
        </View>

        {cancelTrip.isError ? <ErrorState error={cancelTrip.error} /> : null}

        <Button
          label="Cancel ride"
          variant="danger"
          size="sm"
          loading={cancelTrip.isPending}
          onPress={() =>
            cancelTrip.mutate(
              { tripId, reason: 'Cancelled after assignment' },
              { onSuccess: () => navigation.replace('Home') },
            )
          }
          style={styles.cancel}
        />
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
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl },
  action: { flex: 1 },
  cancel: { marginTop: spacing.lg },
});
