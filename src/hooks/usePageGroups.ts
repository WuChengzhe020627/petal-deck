import { useEffect, useMemo, useRef, useState } from "react";
import { cachedPageGroups, type PageGroups } from "@/lib/pageGroups";
import type { OrganizationInput } from "@/lib/pageOrganization";
import type { SaveQueue } from "@/lib/saveQueue";
import type { CardRecord } from "@/types/workspace";

interface Request {
  spaceId: string;
  model: string;
  pages: OrganizationInput["pages"];
  cards: CardRecord[];
  indexVersion: number;
}

// A number always indexes the exact ordered selection that produced it.
// Changing that selection hides the result synchronously, before the next
// effect starts. Filter text and paging through results do not re-run the job.
export function usePageGroups(spaceId: string, model: string | undefined, pages: Request["pages"],
  cards: CardRecord[], indexVersion: number, saves: SaveQueue) {
  const request = useMemo(() => model && pages.length >= 2
    ? { spaceId, model, pages, cards, indexVersion } : undefined,
    [model, pages, cards, spaceId, indexVersion]);
  const [result, setResult] = useState<{ request: Request; data?: PageGroups }>();
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    if (!request) return;
    let expired = false;
    const timer = window.setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (expired) return;
        try {
          await saves.flush();
          if (expired) return;
          const data = await cachedPageGroups(request.spaceId, request.model, request.pages);
          if (!expired) setResult({ request, data });
        } catch {
          if (!expired) setResult({ request });
        }
      });
    }, 160);
    return () => {
      expired = true;
      clearTimeout(timer);
    };
  }, [request, saves]);
  const current = request && result?.request === request ? result : undefined;
  const data = current?.data;
  const byId = useMemo(() => {
    const map = new Map<string, number>();
    data?.groups.forEach((group, i) => group.forEach(n => map.set(pages[n - 1].id, i + 1)));
    return map;
  }, [data, pages]);
  return { pending: !!request && !current, failed: !!current && !data, data, byId };
}
