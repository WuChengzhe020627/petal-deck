export const railSizes = {
  left: { min: 196, max: 340, initial: 236 },
  right: { min: 300, max: 540, initial: 360 },
} as const;

export type RailSide = keyof typeof railSizes;

// Fractional CSS pixels are valid pointer coordinates, but AppConfig stores i32s.
export function railWidth(side: RailSide, value?: number) {
  const { min, max, initial } = railSizes[side];
  if (value === undefined || !Number.isFinite(value)) return initial;
  return Math.max(min, Math.min(max, Math.round(value)));
}
