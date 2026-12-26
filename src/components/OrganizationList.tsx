import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { motion, useIsPresent } from "framer-motion";
import { Search } from "lucide-react";
import { surfaceEasing, surfaceTransition } from "@/lib/motion";
import "./organization.css";

export function PageFilter({ label, query, onChange }: {
  label: string; query: string; onChange: (query: string) => void;
}) {
  return (
    <label className="org-filter plan-input petal-field">
      <Search className="size-3.5 shrink-0" strokeWidth={1.5} />
      <input type="text" autoComplete="off" aria-label={label} placeholder={label}
        value={query} onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Escape" && query && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.stopPropagation();
            e.preventDefault();
            onChange("");
          }
        }} />
    </label>
  );
}

// A filtered result can move by an entire viewport. Keep its entrance
// short and release focus and pointer targets as soon as a row leaves.
export function OrganizationRow({ children, index, reduced, className, ref }: {
  ref?: Ref<HTMLLIElement>;
  children: ReactNode; index: number; reduced: boolean; className?: string;
}) {
  const present = useIsPresent();
  const content = useRef<HTMLDivElement>(null);
  const previous = useRef(index);
  useLayoutEffect(() => {
    const dy = Math.sign(previous.current - index) * 5;
    previous.current = index;
    if (!dy || !present || reduced) return;
    const effect = content.current!.animate([{ translate: "0 " + dy + "px" }, { translate: "0 0" }],
      { duration: 210, easing: surfaceEasing, id: "filter-result" });
    return () => effect.cancel();
  }, [index, reduced, present]);
  return (
    <motion.li ref={ref} inert={!present} aria-hidden={!present}
      initial={reduced ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.1 } }}
      transition={reduced ? { duration: 0 } : surfaceTransition}>
      <div className={className} ref={content}>{children}</div>
    </motion.li>
  );
}
