import { PetalPopover } from "@/components/ui/PetalPopover";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { Palette, Pipette } from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { cardSurface, cardTints, isHexColor } from "@/lib/color";
import type { CardTint, PresetTint } from "@/types/workspace";
import { ColorPalette } from "./ColorPalette";
import { PetalTooltip } from "./PetalTooltip";

const TINT_OPTIONS = Object.keys(cardTints) as PresetTint[];

interface CardTintPickerProps {
  value: CardTint;
  label?: string;
  onPreview: (color: CardTint | null) => void;
  onChange: (color: CardTint) => void;
}

export function CardTintPicker({
  value,
  label,
  onPreview,
  onChange,
}: CardTintPickerProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState("#FFFFFF");
  const [valid, setValid] = useState(true);

  const customValue = !Object.hasOwn(cardTints, value);

  function close() {
    setOpen(false);
    onPreview(null);
  }
  useDismissMenu(open, root, close, panel);

  // A card can be narrower or shorter than the picker. Keep the popover
  // outside its clipping boundary, anchored to the palette button.
  useLayoutEffect(() => {
    const button = root.current;
    const menu = panel.current;
    if (!open || !button || !menu) return;
    function align() {
      if (!button || !menu) return;
      const rect = button.getBoundingClientRect();
      const width = menu.offsetWidth;
      // Reserve room for the expanded picker so the swatches stay under the pointer.
      const above = rect.bottom + 250 > window.innerHeight;
      menu.dataset.side = above ? "above" : "below";
      menu.style.top = above ? "auto" : `${Math.max(8, rect.bottom + 8)}px`;
      menu.style.bottom = above ? `${Math.max(8, innerHeight - rect.top + 8)}px` : "auto";
      menu.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, rect.left + 12 - width / 2))}px`;
      menu.style.transformOrigin = above ? "bottom center" : "top center";
    }
    align();
    window.addEventListener("resize", align);
    window.addEventListener("scroll", align, true);
    return () => {
      window.removeEventListener("resize", align);
      window.removeEventListener("scroll", align, true);
    };
  }, [open]);

  function apply(tint: CardTint) {
    if (tint !== value) onChange(tint);
    close();
  }

  return (
    <div ref={root} className="flex">
      <PetalTooltip label={label ?? t("cardActions.tint")}>
        <button
          type="button"
          aria-label={label ?? t("cardActions.tint")}
          aria-expanded={open}
          onClick={() => {
            if (open) return close();
            setCustom(false);
            setDraft(cardSurface(value));
            setValid(true);
            setOpen(true);
          }}
          className="size-6 rounded-full grid place-items-center text-(--ink-secondary) hover:bg-[#FBECF0] hover:text-(--ink-primary) transition-colors"
        >
          <Palette className="size-3.5" strokeWidth={1.6} />
        </button>
      </PetalTooltip>
      {createPortal(
        <AnimatePresence>
          {open && (
            <PetalPopover
              ref={panel}
              className="group/tint fixed z-40 flex flex-col data-[side=above]:flex-col-reverse w-[206px] p-2.5 rounded-[16px] bg-white border border-(--card-border) shadow-(--shadow-popover)"
            >
              <div className="flex items-center justify-between">
                {TINT_OPTIONS.map((opt) => (
                  <PetalTooltip key={opt} label={t(`tints.${opt}`)}>
                    <button
                      type="button"
                      onClick={() => apply(opt)}
                      aria-label={t(`tints.${opt}`)}
                      aria-pressed={!custom && value === opt}
                      style={{ backgroundColor: cardTints[opt] }}
                      className="size-[22px] rounded-full border border-[#60253B]/15 transition-transform hover:scale-110 aria-pressed:border-(--accent) aria-pressed:ring-1 aria-pressed:ring-offset-2 aria-pressed:ring-(--accent)"
                    />
                  </PetalTooltip>
                ))}
                <PetalTooltip label={t("palette.custom")}>
                  <button
                    type="button"
                    aria-expanded={custom}
                    aria-label={t("palette.custom")}
                    aria-pressed={custom || customValue}
                    onClick={() => {
                      setCustom(!custom);
                      setValid(true);
                      onPreview(null);
                      setDraft(cardSurface(value));
                    }}
                    className="size-5 grid place-items-center rounded-full border border-black/10 text-(--ink-secondary) hover:scale-105 hover:text-(--accent) transition-transform aria-pressed:ring-2 aria-pressed:ring-offset-1 aria-pressed:ring-(--accent)/60"
                    style={{
                      background: custom
                        ? draft
                        : customValue
                          ? cardSurface(value)
                          : undefined,
                    }}
                  >
                    {!custom && !customValue && (
                      <Pipette className="size-3" strokeWidth={1.5} />
                    )}
                  </button>
                </PetalTooltip>
              </div>
              <div inert={!custom}>
                <AnimatePresence initial={false}>
                  {custom && (
                    <motion.div
                      className="overflow-hidden"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{
                        duration: reduced ? 0 : 0.19,
                        ease: [0.25, 0.72, 0.28, 1],
                      }}
                    >
                      <div className="group-data-[side=below]/tint:pt-3 group-data-[side=above]/tint:pb-3">
                        <ColorPalette
                          value={draft}
                          onValidityChange={setValid}
                          onChange={(hex) => {
                            if (!isHexColor(hex)) return;
                            setDraft(hex);
                            onPreview(hex);
                          }}
                        />
                        <div className="flex justify-end items-center gap-1 mt-2 text-[11.5px] font-medium">
                          <button
                            type="button"
                            onClick={close}
                            className="rounded-full h-6 px-2.5 hover:bg-(--accent-soft) text-(--ink-secondary)"
                          >
                            {t("settings.cancel")}
                          </button>
                          <button
                            type="button"
                            disabled={!valid}
                            onClick={() => isHexColor(draft) && apply(draft)}
                            className="rounded-full h-6 px-3 bg-(--accent) hover:bg-(--accent-hover) disabled:opacity-40 text-white"
                          >
                            {t("palette.apply")}
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </PetalPopover>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
