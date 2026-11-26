// Mirror of @theme values for use in JS contexts (e.g., recharts, canvas)
export const COLOR_TOKENS = {
  bgBase:         '#F8F7FB',
  bgElevated:     '#FFFFFF',
  accentViolet:   '#6D28D9',
  accentMagenta:  '#6D28D9',
  textPrimary:    '#1E1B2E',
  textSecondary:  '#55516B',
  success:        '#046C4E',
  warning:        '#9A4A06',
  error:          '#B91C1C',
} as const;

export type ColorToken = keyof typeof COLOR_TOKENS;
