import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { type DriverProfile, formatRegistrationNumber } from '@sawaari/shared';
import { colors, fontSize, radius, spacing, weight } from '../theme';
import { type } from '../theme/typography';

const initials = (name: string): string =>
  name
    .split(' ')
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

export function Avatar({ name, size = 54 }: { name: string; size?: number }): React.JSX.Element {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.avatarText, { fontSize: size / 3.2 }]}>{initials(name)}</Text>
    </View>
  );
}

/** Driver, vehicle and plate — what the rider checks before getting in. */
export function DriverCard({
  driver,
  meta,
  onCall,
}: {
  driver: DriverProfile;
  meta?: string;
  onCall?: () => void;
}): React.JSX.Element {
  const vehicle = driver.vehicle;

  return (
    <View style={styles.card}>
      <Avatar name={driver.fullName} />
      <View style={styles.body}>
        <Text style={type.heading} numberOfLines={1}>
          {driver.fullName}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          <Text style={styles.stars}>★ </Text>
          {driver.ratingAverage.toFixed(1)}
          {meta ? ` · ${meta}` : vehicle ? ` · ${vehicle.make ?? ''} ${vehicle.model ?? ''}`.trimEnd() : ''}
        </Text>
        {vehicle ? (
          <View style={styles.plate}>
            <Text style={styles.plateText}>
              {formatRegistrationNumber(vehicle.registrationNumber)}
            </Text>
          </View>
        ) : null}
      </View>
      {onCall ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Call ${driver.fullName}`}
          onPress={onCall}
          style={styles.call}
        >
          <Text style={styles.callGlyph}>📞</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Same card, for the person the driver is picking up. */
export function RiderCard({
  fullName,
  ratingAverage,
  meta,
  onCall,
}: {
  fullName: string;
  ratingAverage: number;
  meta?: string;
  onCall?: () => void;
}): React.JSX.Element {
  return (
    <View style={styles.card}>
      <Avatar name={fullName} />
      <View style={styles.body}>
        <Text style={type.heading} numberOfLines={1}>
          {fullName}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          <Text style={styles.stars}>★ </Text>
          {ratingAverage.toFixed(1)}
          {meta ? ` · ${meta}` : ''}
        </Text>
      </View>
      {onCall ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Call ${fullName}`}
          onPress={onCall}
          style={styles.call}
        >
          <Text style={styles.callGlyph}>📞</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.canvas,
  },
  avatar: { backgroundColor: colors.brand700, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.surface, fontWeight: weight.bold },
  body: { flex: 1, minWidth: 0 },
  meta: { ...type.caption, marginTop: 2 },
  stars: { color: colors.accent500 },
  plate: {
    alignSelf: 'flex-start',
    marginTop: spacing.md,
    backgroundColor: colors.ink900,
    borderRadius: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 3,
  },
  plateText: {
    color: colors.surface,
    fontSize: fontSize.sm,
    fontWeight: weight.bold,
    letterSpacing: 1.2,
  },
  call: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.ink200,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callGlyph: { fontSize: fontSize.md },
});
