import { useState } from "react";
import { Info } from "lucide-react";
import { useI18n } from "@/i18n";
import type { MetricCardData } from "@/types/workspace";
import { CardAction, CardField, matchesFind, type CardProps } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";

export function MetricCard({ data, editMode, onChange, findQuery }: CardProps<MetricCardData>) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const [expanded, setExpanded] = useState(false);
  const found = matchesFind(data.citation, findQuery);
  const styles = {
    label: "text-[13px] font-medium text-(--ink-body)",
    value:
      "text-[clamp(24px,13cqw,50px)] font-[570] leading-[1.15] tracking-[-0.045em] tabular-nums text-(--ink-primary)",
    caption: "text-[12px] leading-relaxed text-(--ink-secondary)",
    citation: "text-[11.5px] text-(--ink-muted)",
  };

  return (
    <div ref={surface} className="h-full petal-scroll pr-0.5">
      <div className="min-h-full py-1 flex flex-col justify-center gap-1.5 [overflow-wrap:anywhere] select-text">
        {editMode ? (
          (["label", "value", "caption", "citation"] as const).map((field) => (
            <CardField
              key={field}
              label={t(`metricCard.${field}`)}
              value={data[field]}
              className={styles[field]}
              onChange={(value) => onChange({ ...data, [field]: value })}
            />
          ))
        ) : (
          <>
            {(data.label || data.citation) && (
              <div className="flex items-center gap-1">
                <span className={styles.label}>{data.label}</span>
                {data.citation && !found && (
                  <CardAction
                    icon={Info}
                    label={data.citation}
                    side="top"
                    aria-expanded={expanded}
                    onClick={() => setExpanded(!expanded)}
                  />
                )}
              </div>
            )}
            <div className={styles.value}>{data.value || <span data-find-ignore>—</span>}</div>
            {data.caption && <div className={styles.caption}>{data.caption}</div>}
            {found ? (
              <div className={styles.citation}>{data.citation}</div>
            ) : (
              data.citation && (
                <EditTools open={expanded}>
                  <div className={styles.citation}>{data.citation}</div>
                </EditTools>
              )
            )}
          </>
        )}
      </div>
    </div>
  );
}
