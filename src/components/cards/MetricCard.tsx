import { useState } from "react";
import { Info } from "lucide-react";
import { useI18n } from "@/i18n";
import type { MetricCardData, MetricFields } from "@/types/workspace";
import { CardAction, InlineField, matchesFind, type CardProps } from "./CardFields";
import { EditTools } from "./EditTools";
import { TileList } from "./TileList";

const blank: MetricFields = { label: "", value: "", caption: "", citation: "" };
const styles = {
  label: "text-[13px] font-medium text-(--ink-body) flex-1 min-w-0",
  value: "text-[clamp(24px,13cqw,50px)] font-[570] leading-[1.15] tracking-[-0.045em] tabular-nums text-(--ink-primary)",
  caption: "text-[12px] leading-relaxed text-(--ink-secondary)",
  citation: "text-[11.5px] text-(--ink-muted)",
};

export function MetricCard(props: CardProps<MetricCardData>) {
  const { t } = useI18n();
  return (
    <TileList<MetricFields>
      {...props}
      blank={blank}
      addLabel={t("metricCard.add")}
      insertLabel={t("metricCard.insert")}
      removeLabel={t("metricCard.remove")}
      fallback={<div className={`h-full flex items-center ${styles.value}`} data-find-ignore>—</div>}
    >
      {(entry, full, patch) => (
        <Metric
          data={entry}
          editMode={props.editMode}
          findQuery={props.findQuery}
          full={full}
          patch={patch}
        />
      )}
    </TileList>
  );
}

function Metric({ data, editMode, findQuery, full, patch }: {
  data: MetricFields;
  editMode: boolean;
  findQuery?: string;
  full: boolean;
  patch: (field: keyof MetricFields, value: string) => void;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const found = matchesFind(data.citation, findQuery);
  function field(name: keyof MetricFields) {
    return (
      <InlineField
        label={t(`metricCard.${name}`)}
        editMode={editMode}
        value={data[name]}
        className={styles[name]}
        onChange={(value) => {
          if (name === "citation") setExpanded(!!value);
          patch(name, value);
        }}
      />
    );
  }

  return (
    <div>
      <EditTools open={!!data.label || !!data.citation || full}>
        <div className="flex items-center gap-1 pb-1.5">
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
      </EditTools>
      {data.value || full ? field("value") : (
        <div className={styles.value} data-find-ignore>—</div>
      )}
      <EditTools open={!!data.caption || full}>
        <div className="pt-1.5">{field("caption")}</div>
      </EditTools>
      {found ? <div className="pt-1.5">{field("citation")}</div> : (
        <EditTools open={data.citation ? expanded : full}><div className="pt-1.5">{field("citation")}</div></EditTools>
      )}
    </div>
  );
}
