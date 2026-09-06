import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { type FareQuote, formatInr, type GeoPoint } from '@sawaari/shared';

import {
  Button,
  ErrorState,
  LoadingState,
  MapCanvas,
  RideTypeRow,
  Sheet,
} from '../../components';
import { useActiveTrip, useBookRide, useRideEstimate, useSavedPlaces, useSignOut } from '../../hooks';
import { env } from '../../config/env';
import { colors, radius, spacing } from '../../theme';
import { type } from '../../theme/typography';
import type { RiderStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RiderStackParamList, 'Home'>;

/** The demo route, matching the mockup and the seed. */
const PICKUP = {
  address: 'Gandhi Maidan, Patna',
  location: { longitude: 85.1445, latitude: 25.6127 } satisfies GeoPoint,
};
const DROP = {
  address: 'Patna Junction, Patna',
  location: { longitude: 85.1372, latitude: 25.6015 } satisfies GeoPoint,
};

/**
 * Screen 1 — where the rider chooses.
 *
 * Pickup and drop are fixed to the demo route for now: choosing a place needs
 * a geocoder, which is a service decision (see the README's open questions),
 * and faking a search box would hide that.
 */
export function HomeScreen({ navigation }: Props): React.JSX.Element {
  const [selectedTypeId, setSelectedTypeId] = useState<string | null>(null);
  const [paymentMethod] = useState<'cash' | 'upi' | 'wallet'>('cash');

  const savedPlaces = useSavedPlaces();
  const estimate = useRideEstimate({
    city: env.defaultCity,
    pickup: PICKUP.location,
    drop: DROP.location,
  });
  const activeTrip = useActiveTrip();
  const bookRide = useBookRide();
  const signOut = useSignOut();

  // Default to Auto, the way the mockup opens.
  useEffect(() => {
    if (selectedTypeId || !estimate.data) return;
    const auto = estimate.data.quotes.find((quote) => quote.vehicleTypeCode === 'auto');
    setSelectedTypeId(auto?.vehicleTypeId ?? estimate.data.quotes[0]?.vehicleTypeId ?? null);
  }, [estimate.data, selectedTypeId]);

  // A ride left running from a previous session belongs on its own screen.
  useEffect(() => {
    const trip = activeTrip.data;
    if (!trip) return;
    if (trip.status === 'requested') navigation.replace('Searching', { tripId: trip.id });
    else if (trip.status === 'accepted' || trip.status === 'arrived') {
      navigation.replace('DriverAssigned', { tripId: trip.id });
    } else if (trip.status === 'in_progress') navigation.replace('OnTrip', { tripId: trip.id });
  }, [activeTrip.data, navigation]);

  const selected: FareQuote | undefined = useMemo(
    () => estimate.data?.quotes.find((quote) => quote.vehicleTypeId === selectedTypeId),
    [estimate.data, selectedTypeId],
  );

  const onBook = (): void => {
    if (!selected) return;
    bookRide.mutate(
      {
        city: env.defaultCity,
        vehicleTypeId: selected.vehicleTypeId,
        pickupAddress: PICKUP.address,
        pickupLocation: PICKUP.location,
        dropAddress: DROP.address,
        dropLocation: DROP.location,
        paymentMethod,
      },
      { onSuccess: ({ trip }) => navigation.navigate('Searching', { tripId: trip.id }) },
    );
  };

  return (
    <View style={styles.screen}>
      <MapCanvas
        dim
        seed="home"
        markers={[
          { x: 0.52, y: 0.22, kind: 'pickup', label: 'Gandhi Maidan' },
          { x: 0.31, y: 0.3, kind: 'vehicle' },
          { x: 0.69, y: 0.18, kind: 'vehicle' },
          { x: 0.44, y: 0.36, kind: 'vehicle', glyph: '🛵' },
        ]}
      />

      <SafeAreaView style={styles.overlay} edges={['top']} pointerEvents="box-none">
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            onPress={() => void signOut()}
            style={styles.circle}
          >
            <Text style={styles.circleGlyph}>☰</Text>
          </Pressable>
        </View>
      </SafeAreaView>

      <Sheet>
        <View style={styles.searchCard}>
          <View style={styles.addr}>
            <View style={styles.markFrom} />
            <View style={styles.addrText}>
              <Text style={type.label}>Pickup</Text>
              <Text style={type.bodyStrong} numberOfLines={1}>
                {PICKUP.address}
              </Text>
            </View>
          </View>
          <View style={[styles.addr, styles.addrDivided]}>
            <View style={styles.markTo} />
            <View style={styles.addrText}>
              <Text style={type.label}>Drop</Text>
              <Text style={type.bodyStrong} numberOfLines={1}>
                {DROP.address}
              </Text>
            </View>
          </View>
        </View>

        {savedPlaces.data && savedPlaces.data.length > 0 ? (
          <View style={styles.quickRow}>
            {savedPlaces.data.map((place) => (
              <View key={place.label} style={styles.quick}>
                <Text style={styles.quickText} numberOfLines={1}>
                  {place.label === 'home' ? '🏠 Home' : '💼 Work'}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {estimate.isPending ? <LoadingState label="Checking fares…" /> : null}
        {estimate.isError ? (
          <ErrorState error={estimate.error} onRetry={() => void estimate.refetch()} />
        ) : null}

        {estimate.data ? (
          <View style={styles.rides}>
            {estimate.data.quotes.map((quote) => (
              <RideTypeRow
                key={quote.vehicleTypeId}
                quote={quote}
                selected={quote.vehicleTypeId === selectedTypeId}
                onPress={() => setSelectedTypeId(quote.vehicleTypeId)}
              />
            ))}
          </View>
        ) : null}

        <View style={styles.optionRow}>
          <Text style={styles.optionIcon}>💵</Text>
          <Text style={type.captionStrong}>Cash</Text>
          <View style={styles.spacer} />
          <Text style={type.caption}>
            {estimate.data ? `${estimate.data.distanceKm} km · ${estimate.data.durationMinutes} min` : ''}
          </Text>
        </View>

        {bookRide.isError ? <ErrorState error={bookRide.error} /> : null}

        <Button
          label={
            selected
              ? `Book ${selected.vehicleTypeName} · ${formatInr(selected.fare.totalFare)}`
              : 'Choose a ride'
          }
          onPress={onBook}
          disabled={!selected}
          loading={bookRide.isPending}
          style={styles.cta}
          testID="book-ride"
        />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  overlay: { ...StyleSheet.absoluteFillObject },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', padding: spacing.xxl },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleGlyph: { fontSize: 18, color: colors.ink800 },
  searchCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.ink100,
    paddingHorizontal: spacing.xl,
  },
  addr: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingVertical: spacing.lg },
  addrDivided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.ink100 },
  addrText: { flex: 1, minWidth: 0 },
  markFrom: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand600 },
  markTo: { width: 10, height: 10, borderRadius: 2, backgroundColor: colors.ink900 },
  quickRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  quick: {
    backgroundColor: colors.ink100,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  quickText: { ...type.captionStrong },
  rides: { marginVertical: spacing.lg },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.ink100,
  },
  optionIcon: { fontSize: 17 },
  spacer: { flex: 1 },
  cta: { marginTop: spacing.xl },
});
