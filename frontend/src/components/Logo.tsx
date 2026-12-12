import { useTheme } from "../theme/ThemeProvider";

type LogoTone = "navy" | "white" | "auto";

/**
 * The Aviva logo (cut from images/Aviva logo.jpg, transparent background).
 * tone="navy"  – for yellow or light backgrounds (splash, login header)
 * tone="white" – for dark backgrounds
 * tone="auto"  – follows light/dark mode
 */
export function Logo({ height = 32, tone = "auto" }: { height?: number; tone?: LogoTone }) {
  const { theme } = useTheme();
  const useWhite = tone === "white" || (tone === "auto" && theme === "dark");

  return (
    <img
      src={useWhite ? "/brand/aviva-logo-white.png" : "/brand/aviva-logo.png"}
      alt="Aviva"
      height={height}
      style={{ display: "block", width: "auto" }}
    />
  );
}
