export const DEFAULT_HEADER_COLOR = "#1E3A5F";

export function normalizeHeaderColor(value: unknown): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim().toUpperCase() : DEFAULT_HEADER_COLOR;
}

// White text on dark colors, dark text on light ones, so any color you pick stays readable.
export function headerTextColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.35 ? "#2E2420" : "#FFFFFF";
}
