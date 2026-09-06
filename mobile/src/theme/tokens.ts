/**
 * Design tokens, ported 1:1 from mockup/styles.css `:root`.
 *
 * Nothing in the app should write a raw colour, radius or type size. If a value
 * is missing here, add it here and in styles.css in the same commit — the
 * mockup is the visual spec and the two must not drift.
 */

export const colors = {
  // Brand: Sawaari green, taken from the green-and-yellow autos.
  brand900: '#063A2A',
  brand800: '#08503A',
  brand700: '#0A5C42',
  brand600: '#0C6B4E', // primary
  brand500: '#12855F',
  brand300: '#7FC9AB',
  brand100: '#D6EFE5',
  brand50: '#EDF8F3',

  // Accent: auto-rickshaw amber. Money, OTP, surge.
  accent700: '#A86200',
  accent600: '#D98305',
  accent500: '#F2A007',
  accent100: '#FDEFD3',
  accent50: '#FEF7E8',

  // Neutrals, with a slight green cast so they sit with the brand.
  ink900: '#10201B',
  ink800: '#1C302A',
  ink700: '#33453E',
  ink600: '#4E615A',
  ink500: '#6B7C75',
  ink400: '#93A29C',
  ink300: '#BFC9C5',
  ink200: '#DCE3E0',
  ink100: '#EDF1EF',

  canvas: '#F4F7F5',
  surface: '#FFFFFF',
  overlay: 'rgba(16, 32, 27, 0.55)',

  success: '#1B9C6B',
  successBg: '#E4F6EE',
  warning: '#E0930A',
  warningBg: '#FDF1DC',
  danger: '#D64545',
  dangerBg: '#FDEAEA',
  info: '#2F6FED',
  infoBg: '#E8EFFD',

  // Map surface, drawn rather than tiled.
  mapLand: '#E9F1EC',
  mapLandAlt: '#DFE8E3',
  mapRoad: '#FFFFFF',
  mapWater: '#CFE2EF',
} as const;

export const fontSize = {
  xs: 11,
  sm: 13,
  base: 15,
  md: 17,
  lg: 20,
  xl: 24,
  xxl: 30,
  xxxl: 36,
} as const;

export const lineHeight = {
  xs: 16,
  sm: 18,
  base: 22,
  md: 24,
  lg: 26,
  xl: 30,
  xxl: 36,
  xxxl: 42,
} as const;

/**
 * React Native has no font-weight tokens, so weights are named here and always
 * used as `fontWeight: weight.bold` rather than a bare '700'.
 */
export const weight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
} as const;

export const spacing = {
  xs: 2,
  sm: 4,
  md: 8,
  lg: 12,
  xl: 16,
  xxl: 20,
  xxxl: 24,
  x4: 32,
  x5: 40,
  x6: 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;

/**
 * iOS reads the shadow* properties; Android reads elevation. Both are set so a
 * card looks the same on either platform.
 */
export const shadow = {
  card: {
    shadowColor: '#10201B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 2,
  },
  raised: {
    shadowColor: '#10201B',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 6,
  },
  sheet: {
    shadowColor: '#10201B',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 12,
  },
} as const;

export const theme = { colors, fontSize, lineHeight, weight, spacing, radius, shadow } as const;

export type Theme = typeof theme;
export type ColorToken = keyof typeof colors;
