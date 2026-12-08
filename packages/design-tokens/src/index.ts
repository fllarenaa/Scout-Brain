/**
 * Scout Brain design language — shared by web (CSS variables), desktop (same web build)
 * and mobile (React Native StyleSheet). Change a value here and every platform follows.
 *
 * Direction: quiet, premium, ink-on-paper. One accent (Scout indigo), generous whitespace,
 * hairline borders instead of shadows, a single typeface family.
 */

export const palette = {
  ink: {
    950: "#0B0D12",
    900: "#12151C",
    800: "#1B1F29",
    700: "#272C38",
    600: "#3A4050",
    500: "#5A6172",
    400: "#838A9A",
    300: "#AEB3BF",
    200: "#D5D8DF",
    100: "#E9EBEF",
    50: "#F5F6F8",
    0: "#FFFFFF",
  },
  accent: {
    700: "#3440C9",
    600: "#4352E8",
    500: "#5B6CFF",
    400: "#8090FF",
    100: "#E7EAFF",
    50: "#F3F4FF",
  },
  success: "#16A37F",
  warning: "#D9822B",
  danger: "#D64B6A",
} as const;

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceRaised: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  success: string;
  warning: string;
  danger: string;
}

export const light: ThemeColors = {
  background: palette.ink[50],
  surface: palette.ink[0],
  surfaceRaised: palette.ink[0],
  border: palette.ink[100],
  borderStrong: palette.ink[200],
  text: palette.ink[950],
  textMuted: palette.ink[500],
  textSubtle: palette.ink[400],
  accent: palette.accent[600],
  accentText: palette.ink[0],
  accentSoft: palette.accent[50],
  success: palette.success,
  warning: palette.warning,
  danger: palette.danger,
};

export const dark: ThemeColors = {
  background: palette.ink[950],
  surface: palette.ink[900],
  surfaceRaised: palette.ink[800],
  border: palette.ink[800],
  borderStrong: palette.ink[700],
  text: palette.ink[50],
  textMuted: palette.ink[400],
  textSubtle: palette.ink[500],
  accent: palette.accent[500],
  accentText: palette.ink[0],
  accentSoft: "#1A1F3D",
  success: "#2BC79B",
  warning: "#F0A050",
  danger: "#EE6B89",
};

export const typography = {
  /** Web uses Inter via CSS; mobile uses the platform's system font, which shares Inter's proportions. */
  fontFamily: {
    sans: '"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  },
  size: { xs: 12, sm: 13, base: 15, md: 17, lg: 20, xl: 24, "2xl": 30, "3xl": 36 },
  weight: { regular: "400", medium: "500", semibold: "600", bold: "700" },
  lineHeight: { tight: 1.2, snug: 1.35, normal: 1.55 },
  tracking: { tight: -0.4, normal: 0 },
} as const;

export const spacing = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;
export const radius = { sm: 6, md: 10, lg: 14, xl: 20, full: 999 } as const;
export const motion = { fast: 120, base: 180, slow: 260, easing: "cubic-bezier(0.2, 0, 0, 1)" } as const;
/** Minimum touch target on mobile (Apple HIG 44pt, Material 48dp). */
export const touchTarget = 48;

export const brand = {
  name: "Scout Brain",
  tagline: "Your knowledge, everywhere.",
  /** Compass mark (a scout's instrument) used for app icons and the in-app logo. 24×24 viewBox, even-odd fill. */
  markPath: "M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20Zm0 2.2a7.8 7.8 0 1 1 0 15.6a7.8 7.8 0 0 1 0-15.6ZM16.2 7.8l-2.7 5.7l-5.7 2.7l2.7-5.7Z",
} as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** CSS custom properties for a theme, e.g. `--sb-text-muted: #5A6172`. */
export function cssVariables(theme: ThemeColors): string {
  return Object.entries(theme)
    .map(([k, v]) => `--sb-${kebab(k)}: ${v};`)
    .join("\n  ");
}

/** Full stylesheet (light + dark) for injection into web/desktop. */
export function themeCss(): string {
  return `:root {\n  ${cssVariables(light)}\n  --sb-radius-sm: ${radius.sm}px;\n  --sb-radius-md: ${radius.md}px;\n  --sb-radius-lg: ${radius.lg}px;\n  --sb-font-sans: ${typography.fontFamily.sans};\n  --sb-font-mono: ${typography.fontFamily.mono};\n}\n.dark {\n  ${cssVariables(dark)}\n}\n`;
}
