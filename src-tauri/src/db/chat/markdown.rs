//! The wire format is a small, canonical subset of TipTap HTML. Validate the
//! exact bytes that will be stored. A browser HTML parser would repair broken
//! nesting and silently discard duplicate attributes before we could check them.

use regex::Regex;
use std::sync::LazyLock;

const MAX_DEPTH: usize = 32;

// Match the webview's Unicode check. Control and formatting characters alone
// (including zero-width spaces) cannot turn a removal into an ordinary edit.
pub(super) fn visible(text: &str) -> bool {
    static VISIBLE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"[^\p{White_Space}\p{C}]").unwrap());
    VISIBLE.is_match(text)
}

pub(super) fn blocks(html: &str) -> bool {
    // Empty suffixes cover title/layout changes. Legacy escaped paragraphs
    // are a subset of this grammar.
    let mut input = Fragment {
        rest: html,
        inline_only: false,
        visible: false,
    };
    html.is_empty() || (input.blocks(0) && input.rest.is_empty())
}

pub(super) fn inline(html: &str) -> bool {
    let mut input = Fragment {
        rest: html,
        inline_only: true,
        visible: false,
    };
    !html.contains(['\r', '\n']) && input.inlines(0) && input.rest.is_empty() && input.visible
}

struct Fragment<'a> {
    rest: &'a str,
    inline_only: bool,
    visible: bool,
}

impl Fragment<'_> {
    fn take(&mut self, token: &str) -> bool {
        if let Some(rest) = self.rest.strip_prefix(token) {
            self.rest = rest;
            true
        } else {
            false
        }
    }

    fn text(&mut self, math: bool) -> bool {
        let (raw, rest) = self
            .rest
            .split_at(self.rest.find('<').unwrap_or(self.rest.len()));
        self.rest = rest;
        if raw.contains(['>', '\0']) {
            return false;
        }
        let mut length = 0;
        let mut has_text = false;
        for (i, mut part) in raw.split('&').enumerate() {
            if i > 0 {
                let Some((entity, tail)) = part.split_once(';') else {
                    return false;
                };
                if !matches!(entity, "amp" | "lt" | "gt" | "nbsp") {
                    return false;
                }
                part = tail;
                has_text |= entity != "nbsp";
                length += 1;
            }
            if (self.inline_only || math) && !has_text {
                has_text = visible(part);
            }
            if math {
                length += part.chars().count();
            }
        }
        self.visible |= has_text;
        !math || (has_text && length <= 4096)
    }

    fn inlines(&mut self, depth: usize) -> bool {
        while !self.rest.is_empty() && !self.rest.starts_with("</") {
            if !self.rest.starts_with('<') {
                if !self.text(false) {
                    return false;
                }
                continue;
            }
            if depth >= MAX_DEPTH {
                return false;
            }
            let valid = if self.take("<strong>") {
                self.inlines(depth + 1) && self.take("</strong>")
            } else if self.take("<em>") {
                self.inlines(depth + 1) && self.take("</em>")
            } else if self.take("<s>") {
                self.inlines(depth + 1) && self.take("</s>")
            } else if self.take("<code>") {
                self.text(false) && self.take("</code>")
            } else if self.take("<span data-petal-math=\"inline\">") {
                self.text(true) && self.take("</span>")
            } else {
                !self.inline_only && self.take("<br>")
            };
            if !valid {
                return false;
            }
        }
        true
    }

    fn blocks(&mut self, depth: usize) -> bool {
        let initial = self.rest.len();
        while !self.rest.is_empty() && !self.rest.starts_with("</") {
            if depth >= MAX_DEPTH {
                return false;
            }
            let valid = if self.take("<p>") {
                self.inlines(depth + 1) && self.take("</p>")
            } else if self.take("<h1>") {
                self.inlines(depth + 1) && self.take("</h1>")
            } else if self.take("<h2>") {
                self.inlines(depth + 1) && self.take("</h2>")
            } else if self.take("<h3>") {
                self.inlines(depth + 1) && self.take("</h3>")
            } else if self.take("<blockquote>") {
                self.blocks(depth + 1) && self.take("</blockquote>")
            } else if self.take("<ul>") {
                self.items(depth + 1) && self.take("</ul>")
            } else if self.take("<ol>") {
                self.items(depth + 1) && self.take("</ol>")
            } else if self.take("<pre><code>") {
                depth + 2 <= MAX_DEPTH && self.text(false) && self.take("</code></pre>")
            } else if self.take("<table><tbody>") {
                self.table(depth + 2) && self.take("</tbody></table>")
            } else if self.take("<div data-petal-math=\"block\">") {
                self.text(true) && self.take("</div>")
            } else {
                self.take("<hr>")
            };
            if !valid {
                return false;
            }
        }
        initial != self.rest.len()
    }

    fn items(&mut self, depth: usize) -> bool {
        let initial = self.rest.len();
        while self.take("<li>") {
            if !self.rest.starts_with("<p>") || !self.blocks(depth + 1) || !self.take("</li>") {
                return false;
            }
        }
        initial != self.rest.len()
    }

    fn table(&mut self, depth: usize) -> bool {
        let mut rows = 0;
        let mut width = 0;
        while self.take("<tr>") {
            if rows >= 512 || depth + 3 > MAX_DEPTH {
                return false;
            }
            let (open, close) = if rows == 0 {
                ("<th><p>", "</p></th>")
            } else {
                ("<td><p>", "</p></td>")
            };
            let mut cells = 0;
            while self.take(open) {
                if cells >= 32 || !self.inlines(depth + 3) || !self.take(close) {
                    return false;
                }
                cells += 1;
            }
            if cells == 0 || (rows > 0 && width != cells) || !self.take("</tr>") {
                return false;
            }
            width = cells;
            rows += 1;
        }
        rows > 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_fragments_have_no_active_html_or_implicit_closures() {
        assert!(blocks(concat!(
            "<p>&lt;img src=x&gt; &amp; &nbsp;</p><hr><h2>Title</h2>",
            "<blockquote><ol><li><p><strong><em>Top</em></strong><br>",
            "<s>Earlier</s></p><ul><li><p>Child</p></li></ul></li></ol></blockquote>",
            "<pre><code>one\n&lt;two&gt;</code></pre>"
        )));
        for html in [
            "<p onclick=\"alert()\">X</p>", "<script>1</script>", "<p><a href=\"/\">link</a></p>",
            "<p><img src=\"https://example.org/\"></p>", "<p><b>unsafe</b></p>",
            "<p><strong>oops</p></strong>", "<p>x</p><!-- comment -->",
            "<p>&#60;</p>", "<p>&bad;</p>", "<p><span>no math</span></p>",
            "<p><span data-petal-math=\"inline\" style=\"display:none\">x</span></p>",
            "<p><span data-petal-math=\"inline\"><em>x</em></span></p>",
            "<div data-petal-math=\"block\">&nbsp;</div>",
            "<div data-petal-math=\"block\">\u{200b}</div>",
            "<p><div data-petal-math=\"block\">x</div></p>",
            "<blockquote></blockquote>", "<ol><li>raw</li></ol>",
            "<ul><li><ul><li><p>x</p></li></ul></li></ul>",
            "<table><tbody><tr><td><p>Body</p></td></tr></tbody></table>",
            "<table><tbody><tr><th><p>Header</p></th></tr><tr><td><p>x</p></td><td><p>y</p></td></tr></tbody></table>",
        ] {
            assert!(!blocks(html), "accepted {html}");
        }
    }

    #[test]
    fn markdown_limits_match_the_webview() {
        let table = |columns: usize, rows: usize| {
            let header = "<th><p></p></th>".repeat(columns);
            let body = format!("<tr>{}</tr>", "<td><p></p></td>".repeat(columns)).repeat(rows - 1);
            format!("<table><tbody><tr>{header}</tr>{body}</tbody></table>")
        };
        assert!(blocks(&table(32, 1)));
        assert!(!blocks(&table(33, 1)));
        assert!(blocks(&table(1, 512)));
        assert!(!blocks(&table(1, 513)));
        let math = |n| {
            format!(
                "<span data-petal-math=\"inline\">{}</span>",
                "&lt;β".repeat(n)
            )
        };
        assert!(inline(&math(2048)));
        assert!(!inline(&math(2049)));
        let deep = |n| format!("<p>{}x{}</p>", "<em>".repeat(n), "</em>".repeat(n));
        assert!(blocks(&deep(31)));
        assert!(!blocks(&deep(32)));
    }
}
