import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fontSize, radius, spacing, weight } from '../theme';
import { type } from '../theme/typography';

/**
 * The rider's copy of the start OTP.
 *
 * Shown to the rider only — the API returns it blank to the driver, so there
 * is nothing here to accidentally leak.
 */
export function OtpDisplay({
  otp,
  title = 'Start OTP',
  hint = 'Share only when you board',
}: {
  otp: string;
  title?: string;
  hint?: string;
}): React.JSX.Element {
  return (
    <View style={styles.wrap} accessibilityLabel={`Start OTP ${otp.split('').join(' ')}`}>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <View style={styles.digits}>
        {otp.split('').map((digit, index) => (
          <View key={index} style={styles.digit}>
            <Text style={styles.digitText}>{digit}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * The driver's keypad.
 *
 * The trip cannot enter in_progress without a verified OTP — the database
 * refuses it — so this is the gate, not a formality.
 */
export function OtpEntry({
  value,
  onChange,
  title = 'Enter start OTP',
  hint = 'Ask the rider for their four digits',
  error,
}: {
  value: string;
  onChange: (next: string) => void;
  title?: string;
  hint?: string;
  error?: string | null;
}): React.JSX.Element {
  const press = (key: string): void => {
    if (key === 'del') onChange(value.slice(0, -1));
    else if (value.length < 4) onChange(value + key);
  };

  return (
    <View>
      <View style={[styles.wrap, error ? styles.wrapError : null]}>
        <View style={styles.text}>
          <Text style={[styles.title, error ? styles.titleError : null]}>{title}</Text>
          <Text style={styles.hint}>{error ?? hint}</Text>
        </View>
        <View style={styles.digits}>
          {[0, 1, 2, 3].map((index) => {
            const digit = value[index];
            return (
              <View
                key={index}
                style={[
                  styles.digit,
                  !digit && styles.digitEmpty,
                  index === value.length && styles.digitFocus,
                ]}
              >
                <Text style={[styles.digitText, !digit && styles.digitTextEmpty]}>
                  {digit ?? '–'}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      <View style={styles.keypad}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((key, index) =>
          key === '' ? (
            <View key={index} style={styles.key} />
          ) : (
            <Pressable
              key={index}
              accessibilityRole="button"
              accessibilityLabel={key === 'del' ? 'Delete' : key}
              onPress={() => press(key)}
              style={({ pressed }) => [styles.key, styles.keyActive, pressed && styles.keyPressed]}
            >
              <Text style={styles.keyText}>{key === 'del' ? '⌫' : key}</Text>
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.lg,
    backgroundColor: colors.accent50,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.accent500,
    borderRadius: radius.md,
    padding: spacing.xl,
  },
  wrapError: { backgroundColor: colors.dangerBg, borderColor: colors.danger },
  text: { flex: 1 },
  title: {
    fontSize: fontSize.xs,
    fontWeight: weight.bold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.accent700,
  },
  titleError: { color: colors.danger },
  hint: { ...type.caption, marginTop: 2 },
  digits: { flexDirection: 'row', gap: 7 },
  digit: {
    width: 34,
    height: 42,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.accent500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digitEmpty: { backgroundColor: colors.ink100, borderColor: colors.ink200 },
  digitFocus: { borderWidth: 2 },
  digitText: { fontSize: fontSize.lg, fontWeight: weight.bold, color: colors.ink900 },
  digitTextEmpty: { color: colors.ink300 },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: spacing.xl,
    gap: spacing.md,
  },
  key: { width: '31.5%', height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  keyActive: { backgroundColor: colors.ink100 },
  keyPressed: { backgroundColor: colors.ink200 },
  keyText: { fontSize: fontSize.lg, fontWeight: weight.semibold, color: colors.ink800 },
});
