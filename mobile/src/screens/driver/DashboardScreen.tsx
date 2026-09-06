import React, { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { formatInr, formatRegistrationNumber } from '@sawaari/shared';

import {
  AppBar,
  Avatar,
  Button,
  Card,
  ErrorState,
  LoadingState,
  MapCanvas,
  Money,
  Pill,
  StatRow,
} from '../../components';
import {
  useDriverActiveTrip,
  useDriverMe,
  useDriverProfile,
  useEarnings,
  useSetAvailability,
  useSignOut,
  useWallet,
} from '../../hooks';
import { demo } from '../../services';

/** Captured once so TypeScript keeps the narrowing inside the callback. */
const demoTools = demo;
import { colors, radius, spacing } from '../../theme';
import { type } from '../../theme/typography';
import type { DriverStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<DriverStackParamList>;

/**
 * Screen 6 — where a driver lives between rides.
 *
 * Today's money is the headline, and it is the take-home figure rather than
 * gross fare: a driver deciding whether to keep working cares what they keep.
 */
export function DashboardScreen(): React.JSX.Element {
  const navigation = useNavigation<Nav>();
  const driver = useDriverMe();
  const profile = useDriverProfile(driver.data?.id ?? null);
  const earnings = useEarnings('today');
  const wallet = useWallet();
  const activeTrip = useDriverActiveTrip();
  const setAvailability = useSetAvailability();
  const signOut = useSignOut();

  // A trip already in flight belongs on its own screen, not behind a tab.
  useEffect(() => {
    const trip = activeTrip.data;
    if (trip && trip.status !== 'requested') {
      navigation.navigate('ActiveTrip', { tripId: trip.id });
    }
  }, [activeTrip.data, navigation]);

  if (driver.isPending) return <LoadingState label="Loading your dashboard…" />;
  if (driver.isError) return <ErrorState error={driver.error} onRetry={() => void driver.refetch()} />;

  const online = driver.data.availability !== 'offline';
  const vehicle = profile.data?.vehicle;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <AppBar
        title={profile.data?.fullName ?? 'Driver'}
        subtitle={
          vehicle
            ? `★ ${driver.data.ratingAverage.toFixed(1)} · ${formatRegistrationNumber(vehicle.registrationNumber)}`
            : `★ ${driver.data.ratingAverage.toFixed(1)}`
        }
        left={<Avatar name={profile.data?.fullName ?? 'Driver'} size={40} />}
        right={
          <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={() => void signOut()}>
            <Text style={styles.menu}>☰</Text>
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content}>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: online }}
          accessibilityLabel={online ? 'Go offline' : 'Go online'}
          onPress={() => setAvailability.mutate(online ? 'offline' : 'online')}
          style={[styles.toggle, !online && styles.toggleOff]}
        >
          <View style={styles.switch}>
            <View style={[styles.knob, online && styles.knobOn]} />
          </View>
          <View style={styles.toggleText}>
            <Text style={styles.toggleTitle}>{online ? "You're online" : "You're offline"}</Text>
            <Text style={styles.toggleSub}>
              {online
                ? `Taking ride requests in ${driver.data.city}`
                : 'No ride requests will reach you'}
            </Text>
          </View>
          <Text style={styles.toggleGlyph}>🛺</Text>
        </Pressable>

        {setAvailability.isError ? <ErrorState error={setAvailability.error} /> : null}

        <Card
          title="Today's earnings"
          right={<Pill label={earnings.data ? `${earnings.data.tripsCount} trips` : '—'} tone="muted" />}
          style={styles.cardGap}
        >
          {earnings.isPending ? (
            <LoadingState label="Adding up your day…" />
          ) : earnings.isError ? (
            <ErrorState error={earnings.error} onRetry={() => void earnings.refetch()} />
          ) : (
            <>
              <Money
                amount={formatInr(earnings.data.totalTakeHome, { alwaysPaise: true })}
                caption={`After ${formatInr(earnings.data.commission, { alwaysPaise: true })} platform commission`}
              />
              <View style={styles.stats}>
                <StatRow
                  stats={[
                    { value: String(earnings.data.tripsCount), label: 'Trips' },
                    { value: `${earnings.data.distanceKm} km`, label: 'Distance' },
                    {
                      value: formatInr(earnings.data.cashCollected),
                      label: 'Cash held',
                    },
                  ]}
                />
              </View>
            </>
          )}
        </Card>

        <Card padded={false} style={styles.mapCard}>
          <View style={styles.mapWrap}>
            <MapCanvas seed="driver" markers={[{ x: 0.5, y: 0.45, kind: 'vehicle' }]} />
          </View>
          <View style={styles.mapFooter}>
            <View style={styles.mapText}>
              <Text style={type.bodyStrong}>Gandhi Maidan area</Text>
              <Text style={type.caption}>Highest demand right now</Text>
            </View>
            <Pill label="1.3× surge" tone="warn" />
          </View>
        </Card>

        {wallet.data ? (
          <View style={styles.notice}>
            <Text style={styles.noticeGlyph}>ℹ️</Text>
            <Text style={styles.noticeText}>
              Your wallet balance is {formatInr(wallet.data.balance, { alwaysPaise: true })}. Keep at
              least ₹200 to stay online on cash rides.
            </Text>
          </View>
        ) : null}

        {demoTools ? (
          <Button
            label="Simulate a ride request"
            variant="primary"
            style={styles.cardGap}
            onPress={() =>
              void demoTools.createIncomingRequest().then((trip) =>
                navigation.navigate('RideRequest', { tripId: trip.id }),
              )
            }
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.xxl, paddingBottom: spacing.x6 },
  menu: { fontSize: 20, color: colors.ink700 },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    backgroundColor: colors.brand600,
    borderRadius: radius.lg,
    padding: spacing.xl,
  },
  toggleOff: { backgroundColor: colors.ink700 },
  switch: {
    width: 50,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.25)',
    justifyContent: 'center',
  },
  knob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surface,
    marginLeft: 3,
  },
  knobOn: { marginLeft: 23 },
  toggleText: { flex: 1 },
  toggleTitle: { color: colors.surface, fontSize: 15, fontWeight: '700' },
  toggleSub: { color: 'rgba(255,255,255,0.82)', fontSize: 11, marginTop: 1 },
  toggleGlyph: { fontSize: 22 },
  cardGap: { marginTop: spacing.lg },
  stats: { marginTop: spacing.xl },
  mapCard: { overflow: 'hidden' },
  mapWrap: { height: 170 },
  mapFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.xl,
  },
  mapText: { flex: 1 },
  notice: {
    flexDirection: 'row',
    gap: spacing.md,
    backgroundColor: colors.infoBg,
    borderRadius: radius.md,
    padding: spacing.xl,
  },
  noticeGlyph: { fontSize: 16 },
  noticeText: { ...type.caption, color: '#1E4BAB', flex: 1 },
});
