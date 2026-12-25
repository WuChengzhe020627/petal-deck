//! Replay visible-text patches independently of the webview. No model HTML,
//! offsets, or caller-supplied "after" markup are trusted. The supported
//! TipTap subset and exact-match rules mirror src/lib/noteEdits.ts.
use super::markdown;
use serde::Deserialize;
use std::collections::HashSet;
use std::ops::Range;

#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub(super) enum Edit {
    Replace {
        find: String,
        replace: String,
    },
    Inline {
        find: String,
        #[serde(rename = "inlineHtml")]
        html: String,
    },
    Delete {
        #[serde(rename = "deleteParagraph")]
        paragraph: String,
    },
}

struct Run {
    // The visible range uses byte offsets in the decoded paragraph.
    visible: Range<usize>,
    start: usize,
    code: bool,
}

struct Block {
    markup: Range<usize>,
    removable: bool,
    text: String,
    runs: Vec<Run>,
}

fn encode(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('\u{a0}', "&nbsp;")
}

fn balanced_quotes(tag: &str) -> bool {
    let mut quote = None;
    for ch in tag.chars() {
        if quote == Some(ch) {
            quote = None;
        } else if quote.is_none() && matches!(ch, '"' | '\'') {
            quote = Some(ch);
        }
    }
    quote.is_none()
}

fn blocks(html: &str) -> Option<Vec<Block>> {
    let mut result = Vec::new();
    let mut stack = Vec::new();
    let mut current: Option<Block> = None;
    let mut pos = 0;
    while pos < html.len() {
        let input = &html[pos..];
        if !input.starts_with('<') {
            let raw = &input[..input.find('<').unwrap_or(input.len())];
            if let Some(block) = &mut current {
                let text = raw
                    .replace("&lt;", "<")
                    .replace("&gt;", ">")
                    .replace("&nbsp;", "\u{a0}")
                    .replace("&amp;", "&");
                if encode(&text) != raw.replace('\u{a0}', "&nbsp;") {
                    return None;
                }
                let offset = block.text.len();
                block.text.push_str(&text);
                block.runs.push(Run {
                    visible: offset..block.text.len(),
                    start: pos,
                    code: stack.contains(&"code"),
                });
            }
            pos += raw.len();
            continue;
        }
        let token = &input[1..input.find('>')?];
        if token.contains('<') || !balanced_quotes(token) {
            return None;
        }
        let closing = token.starts_with('/');
        let name = token.strip_prefix('/').unwrap_or(token).split(' ').next()?;
        // Formula text is an atom. It cannot be rewritten or silently
        // removed by matching a sentence across it.
        if matches!(
            token,
            "span data-petal-math=\"inline\"" | "div data-petal-math=\"block\""
        ) {
            if let Some(block) = &mut current {
                if name == "div" {
                    return None;
                }
                block.text.push('\n');
            }
            let close = if name == "span" { "</span>" } else { "</div>" };
            let body = &input[token.len() + 2..];
            let end = body.find('<')?;
            if !body[end..].starts_with(close) {
                return None;
            }
            pos += token.len() + 2 + end + close.len();
            continue;
        }
        let paragraph = matches!(name, "p" | "h1" | "h2" | "h3");
        let inline = matches!(
            name,
            "strong" | "b" | "em" | "i" | "s" | "u" | "a" | "code" | "span" | "mark" | "br"
        );
        if !(inline
            || paragraph
            || matches!(
                name,
                "div"
                    | "blockquote"
                    | "ul"
                    | "ol"
                    | "li"
                    | "label"
                    | "input"
                    | "pre"
                    | "hr"
                    | "table"
                    | "thead"
                    | "tbody"
                    | "tr"
                    | "th"
                    | "td"
                    | "colgroup"
                    | "col"
            ))
        {
            return None;
        }
        let end = pos + token.len() + 2;
        if closing {
            if stack.pop()? != name {
                return None;
            }
            if paragraph {
                let mut block = current.take()?;
                block.markup.end = end;
                result.push(block);
            }
        } else {
            if current.is_some() && !inline {
                return None;
            }
            if paragraph {
                if stack.contains(&"pre") {
                    return None;
                }
                current = Some(Block {
                    markup: pos..end,
                    removable: name == "p" && stack.is_empty(),
                    text: String::new(),
                    runs: vec![],
                });
            }
            if name == "br" {
                if let Some(block) = &mut current {
                    block.text.push('\n');
                }
            }
            if !matches!(name, "br" | "input" | "hr" | "col") {
                stack.push(name);
            }
        }
        pos = end;
    }
    stack.is_empty().then_some(result)
}

fn valid_line(value: &str) -> bool {
    !value.contains(['\r', '\n', '\0']) && markdown::visible(value)
}

// Strip unchanged context if the quote contains markup. Reject a rewrite
// across different marks, or an insertion at an ambiguous run boundary.
fn replace_run(
    source: &str,
    block: &Block,
    at: usize,
    find: &str,
    replace: &str,
    inline: bool,
) -> Option<(Range<usize>, String)> {
    let mut span = at..at + find.len();
    let mut value = replace;
    let fits = |r: &Run, s: &Range<usize>| r.visible.start <= s.start && s.end <= r.visible.end;
    let run = if let Some(r) = block.runs.iter().find(|r| fits(r, &span)) {
        if inline && r.code {
            return None;
        }
        r
    } else {
        // Never trim context through a formatting token.
        if inline {
            return None;
        }
        let equal_bytes = |(a, b): (char, char)| (a == b).then_some(a.len_utf8());
        let head = find
            .chars()
            .zip(replace.chars())
            .map_while(equal_bytes)
            .sum::<usize>();
        let tail = find[head..]
            .chars()
            .rev()
            .zip(replace[head..].chars().rev())
            .map_while(equal_bytes)
            .sum::<usize>();
        span.start += head;
        span.end -= tail;
        value = &replace[head..replace.len() - tail];
        let mut runs = block.runs.iter().filter(|r| fits(r, &span));
        let run = runs.next()?;
        if runs.next().is_some() {
            return None;
        }
        run
    };
    // Legacy markup can mix literal nonbreaking spaces with entities.
    let offset = |p: usize| -> Option<usize> {
        let mut end = run.start + (p - run.visible.start);
        for (i, _) in source[run.start..].match_indices('&') {
            let at = run.start + i;
            if at >= end {
                break;
            }
            let tail = &source[at..];
            let width = if tail.starts_with("&nbsp;") { 2 } else { 1 };
            end += tail.find(';')? + 1 - width;
        }
        Some(end)
    };
    let html = if inline {
        value.to_owned()
    } else {
        encode(value)
    };
    Some((offset(span.start)?..offset(span.end)?, html))
}

pub(super) fn replay(html: &str, edits: &[Edit]) -> Option<String> {
    if !(1..=24).contains(&edits.len()) {
        return None;
    }
    let blocks = blocks(html)?;
    let mut changes = vec![];
    let mut quotes: Vec<(usize, Range<usize>)> = vec![];
    let mut deleted = HashSet::new();
    for edit in edits {
        let (find, replacement) = match edit {
            Edit::Replace { find, replace } if valid_line(replace) && find != replace => {
                (find, Some(replace))
            }
            Edit::Inline { find, html } if markdown::inline(html) => (find, Some(html)),
            Edit::Delete { paragraph } => (paragraph, None),
            _ => return None,
        };
        if !valid_line(find) {
            return None;
        }
        let mut matches = blocks.iter().enumerate().filter_map(|(i, b)| {
            let at = if replacement.is_some() {
                b.text.find(find)?
            } else {
                (b.text == *find).then_some(0)?
            };
            Some((i, b, at))
        });
        let (i, block, at) = matches.next()?;
        if matches.next().is_some() || (replacement.is_some() && block.text.rfind(find)? != at) {
            return None;
        }
        let span = at..at + find.len();
        if quotes
            .iter()
            .any(|(n, s)| *n == i && span.start < s.end && s.start < span.end)
        {
            return None;
        }
        quotes.push((i, span));
        if let Some(replace) = replacement {
            changes.push(replace_run(
                html,
                block,
                at,
                find,
                replace,
                matches!(edit, Edit::Inline { .. }),
            )?);
        } else {
            if !block.removable {
                return None;
            }
            deleted.insert(i);
            changes.push((block.markup.clone(), String::new()));
        }
    }
    if !blocks
        .iter()
        .enumerate()
        .any(|(i, b)| !deleted.contains(&i) && !b.text.trim().is_empty())
    {
        return None;
    }
    changes.sort_by_key(|(s, _)| s.start);
    let mut result = String::new();
    let mut pos = 0;
    for (s, value) in changes {
        result.push_str(html.get(pos..s.start)?);
        result.push_str(&value);
        pos = s.end;
    }
    result.push_str(&html[pos..]);
    Some(result)
}
