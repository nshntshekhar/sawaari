import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { colors, fontSize, radius, spacing, weight } from '../theme';

export type ButtonVariant = 'primary' | 'accent' | 'dark' | 'ghost' | 'danger';

interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  disabled?: boolean;
  loading?: boolean;
  icon?: string;
  style?: ViewStyle;
  testID?: string;
}

const BACKGROUND: Record<ButtonVariant, string> = {
  primary: colors.brand600,
  accent: colors.accent500,
  dark: colors.ink900,
  ghost: colors.ink100,
  danger: colors.dangerBg,
};

const FOREGROUND: Record<ButtonVariant, string> = {
  primary: colors.surface,
  accent: colors.ink900,
  dark: colors.surface,
  ghost: colors.ink800,
  danger: colors.danger,
};

/** The one button in the app. Variants match the mockup's .btn modifiers. */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  icon,
  style,
  testID,
}: ButtonProps): React.JSX.Element {
  const inactive = disabled || loading;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      accessibilityLabel={label}
      onPress={inactive ? undefined : onPress}
      style={({ pressed }) => [
        styles.base,
        size === 'sm' && styles.small,
        { backgroundColor: BACKGROUND[variant] },
        inactive && styles.inactive,
        pressed && !inactive && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={FOREGROUND[variant]} />
      ) : (
        <View style={styles.row}>
          {icon ? <Text style={[styles.icon, { color: FOREGROUND[variant] }]}>{icon}</Text> : null}
          <Text
            style={[
              styles.label,
              size === 'sm' && styles.labelSmall,
              { color: FOREGROUND[variant] },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  small: { minHeight: 42, borderRadius: radius.sm, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  inactive: { opacity: 0.45 },
  pressed: { opacity: 0.88 },
  label: { fontSize: fontSize.md, fontWeight: weight.bold, letterSpacing: -0.2 },
  labelSmall: { fontSize: fontSize.sm },
  icon: { fontSize: fontSize.md },
});
