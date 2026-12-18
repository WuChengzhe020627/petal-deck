import type { HexColor } from "@/types/workspace";

export function isHexColor(value: string): value is HexColor {
  return /^#[0-9a-f]{6}$/i.test(value);
}

// Use relative luminance so saturated blues and yellows get different ink.
export function cardInk(color: string) {
  if (!isHexColor(color)) return;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(color.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const lightness = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lightness < 0.179) return "light";
  if (lightness < 0.34) return "black";
  if (lightness < 0.8) return "deep";
}
