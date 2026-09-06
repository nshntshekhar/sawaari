import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorState, Pill } from '../../components';
import { useRequestOtp, useVerifyOtp } from '../../hooks';
import { demo } from '../../services';
import { colors, fontSize, radius, spacing, weight } from '../../theme';
import { type } from '../../theme/typography';

const PHONE_PATTERN = /^\+91[6-9]\d{9}$/;

/**
 * Phone and OTP, the way ride-hailing signs people in.
 *
 * Validation happens here, before the service call: an obviously wrong number
 * should not cost a round trip, and on a patchy connection in Muzaffarpur that
 * round trip is not cheap.
 */
export function SignInScreen(): React.JSX.Element {
  const [phone, setPhone] = useState('+91');
  const [otp, setOtp] = useState('');
  const [stage, setStage] = useState<'phone' | 'otp'>('phone');
  const [localError, setLocalError] = useState<string | null>(null);

  const requestOtp = useRequestOtp();
  const verifyOtp = useVerifyOtp();

  const phoneValid = PHONE_PATTERN.test(phone);
  const otpValid = /^\d{4,6}$/.test(otp);

  const onSendCode = (): void => {
    if (!phoneValid) {
      setLocalError('Enter a 10-digit Indian mobile number, e.g. +91 94310 12345');
      return;
    }
    setLocalError(null);
    requestOtp.mutate(
      { phone },
      {
        onSuccess: (result) => {
          setStage('otp');
          if (result.devOtp) setOtp(result.devOtp);
        },
      },
    );
  };

  const onVerify = (): void => {
    if (!otpValid) {
      setLocalError('Enter the code you received');
      return;
    }
    setLocalError(null);
    verifyOtp.mutate({ phone, otp });
  };

  const error = localError ?? requestOtp.error ?? verifyOtp.error;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <View style={styles.logo}>
              <Text style={styles.logoText}>स</Text>
            </View>
            <Text style={styles.wordmark}>Sawaari</Text>
            <Text style={styles.tagline}>Rides across Bihar</Text>
          </View>

          {stage === 'phone' ? (
            <View style={styles.form}>
              <Text style={type.label}>Mobile number</Text>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={(next) => {
                  setPhone(next);
                  setLocalError(null);
                }}
                keyboardType="phone-pad"
                autoComplete="tel"
                placeholder="+91 94310 12345"
                placeholderTextColor={colors.ink300}
                accessibilityLabel="Mobile number"
                maxLength={13}
              />
              <Button
                label="Send code"
                onPress={onSendCode}
                loading={requestOtp.isPending}
                disabled={!phoneValid}
                style={styles.cta}
              />
            </View>
          ) : (
            <View style={styles.form}>
              <Text style={type.label}>Code sent to {phone}</Text>
              <TextInput
                style={[styles.input, styles.otpInput]}
                value={otp}
                onChangeText={(next) => {
                  setOtp(next.replace(/\D/g, ''));
                  setLocalError(null);
                }}
                keyboardType="number-pad"
                autoComplete="sms-otp"
                placeholder="0000"
                placeholderTextColor={colors.ink300}
                accessibilityLabel="Verification code"
                maxLength={6}
              />
              <Button
                label="Verify and continue"
                onPress={onVerify}
                loading={verifyOtp.isPending}
                disabled={!otpValid}
                style={styles.cta}
              />
              <Button
                label="Use a different number"
                variant="ghost"
                size="sm"
                onPress={() => {
                  setStage('phone');
                  setOtp('');
                }}
                style={styles.secondary}
              />
            </View>
          )}

          {error ? <ErrorState error={error} /> : null}

          {demo ? (
            <View style={styles.demo}>
              <Pill label="Demo data" tone="warn" />
              <Text style={styles.demoHint}>
                Running on fixtures. Any account below signs in with the code 0000.
              </Text>
              {demo.accounts().map((account) => (
                <Pressable
                  key={account.phone}
                  accessibilityRole="button"
                  onPress={() => {
                    setPhone(account.phone);
                    setStage('phone');
                    setLocalError(null);
                  }}
                  style={({ pressed }) => [styles.account, pressed && styles.accountPressed]}
                >
                  <Text style={type.bodyStrong}>{account.label}</Text>
                  <Text style={styles.accountMeta}>
                    {account.phone} · {account.role}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { padding: spacing.xxl, paddingBottom: spacing.x6 },
  brand: { alignItems: 'center', marginTop: spacing.x5, marginBottom: spacing.x4 },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.brand600,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: colors.surface, fontSize: 30, fontWeight: weight.bold },
  wordmark: { ...type.display, fontSize: 30, marginTop: spacing.lg },
  tagline: { ...type.caption, marginTop: spacing.xs },
  form: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xxl,
    gap: spacing.md,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.ink200,
    borderRadius: radius.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    fontSize: fontSize.md,
    color: colors.ink900,
    backgroundColor: colors.surface,
  },
  otpInput: { letterSpacing: 8, textAlign: 'center', fontWeight: weight.bold },
  cta: { marginTop: spacing.lg },
  secondary: { marginTop: spacing.md },
  demo: { marginTop: spacing.x4, gap: spacing.md },
  demoHint: { ...type.caption, marginBottom: spacing.md },
  account: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.ink100,
  },
  accountPressed: { borderColor: colors.brand600, backgroundColor: colors.brand50 },
  accountMeta: { ...type.caption, marginTop: 2 },
});
