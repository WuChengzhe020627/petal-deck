import stopWords from "./lumenStopWords.json";

const stop = new Set(stopWords);

// An empty keyword result is not consent to send other cards. Only recognize
// whole requests. In a follow-up, "summarize" may refer to the previous answer.
export function asksForPageOverview(input: string, followUp: boolean) {
  if (input.length > 160 || input.includes("@")) return false;
  const text = input.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?。！？]+$/, "");
  const zh = text.replace(/ /g, "").replace(/^(?:请你?|麻烦你?)?(?:帮我|给我|为我)?/, "");
  const page = /(?:当前页(?:面)?|本页(?:面)?|这(?:一|个)?页(?:面)?|整个页面|全页)(?:上|中|里)?(?:的)?(?:全部|所有)?(?:内容|卡片)?(?:的)?/;
  const enPage = /\b(?:this|the current|the entire|the whole) page(?:'s)?\b/;
  if (followUp && !page.test(zh) && !enPage.test(text)) return false;
  const topic = zh.replace(page, "@");
  const action = /^(?:(?:把|将|从)?@)?(总结|概括|归纳|提炼|提取|梳理|列出|审阅|回顾|汇总)(?:一下|下)?@?/.exec(topic);
  if (action) {
    const object = topic.slice(action[0].length);
    if (!object) return topic.includes("@") || ["总结", "概括", "归纳", "汇总"].includes(action[1]);
    return /^(?:成|出|为)?(?:[一二两三四五六七八九十\d]{1,3}[条点项个])?(?:主要|核心|关键)?(?:要点|重点|内容|结论|待办(?:事项)?|行动项|摘要|建议|问题)$/.test(object);
  }
  if (/^@(?:主要)?(?:有什么|有哪些|讲了什么|写了什么|说了什么)(?:重点|要点|待办|问题)?$/.test(topic)) return true;
  const en = text.replace(/^(?:(?:can|could|would) you )?(?:please )?/, "").replace(enPage, "@");
  const request = en.replace(/^give me (?:a summary|an overview|a (?:quick|brief|short) (?:summary|overview)) of (?=@)/, "summarize ");
  return /^(?:summari[sz]e|recap|(?:(?:briefly|quickly) )?(?:summari[sz]e|review|recap) @(?: content)?)(?: in \w+ (?:points|bullets|bullet points))?$/.test(request) ||
    /^(?:what are|list|extract|summari[sz]e|give me) (?:the |@ )?(?:\d+ )?(?:key takeaways|key points|main points|action items|to-dos|highlights)(?: (?:on|from|of|for) @)?$/.test(en) ||
    /^what(?:'s| is) @ about$/.test(en);
}

const cjk = /([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\u{20000}-\u{323af}]+)/u;

function sample(set: Set<string>, limit: number) {
  const terms = [...set];
  if (terms.length <= limit) return terms;
  return Array.from({ length: limit }, (_, i) => terms[Math.floor((i * (terms.length - 1)) / (limit - 1))]);
}

// Match rag.rs. Keep Latin words intact and split unspaced CJK runs into
// trigrams and pairs. Separate budgets preserve short subjects and late terms.
function lumenTerms(query: string) {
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
  return [...sample(long, 96), ...sample(short, 96)];
}

// Terms contain letters and numbers only. Longest-first alternatives match
// rag.rs: an occurrence of 工作区 should not count as three separate hits.
export function lumenRanking(query: string) {
  const terms = lumenTerms(query).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(terms.join("|") || "(?!)", "gu");
  const frequencies = new Map<string, number>();
  function collect(text: string) {
    const hits = new Set<string>();
    for (const [term] of text.matchAll(pattern)) {
      hits.add(term);
      if (hits.size === terms.length) break;
    }
    for (const term of hits) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    return [...hits];
  }
  // Rank only after collecting all candidates in the selected scope.
  function score(hits: string[], title = "") {
    return hits.reduce((sum, term) => sum + (title.includes(term) ? 2 : 1) / frequencies.get(term)!, 0);
  }
  return { pattern, collect, score };
}
