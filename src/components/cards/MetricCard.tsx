import { useEffect, useState } from "react";
import { Info, Pencil } from "lucide-react";
import { useI18n } from "@/i18n";
import type { MetricCardData } from "@/types/workspace";
import { CardAction, InlineField, matchesFind, type CardProps } from "./CardFields";
import { EditTools, useEditSurface } from "./EditTools";

export function MetricCard({ data, editMode, onChange, findQuery }: CardProps<MetricCardData>) {
  const { t } = useI18n();
  const surface = useEditSurface(editMode);
  const [expanded, setExpanded] = useState(false);
  const [details, setDetails] = useState(false);
  useEffect(() => {
    if (!editMode) setDetails(false);
  }, [editMode]);
  const full = editMode && (details || (!data.label && !data.caption && !data.value && !data.citation));
  const found = matchesFind(data.citation, findQuery);
  const styles = {
    label: "text-[13px] font-medium text-(--ink-body)",
    value:
      "text-[clamp(24px,13cqw,50px)] font-[570] leading-[1.15] tracking-[-0.045em] tabular-nums text-(--ink-primary)",
    caption: "text-[12px] leading-relaxed text-(--ink-secondary)",
    citation: "text-[11.5px] text-(--ink-muted)",
  };

  function field(name: keyof MetricCardData) {
    return (
      <InlineField
        label={t(`metricCard.${name}`)}
        editMode={editMode}
        value={data[name]}
        className={styles[name]}
        onChange={(value) => {
          if (full || !value) setDetails(true);
          onChange({ ...data, [name]: value });
        }}
      />
    );
  }

  return (
    <div ref={surface} className="h-full petal-scroll pr-0.5">
      <div className="min-h-full py-1 flex flex-col justify-center gap-1.5 [overflow-wrap:anywhere] select-text">
        {(data.label || data.citation || full) && (
          <div className="flex items-center gap-1">
            {(data.label || full) && field("label")}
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
        {data.value || editMode ? (
          field("value")
        ) : (
          <div className={styles.value} data-find-ignore>
            —
          </div>
        )}
        {(data.caption || full) && field("caption")}
        {found ? (
          field("citation")
        ) : (
          <EditTools open={(expanded && !!data.citation) || full}>{field("citation")}</EditTools>
        )}
      </div>
      {editMode && (!data.label || !data.caption || !data.citation || details) && (
        <div className="absolute left-0 top-11">
          <CardAction
            icon={Pencil}
            label={t(full ? "listCard.hideDetail" : "listCard.showDetail")}
            aria-expanded={full}
            onClick={() => setDetails(!full)}
          />
        </div>
      )}
    </div>
  );
}
