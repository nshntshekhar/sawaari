import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '../theme';
import { type } from '../theme/typography';

export interface RouteStop {
  label: string;
  value: string;
  detail?: string;
  kind: 'pickup' | 'drop';
}

/** Pickup above drop, with the dotted connector from the mockup. */
export function RouteStops({ stops }: { stops: RouteStop[] }): React.JSX.Element {
  return (
    <View style={styles.wrap}>
      {stops.length > 1 ? <View style={styles.connector} /> : null}
      {stops.map((stop, index) => (
        <View key={index} style={styles.stop}>
          <View style={[styles.dot, stop.kind === 'drop' && styles.dotDrop]} />
          <View style={styles.text}>
            <Text style={type.label}>{stop.label}</Text>
            <Text style={type.bodyStrong} numberOfLines={2}>
              {stop.value}
            </Text>
            {stop.detail ? <Text style={styles.detail}>{stop.detail}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Four segments, one per trip stage, matching `.progress` in the mockup. */
export function ProgressSegments({ step }: { step: number }): React.JSX.Element {
  return (
    <View style={styles.progress} accessibilityLabel={`Step ${step} of 4`}>
      {[1, 2, 3, 4].map((index) => (
        <View key={index} style={[styles.segment, index <= step && styles.segmentDone]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingLeft: spacing.xxl },
  connector: {
    position: 'absolute',
    left: 5,
    top: 26,
    bottom: 26,
    width: 2,
    backgroundColor: colors.ink200,
  },
  stop: { flexDirection: 'row', paddingVertical: spacing.md },
  dot: {
    position: 'absolute',
    left: -spacing.xxl + 1,
    top: spacing.xl,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.brand600,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  dotDrop: { backgroundColor: colors.ink900, borderRadius: 3 },
  text: { flex: 1 },
  detail: { ...type.caption, marginTop: 2 },
  progress: { flexDirection: 'row', gap: 6, marginBottom: spacing.xl },
  segment: { flex: 1, height: 4, borderRadius: radius.pill, backgroundColor: colors.ink200 },
  segmentDone: { backgroundColor: colors.brand600 },
});
