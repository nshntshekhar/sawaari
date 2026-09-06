import React, { useMemo } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { colors, radius, shadow, spacing } from '../theme';
import { fontSize, weight } from '../theme/tokens';

export interface MapMarker {
  /** 0-1 across the canvas. */
  x: number;
  /** 0-1 down the canvas. */
  y: number;
  kind: 'pickup' | 'drop' | 'vehicle';
  label?: string;
  glyph?: string;
}

/**
 * A stylised map, drawn with plain Views.
 *
 * Deliberately not a real map: react-native-maps or Mapbox is a decision with
 * an API key, a billing account and native config behind it, so it is called
 * out in the README rather than smuggled in. The layout, the markers and the
 * space the map occupies are all real, so dropping a MapView in here later
 * changes this file and nothing else.
 */
export function MapCanvas({
  markers = [],
  dim = false,
  style,
  seed = 'patna',
}: {
  markers?: MapMarker[];
  dim?: boolean;
  style?: ViewStyle;
  seed?: string;
}): React.JSX.Element {
  const roads = useMemo(() => buildRoads(seed), [seed]);

  return (
    <View style={[styles.canvas, style]}>
      <View style={styles.water} />
      {roads.map((road, index) => (
        <View
          key={index}
          style={[
            styles.road,
            {
              width: road.length,
              height: road.width,
              top: `${road.top}%`,
              left: `${road.left}%`,
              transform: [{ rotate: `${road.angle}deg` }],
            },
          ]}
        />
      ))}

      {dim ? <View style={styles.scrim} /> : null}

      {markers.map((marker, index) => (
        <View
          key={index}
          style={[styles.marker, { left: `${marker.x * 100}%`, top: `${marker.y * 100}%` }]}
        >
          {marker.kind === 'vehicle' ? (
            <View style={styles.vehicle}>
              <Text style={styles.vehicleGlyph}>{marker.glyph ?? '🛺'}</Text>
            </View>
          ) : (
            <View style={styles.pinRow}>
              <View style={[styles.pin, marker.kind === 'drop' && styles.pinDrop]} />
              {marker.label ? (
                <View style={styles.pinLabel}>
                  <Text style={styles.pinLabelText} numberOfLines={1}>
                    {marker.label}
                  </Text>
                </View>
              ) : null}
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

interface Road {
  top: number;
  left: number;
  length: number;
  width: number;
  angle: number;
}

/** Deterministic per seed, so a screen's map does not reshuffle on re-render. */
function buildRoads(seed: string): Road[] {
  let state = 0;
  for (let i = 0; i < seed.length; i += 1) state = (state * 31 + seed.charCodeAt(i)) >>> 0;
  const next = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };

  const roads: Road[] = [];
  for (let i = 0; i < 9; i += 1) {
    roads.push({
      top: next() * 100,
      left: -30 + next() * 60,
      length: 320 + next() * 260,
      width: i % 3 === 0 ? 14 : 7,
      angle: -14 + next() * 28,
    });
  }
  for (let i = 0; i < 7; i += 1) {
    roads.push({
      top: -20 + next() * 40,
      left: next() * 100,
      length: 420 + next() * 320,
      width: i % 2 === 0 ? 11 : 6,
      angle: 76 + next() * 26,
    });
  }
  return roads;
}

const styles = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: colors.mapLand, overflow: 'hidden' },
  water: {
    position: 'absolute',
    top: -20,
    left: -40,
    right: -40,
    height: 130,
    backgroundColor: colors.mapWater,
    borderBottomLeftRadius: 120,
    borderBottomRightRadius: 90,
    opacity: 0.9,
  },
  road: { position: 'absolute', backgroundColor: colors.mapRoad, borderRadius: 8 },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(16,32,27,0.16)',
  },
  marker: { position: 'absolute', marginLeft: -8, marginTop: -8 },
  pinRow: { flexDirection: 'row', alignItems: 'center' },
  pin: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.brand600,
    borderWidth: 3,
    borderColor: colors.surface,
    ...shadow.card,
  },
  pinDrop: { backgroundColor: colors.ink900, borderRadius: 4 },
  pinLabel: {
    marginLeft: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    ...shadow.card,
  },
  pinLabelText: { fontSize: fontSize.xs, fontWeight: weight.semibold, color: colors.ink800 },
  vehicle: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.ink900,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
  vehicleGlyph: { fontSize: 17 },
});
