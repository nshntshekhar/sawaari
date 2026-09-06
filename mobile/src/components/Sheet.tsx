import React from 'react';
import { ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import { colors, radius, shadow, spacing } from '../theme';

/**
 * The bottom sheet every rider screen is built around, matching `.sheet` in the
 * mockup: a grip, rounded top corners, and its own scroll so the map stays put.
 */
export function Sheet({
  children,
  style,
  maxHeightRatio = 0.78,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
  maxHeightRatio?: number;
}): React.JSX.Element {
  return (
    <View style={[styles.sheet, { maxHeight: `${maxHeightRatio * 100}%` }, style]}>
      <View style={styles.grip} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: spacing.lg,
    ...shadow.sheet,
  },
  grip: {
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.ink200,
    alignSelf: 'center',
    marginBottom: spacing.xl,
  },
  content: { paddingHorizontal: spacing.xxl, paddingBottom: spacing.x4 },
});
