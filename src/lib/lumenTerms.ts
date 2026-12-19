import stopWords from "./lumenStopWords.json";

const stop = new Set(stopWords);
const cjk = /([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\u{20000}-\u{323af}]+)/u;

function sample(set: Set<string>, limit: number) {
  const terms = [...set];
  if (terms.length <= limit) return terms;
  return Array.from({ length: limit }, (_, i) => terms[Math.floor((i * (terms.length - 1)) / (limit - 1))]);
}

// Match rag.rs. Keep Latin words intact and split unspaced CJK runs into
// trigrams and pairs. Separate budgets preserve short subjects and late terms.
export function lumenTerms(query: string) {
  const folded = [...query.trim()].slice(0, 2048).join("").toLowerCase();
  const long = new Set<string>();
  const short = new Set<string>();
  function add(chars: string[]) {
    const term = chars.join("");
    if (term !== folded && stop.has(term)) return;
    (chars.length < 3 ? short : long).add(term);
  }
  for (const word of folded.match(/[\p{L}\p{N}]+/gu) ?? []) {
    for (const run of word.split(cjk)) {
      if (!run) continue;
      const chars = [...run];
      if (cjk.test(run) && chars.length >= 3) {
        for (const n of [3, 2]) {
          for (let i = 0; i <= chars.length - n; i++) add(chars.slice(i, i + n));
        }
      } else add(chars.slice(0, 64));
    }
  }
  return [...sample(long, 40), ...sample(short, 12)];
}
