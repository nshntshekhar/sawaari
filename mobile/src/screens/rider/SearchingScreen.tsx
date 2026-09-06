import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { formatInr } from '@sawaari/shared';

import { Button, ErrorState, MapCanvas, Pill, Sheet } from '../../components';
import { useCancelTrip, useTrip } from '../../hooks';
import { colors, radius, spacing } from '../../theme';
import { type } from '../../theme/typography';
import type { RiderStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RiderStackParamList, 'Searching'>;

/**
 * Screen 2 — the wait.
 *
 * The trip is polled rather than pushed. A driver accepting happens on someone
 * else's phone, so this screen watches for the status to change and moves on
 * by itself; replacing the poll with a socket is a change to the hook only.
 */
export function SearchingScreen({ navigation, route }: Props): React.JSX.Element {
  const { tripId } = route.params;
  const trip = useTrip(tripId);
  const cancelTrip = useCancelTrip();

  const pulse = useRef(new Animated.Value(0)).current;
  const elapsed = useRef(0);
  const [seconds, setSeconds] = React.useState(0);

  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 2200,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  useEffect(() => {
    const timer = setInterval(() => {
      elapsed.current += 1;
      setSeconds(elapsed.current);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Poll while searching; the query itself refetches every few seconds.
  useEffect(() => {
    const status = trip.data?.status;
    if (status === 'accepted' || status === 'arrived') {
      navigation.replace('DriverAssigned', { tripId });
    } else if (status === 'in_progress') {
      navigation.replace('OnTrip', { tripId });
    } else if (status === 'cancelled') {
      navigation.replace('Home');
    }
  }, [trip.data?.status, navigation, tripId]);

  useEffect(() => {
    const timer = setInterval(() => void trip.refetch(), 2000);
    return () => clearInterval(timer);
  }, [trip]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 3.4] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });

  const onCancel = (): void => {
    cancelTrip.mutate(
      { tripId, reason: 'Cancelled while searching' },
      { onSuccess: () => navigation.replace('Home') },
    );
  };

  const details = trip.data;

  return (
    <View style={styles.screen}>
      <MapCanvas
        dim
        seed="searching"
        markers={[
          { x: 0.26, y: 0.16, kind: 'vehicle' },
          { x: 0.74, y: 0.24, kind: 'vehicle' },
          { x: 0.38, y: 0.34, kind: 'vehicle' },
        ]}
      />

      <View style={styles.radar} pointerEvents="none">
        <Animated.View style={[styles.ripple, { transform: [{ scale }], opacity }]} />
        <View style={styles.core}>
          <Text style={styles.coreGlyph}>🛺</Text>
        </View>
      </View>

      <Sheet maxHeightRatio={0.55}>
        <Text style={type.title}>Looking for a ride nearby</Text>
        <Text style={styles.sub}>
          Usually under a minute around {details?.pickupAddress ?? 'your pickup'} at this hour.
        </Text>

        <View style={styles.row}>
          <Pill label="Notifying drivers" tone="live" dot />
          <Text style={type.caption}>
            Searching {String(Math.floor(seconds / 60)).padStart(2, '0')}:
            {String(seconds % 60).padStart(2, '0')}
          </Text>
        </View>

        {details ? (
          <View style={styles.fare}>
            <View style={styles.fareRow}>
              <Text style={type.caption} numberOfLines={1}>
                {details.pickupAddress} → {details.dropAddress}
              </Text>
              <Text style={type.captionStrong}>{details.estimatedDistanceKm} km</Text>
            </View>
            <View style={styles.fareRow}>
              <Text style={type.caption}>
                {details.vehicleType.name} · {details.paymentMethod === 'cash' ? 'Cash' : 'UPI'}
              </Text>
              <Text style={type.captionStrong}>≈ {details.estimatedDurationMinutes} min</Text>
            </View>
            <View style={[styles.fareRow, styles.fareTotal]}>
              <Text style={type.heading}>Estimated fare</Text>
              <Text style={type.title}>
                {formatInr(details.totalFare > 0 ? details.totalFare : 0)}
              </Text>
            </View>
          </View>
        ) : null}

        {trip.isError ? <ErrorState error={trip.error} onRetry={() => void trip.refetch()} /> : null}
        {cancelTrip.isError ? <ErrorState error={cancelTrip.error} /> : null}

        <Button
          label="Cancel search"
          variant="ghost"
          onPress={onCancel}
          loading={cancelTrip.isPending}
          style={styles.cta}
        />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  radar: {
    position: 'absolute',
    top: '22%',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ripple: {
    position: 'absolute',
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: colors.brand500,
  },
  core: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brand600,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coreGlyph: { fontSize: 22 },
  sub: { ...type.caption, marginTop: spacing.sm, marginBottom: spacing.xl },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fare: {
    backgroundColor: colors.canvas,
    borderRadius: radius.md,
    padding: spacing.xl,
    marginTop: spacing.xl,
  },
  fareRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 5,
    gap: spacing.lg,
  },
  fareTotal: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.ink200,
    marginTop: spacing.md,
    paddingTop: spacing.lg,
  },
  cta: { marginTop: spacing.xl },
});
