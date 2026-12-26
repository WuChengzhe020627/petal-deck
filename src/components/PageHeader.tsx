import { useRef, useState, type DragEventHandler } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { FolderPlus, Plus, type LucideIcon } from "lucide-react";
import { useDismissMenu } from "@/hooks/useDismissMenu";
import { useI18n } from "@/i18n";
import { popoverMotion } from "@/lib/motion";
import type { PageTemplateId } from "@/types/workspace";
import type { PageNode } from "./pageOrder";
import { PetalTooltip } from "./ui/PetalTooltip";

const TEMPLATE_OPTIONS: Array<{
  id: PageTemplateId;
  titleKey:
    | "templates.blank"
    | "templates.architecture"
    | "templates.comparison"
    | "templates.research";
  descKey:
    | "templates.blankDesc"
    | "templates.architectureDesc"
    | "templates.comparisonDesc"
    | "templates.researchDesc";
}> = [
  { id: "blank", titleKey: "templates.blank", descKey: "templates.blankDesc" },
  {
    id: "architecture",
    titleKey: "templates.architecture",
    descKey: "templates.architectureDesc",
  },
  {
    id: "comparison",
    titleKey: "templates.comparison",
    descKey: "templates.comparisonDesc",
  },
  {
    id: "research",
    titleKey: "templates.research",
    descKey: "templates.researchDesc",
  },
];

export interface Creation {
  opener: HTMLButtonElement;
  kind: PageNode["kind"];
  parent?: PageNode;
}

interface Props {
  creation?: Creation & { session: number };
  onOpen: (creation?: Creation) => void;
  onCreate: (name: string, template: PageTemplateId) => void;
  rootTarget: boolean;
  onDragOver: DragEventHandler;
  onDragLeave: DragEventHandler;
  onDrop: DragEventHandler;
}

export function PageHeader({ creation, onOpen, onCreate, rootTarget, ...drop }: Props) {
  const { t } = useI18n();
  const header = useRef<HTMLDivElement>(null);
  useDismissMenu(!!creation, header, () => onOpen(), undefined, creation?.opener);
  const trigger = (kind: Creation["kind"], Icon: LucideIcon) => {
    const label = t(kind === "page" ? "sidebar.newPage" : "sidebar.newFolder");
    const open = kind === creation?.kind && !creation.parent;
    return <PetalTooltip label={label}>
      <button type="button" aria-expanded={open} aria-label={label}
        onClick={event => onOpen(open ? undefined : { kind, opener: event.currentTarget })}
        className="size-5 grid place-items-center rounded-full text-(--ink-secondary) hover:bg-white/80 hover:text-(--accent) aria-expanded:text-(--accent) transition-colors">
        <Icon className="size-3.5" strokeWidth={1.5} />
      </button>
    </PetalTooltip>;
  };
  return (
    <div ref={header} {...drop}
      className={`relative mb-1.5 flex items-center gap-1 px-3 rounded-full transition-colors ${rootTarget ? "bg-white text-(--accent)" : "text-(--ink-secondary)"}`}>
      <span className="mr-auto text-[12px] font-semibold">{t("sidebar.pages")}</span>
      {trigger("folder", FolderPlus)}
      {trigger("page", Plus)}
      <AnimatePresence>
        {creation && <CreateItem key={creation.session} {...creation} onCreate={onCreate} />}
      </AnimatePresence>
    </div>
  );
}

function CreateItem({ kind, parent, onCreate }: Creation & Pick<Props, "onCreate">) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const present = useIsPresent();
  const [name, setName] = useState("");
  const folder = kind === "folder";
  const label = t(folder ? "sidebar.folderName" : "sidebar.pageTitlePlaceholder");
  return (
    <motion.form
      {...popoverMotion(reduced)}
      inert={!present}
      aria-hidden={!present}
      style={{ transformOrigin: "top right" }}
      className="petal-popover petal-scroll absolute left-1 right-1 top-7 z-40 max-h-[calc(100vh-180px)] rounded-[16px] p-2 space-y-2"
      onSubmit={event => {
        event.preventDefault();
        if (present && (!folder || name.trim())) onCreate(name.trim() || t("canvas.untitledPage"), "blank");
      }}
    >
      {parent && <div className="truncate px-1 text-[12px] text-(--ink-secondary)">{parent.label}</div>}
      <input autoFocus type="text" aria-label={label} value={name}
        onChange={event => setName(event.target.value)}
        placeholder={label}
        onKeyDown={event => {
          if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
        }}
        className="petal-field w-full h-8 px-2.5 rounded-[9px] text-[12.5px]"
      />
      {folder ? (
        <button type="submit" disabled={!name.trim()}
          className="ml-auto block h-7 px-3 rounded-lg bg-(--accent) text-white text-[12px] font-medium hover:bg-(--accent-hover) disabled:opacity-40 transition-colors">
          {t("sidebar.createSpace")}
        </button>
      ) : <>
        <div className="petal-divider mx-1" />
        <div className="px-1 text-[11.5px] font-semibold text-(--ink-secondary)">{t("sidebar.chooseTemplate")}</div>
        <div className="space-y-0.5">
          {TEMPLATE_OPTIONS.map(tpl => (
            <button key={tpl.id} type="button" onClick={() => onCreate(name.trim() || t(tpl.titleKey), tpl.id)}
              className="w-full text-left px-2 py-1.5 rounded-[8px] hover:bg-(--accent-soft) transition-colors">
              <div className="text-[13px] font-medium text-(--ink-primary)">{t(tpl.titleKey)}</div>
              <div className="text-[11.5px] text-(--ink-secondary)">{t(tpl.descKey)}</div>
            </button>
          ))}
        </div>
      </>}
    </motion.form>
  );
}
