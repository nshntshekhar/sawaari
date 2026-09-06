import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../theme';
import { type } from '../theme/typography';
import { ApiError } from '../services';
import { Button } from './Button';

export function LoadingState({ label = 'Loading…' }: { label?: string }): React.JSX.Element {
  return (
    <View style={styles.centre}>
      <ActivityIndicator color={colors.brand600} size="large" />
      <Text style={[type.caption, styles.gap]}>{label}</Text>
    </View>
  );
}

/**
 * Errors are shown, never swallowed.
 *
 * The API's error shape carries a machine `code` and a message written for a
 * person, so this renders the message as-is rather than inventing a friendlier
 * one that might not match what actually went wrong.
 */
export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}): React.JSX.Element {
  const apiError = error instanceof ApiError ? error : null;
  const message =
    apiError?.message ?? (error instanceof Error ? error.message : 'Something went wrong.');

  return (
    <View style={styles.centre}>
      <Text style={styles.icon}>⚠️</Text>
      <Text style={[type.heading, styles.gap]}>Could not load that</Text>
      <Text style={[type.caption, styles.message]}>{message}</Text>
      {apiError?.code ? <Text style={styles.code}>{apiError.code}</Text> : null}
      {onRetry ? <Button label="Try again" variant="ghost" size="sm" onPress={onRetry} style={styles.retry} /> : null}
    </View>
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }): React.JSX.Element {
  return (
    <View style={styles.centre}>
      <Text style={type.heading}>{title}</Text>
      {body ? <Text style={[type.caption, styles.message]}>{body}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: 'center', justifyContent: 'center', padding: spacing.x4, gap: spacing.sm },
  gap: { marginTop: spacing.md },
  icon: { fontSize: 32 },
  message: { textAlign: 'center', marginTop: spacing.sm },
  code: {
    marginTop: spacing.md,
    color: colors.ink400,
    fontSize: 11,
    letterSpacing: 0.6,
  },
  retry: { marginTop: spacing.xl, minWidth: 160 },
});
