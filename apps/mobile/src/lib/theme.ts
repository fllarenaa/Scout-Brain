import { useColorScheme } from "react-native";
import { dark, light, radius, spacing, touchTarget, typography, type ThemeColors } from "@scout/design-tokens";

export interface Theme {
  dark: boolean;
  c: ThemeColors;
  radius: typeof radius;
  space: typeof spacing;
  type: typeof typography.size;
  touch: number;
}

/** Shared design tokens, resolved for the current system appearance. */
export function useTheme(): Theme {
  const scheme = useColorScheme();
  const isDark = scheme === "dark";
  return { dark: isDark, c: isDark ? dark : light, radius, space: spacing, type: typography.size, touch: touchTarget };
}

export { typography };
