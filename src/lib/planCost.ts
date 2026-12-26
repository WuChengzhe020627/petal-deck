import { pageTokens, type WorkspacePlan, type PlanPage } from "./workspacePlan";
import { generationPath } from "./planFolders";

// USD per token / request. A missing price must never look like a free model.
export interface PlanPrice {
  input: number;
  output: number;
  request: number;
}

function rate(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return NaN;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n < 1000 ? n : NaN;
}

export async function fetchPlanPrice(model: string, signal: AbortSignal): Promise<PlanPrice | null> {
  try {
    // Public catalog only. No API key, prompt, Space name or query.
    const result = await fetch("https://openrouter.ai/api/v1/models", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      redirect: "error", credentials: "omit",
    });
    if (!result.ok) return null;
    const catalog = await result.json();
    const p = catalog.data?.find((item: {id?: string}) => item?.id === model)?.pricing;
    if (!p) return null;
    const price = { input: rate(p.prompt), output: rate(p.completion), request: rate(p.request ?? 0) };
    return Object.values(price).every(Number.isFinite) ? price : null;
  } catch {
    return null;
  }
}

// Reserve the maximum completion and a generous envelope for system prompts,
// the page's brief and a bounded set of excerpts. This is a preflight estimate,
// not a provider-side billing guarantee. Round each attempt up to a microdollar.
export function estimatePageMicros(page: PlanPage, price: PlanPrice) {
  const material = JSON.stringify([page.title, generationPath(page), page.brief]);
  const input = 5000 + new TextEncoder().encode(material).length;
  return Math.ceil(1e6 * (price.request + price.input * input + price.output * pageTokens(page.count)));
}

export function remainingMicros(plan: WorkspacePlan, price: PlanPrice) {
  return plan.pages.reduce((sum, p) => sum + (p.cards ? 0 : estimatePageMicros(p, price)), 0);
}
