/**
 * Color token constants for 008-design-system-ui
 *
 * Source of truth for color values. These match the @theme block in globals.css.
 * Use CSS custom properties (var(--color-*)) in component styles.
 * These constants are for JS contexts only (e.g., canvas drawing, test assertions).
 *
 * See data-model.md Entity 1 for usage rules per token.
 */

export const COLOR_TOKENS = {
  // 60% Dominant: Dark Neutrals
  canvasBase: '#0A0D14',
  canvasSurface: '#121622',
  canvasSurfaceElevated: '#1A2030',
  borderSubtle: '#1F2738',

  // Text
  textPrimary: '#F4F5F7',
  textSecondary: '#C4C7D4',
  textMuted: '#8E94A8',

  // 30% Brand Identity: Violet / Purple / Magenta
  brandViolet: '#7C3AED',
  brandPurple: '#9333EA',
  brandMagenta: '#C026D3',
  brandGlow: 'rgba(147, 51, 234, 0.20)',
  brandBorder: 'rgba(124, 58, 237, 0.40)',

  // 10% Primary Action: CTA Red
  ctaRed: '#E11D48',
  ctaRedHover: '#BE123C',
  ctaRedActive: '#9F1239',
  ctaRedGlow: 'rgba(225, 29, 72, 0.35)',

  // Semantic Status (non-CTA)
  statusError: '#F43F5E',
  statusErrorBg: 'rgba(244, 63, 94, 0.12)',
  statusWarning: '#F59E0B',
  statusWarningBg: 'rgba(245, 158, 11, 0.12)',
  statusSuccess: '#10B981',
  statusSuccessBg: 'rgba(16, 185, 129, 0.12)',
  statusInfo: '#0EA5E9',
  statusInfoBg: 'rgba(14, 165, 233, 0.12)',
} as const;

export type ColorTokenKey = keyof typeof COLOR_TOKENS;

/**
 * Brand accent colors that MUST NOT be used as normal-size text on dark surfaces.
 * See FR-009 and research.md Decision 7.
 */
export const ACCENT_COLORS_NO_NORMAL_TEXT: ColorTokenKey[] = [
  'brandViolet',
  'brandPurple',
  'brandMagenta',
];
