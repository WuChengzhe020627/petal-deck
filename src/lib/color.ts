import type { CardTint, HexColor, PresetTint } from "@/types/workspace";

// One value for the swatch, the custom editor, contrast and the rendered card.
export const cardTints: Record<PresetTint, HexColor> = {
  white: "#FFFFFF",
  rose: "#FFF7F9",
  sakura: "#FCE4EB",
  peony: "#F6CBD8",
  camellia: "#F2A7B5",
};

const surfaces: Record<Exclude<CardTint, HexColor>, HexColor> = {
  ...cardTints,
  cream: "#FFFBF5",
  lilac: "#F8F6FC",
  sage: "#F5FAF7",
};

export function cardSurface(value: CardTint): HexColor {
  if (isHexColor(value)) return value;
  return Object.hasOwn(surfaces, value) ? surfaces[value] : cardTints.white;
}

export function isHexColor(value: string): value is HexColor {
  return /^#[0-9a-f]{6}$/i.test(value);
}

// Use relative luminance so saturated blues and yellows get different ink.
export function cardInk(tint: CardTint) {
  const color = cardSurface(tint);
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
