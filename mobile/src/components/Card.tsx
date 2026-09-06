import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { colors, radius, shadow, spacing } from '../theme';
import { type } from '../theme/typography';

interface CardProps {
  children: React.ReactNode;
  title?: string;
  right?: React.ReactNode;
  style?: ViewStyle;
  padded?: boolean;
}

export function Card({ children, title, right, style, padded = true }: CardProps): React.JSX.Element {
  return (
    <View style={[styles.card, padded && styles.padded, style]}>
      {title || right ? (
        <View style={styles.head}>
          {title ? <Text style={type.label}>{title}</Text> : <View />}
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    marginBottom: spacing.lg,
    ...shadow.card,
  },
  padded: { padding: spacing.xl },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
});
