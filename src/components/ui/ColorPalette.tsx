import {
  useLayoutEffect,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useI18n } from "@/i18n";
import { PetalTooltip } from "./PetalTooltip";
import "./ColorPalette.css";

interface ColorPaletteProps {
  value: string;
  onChange: (hex: string) => void;
  onValidityChange?: (valid: boolean) => void;
}

type HSV = { hue: number; saturation: number; brightness: number };

function rgbHex(channels: number[]) {
  return (
    "#" +
    channels
      .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function parseColor(input: string): string | null {
  const text = input.trim();
  const hex = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(text)?.[1];
  if (hex) {
    return (
      "#" + (hex.length === 3 ? hex.replace(/./g, "$&$&") : hex).toUpperCase()
    );
  }
  const rgb = /^rgb\(\s*(.*?)\s*\)$/i.exec(text)?.[1] ?? text;
  if (!/^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(rgb)) return null;
  const channels = rgb.split(",").map(Number);
  return channels.every((channel) => channel <= 255) ? rgbHex(channels) : null;
}

function fromHex(hex: string, previous?: HSV): HSV {
  const rgb = parseInt(hex.slice(1), 16);
  const [r, g, b] = [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  // Keep the chosen hue through greys, and the saturation through black.
  let hue = previous?.hue ?? 342;
  if (delta) {
    const sector =
      max === r
        ? (g - b) / delta
        : max === g
          ? (b - r) / delta + 2
          : (r - g) / delta + 4;
    hue = (sector * 60 + 360) % 360;
  }
  return {
    hue,
    saturation: max ? (delta / max) * 100 : (previous?.saturation ?? 0),
    brightness: (max / 255) * 100,
  };
}

function toHex({ hue, saturation, brightness }: HSV) {
  const sector = hue / 60;
  const max = (brightness / 100) * 255;
  const chroma = max * (saturation / 100);
  const min = max - chroma;
  const mid = min + chroma * (1 - Math.abs((sector % 2) - 1));
  const colors = [
    [max, mid, min],
    [mid, max, min],
    [min, max, mid],
    [min, mid, max],
    [mid, min, max],
    [max, min, mid],
  ];
  return rgbHex(colors[Math.floor(sector) % 6]);
}

function clamp(value: number, max = 1) {
  return Math.max(0, Math.min(value, max));
}

// Keep the ring visible at the edges without narrowing the selectable range.
function indicator(percent: number) {
  return `clamp(8px, ${percent}%, 100% - 8px)`;
}

export function ColorPalette({
  value,
  onChange,
  onValidityChange,
}: ColorPaletteProps) {
  const { t } = useI18n();
  const hex = parseColor(value) ?? "#FFFFFF";
  const [position, setPosition] = useState(() => fromHex(hex));
  const [draft, setDraft] = useState<string | null>(null);
  const valid = draft === null || !!parseColor(draft);
  // Retain subpixel precision while dragging. Only decode external changes.
  const hsv = toHex(position) === hex ? position : fromHex(hex, position);

  useLayoutEffect(() => {
    if (hsv === position) return;
    setPosition(hsv);
    setDraft(null);
    if (!valid) onValidityChange?.(true);
  }, [hsv, position, valid, onValidityChange]);

  const resetField = () => {
    if (!valid) onValidityChange?.(true);
    setDraft(null);
  };

  const pick = (next: HSV) => {
    resetField();
    setPosition(next);
    onChange(toHex(next));
  };

  const drag = (hue: boolean) => {
    const move = (event: PointerEvent<HTMLDivElement>) => {
      const element = event.currentTarget;
      if (!element.hasPointerCapture(event.pointerId)) return;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = clamp((event.clientX - rect.left) / rect.width);
      const y = clamp((event.clientY - rect.top) / rect.height);
      pick(
        hue
          ? { ...hsv, hue: x * 360 }
          : { ...hsv, saturation: x * 100, brightness: (1 - y) * 100 },
      );
    };
    return {
      onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget
          .querySelector<HTMLElement>('[role="slider"]')
          ?.focus({ preventScroll: true });
        move(event);
      },
      onPointerMove: move,
    };
  };

  const axis = (channel: keyof HSV) => {
    const hue = channel === "hue";
    const max = hue ? 360 : 100;
    const now = Math.round(hsv[channel]);
    return {
      role: "slider",
      tabIndex: 0,
      "aria-label": t(`palette.${channel}`),
      "aria-valuemin": 0,
      "aria-valuemax": max,
      "aria-valuenow": now,
      "aria-valuetext": hue ? `${now}°` : `${now}%`,
      onKeyDown: (event: KeyboardEvent<HTMLSpanElement>) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        const { key } = event;
        let target = channel;
        const step = event.shiftKey ? 10 : 1;
        let next: number;
        if (key === "Home") next = 0;
        else if (key === "End") next = max;
        else if (key === "PageUp" || key === "PageDown") {
          next = now + (key === "PageUp" ? 10 : -10);
        } else if (key === "ArrowRight" || key === "ArrowLeft") {
          if (!hue) target = "saturation";
          next =
            Math.round(hsv[target]) + (key === "ArrowRight" ? step : -step);
        } else if (key === "ArrowUp" || key === "ArrowDown") {
          if (!hue) target = "brightness";
          next = Math.round(hsv[target]) + (key === "ArrowUp" ? step : -step);
        } else return;
        event.preventDefault();
        event.stopPropagation();
        pick({ ...hsv, [target]: clamp(next, max) });
      },
    };
  };

  const left = indicator(hsv.saturation);
  const top = indicator(100 - hsv.brightness);
  const pureHue = `hsl(${hsv.hue} 100% 50%)`;
  return (
    <div className="bento-no-drag grid min-w-0 w-full gap-1.5">
      <div
        className="petal-color-plane"
        style={{ backgroundColor: pureHue }}
        {...drag(false)}
      >
        <span
          {...axis("saturation")}
          className="absolute inset-x-0 h-px"
          style={{ top }}
        />
        <span
          {...axis("brightness")}
          aria-orientation="vertical"
          className="absolute inset-y-0 w-px"
          style={{ left }}
        />
        <span
          aria-hidden="true"
          className="petal-color-thumb"
          style={{ left, top, backgroundColor: hex }}
        />
      </div>
      <div className="petal-color-hue" {...drag(true)}>
        <span {...axis("hue")} className="absolute inset-0 rounded-full" />
        <span
          aria-hidden="true"
          className="petal-color-thumb"
          style={{
            left: indicator(hsv.hue / 3.6),
            top: "50%",
            backgroundColor: pureHue,
          }}
        />
      </div>
      <label
        className="petal-field flex gap-2 items-center h-7 min-w-0 rounded-[8px] px-2"
        style={valid ? undefined : { borderColor: "var(--danger)" }}
      >
        <PetalTooltip label={t(valid ? "palette.hex" : "palette.invalidHex")}>
          <span
            aria-hidden="true"
            className="size-4 rounded-[5px] border border-black/10"
            style={{ backgroundColor: hex }}
          />
        </PetalTooltip>
        <input
          type="text"
          spellCheck={false}
          autoComplete="off"
          aria-label={t("palette.hex")}
          aria-invalid={!valid}
          aria-description={valid ? undefined : t("palette.invalidHex")}
          value={draft ?? hex}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            const text = event.target.value;
            const color = parseColor(text);
            setDraft(text);
            if (valid !== !!color) onValidityChange?.(!!color);
            if (color) {
              setPosition(fromHex(color, hsv));
              onChange(color);
            }
          }}
          onBlur={() => {
            if (valid) resetField();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Escape" && !valid) {
              event.preventDefault();
              event.stopPropagation();
              resetField();
            } else if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              if (valid) event.currentTarget.blur();
              else event.currentTarget.select();
            }
          }}
          className="min-w-0 flex-1 text-[12px] tabular-nums text-(--ink-primary) bg-transparent outline-none"
        />
      </label>
    </div>
  );
}
