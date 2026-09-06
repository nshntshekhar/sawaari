import type { TextStyle } from 'react-native';
import { colors, fontSize, lineHeight, weight } from './tokens';

/**
 * The type scale as it appears in the mockup, so a screen asks for
 * `type.title` rather than assembling size, weight and colour itself.
 */
export const type = {
  display: {
    fontSize: fontSize.xxxl,
    lineHeight: lineHeight.xxxl,
    fontWeight: weight.extrabold,
    color: colors.ink900,
    letterSpacing: -1,
  },
  money: {
    fontSize: fontSize.xxl,
    lineHeight: lineHeight.xxl,
    fontWeight: weight.extrabold,
    color: colors.ink900,
    letterSpacing: -0.8,
  },
  title: {
    fontSize: fontSize.lg,
    lineHeight: lineHeight.lg,
    fontWeight: weight.bold,
    color: colors.ink900,
    letterSpacing: -0.4,
  },
  heading: {
    fontSize: fontSize.md,
    lineHeight: lineHeight.md,
    fontWeight: weight.bold,
    color: colors.ink900,
    letterSpacing: -0.2,
  },
  body: {
    fontSize: fontSize.base,
    lineHeight: lineHeight.base,
    fontWeight: weight.regular,
    color: colors.ink800,
  },
  bodyStrong: {
    fontSize: fontSize.base,
    lineHeight: lineHeight.base,
    fontWeight: weight.semibold,
    color: colors.ink900,
  },
  caption: {
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    fontWeight: weight.regular,
    color: colors.ink500,
  },
  captionStrong: {
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    fontWeight: weight.semibold,
    color: colors.ink700,
  },
  label: {
    fontSize: fontSize.xs,
    lineHeight: lineHeight.xs,
    fontWeight: weight.bold,
    color: colors.ink400,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
} satisfies Record<string, TextStyle>;

export type TypeToken = keyof typeof type;
