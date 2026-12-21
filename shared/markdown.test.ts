import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderMarkdown } from "./markdown";

describe("markdown", () => {
  test("headings get ids, paragraphs join their lines", () => {
    expect(renderMarkdown("# A b\n\nOne\ntwo")).toBe('<h1 id="a-b">A b</h1>\n<p>One two</p>');
  });
  test("inline: bold, italic, code, escaping", () => {
    expect(renderMarkdown("**a** *b* _c_ `<x>` <b>")).toBe("<p><strong>a</strong> <em>b</em> <em>c</em> <code>&lt;x&gt;</code> &lt;b&gt;</p>");
    expect(renderMarkdown("snake_case_name and 2*3*4")).toContain("snake_case_name");
  });
  test("links and images go through the options; unsafe targets are dropped", () => {
    const o = { link: (h: string) => ({ href: "/x/" + h, external: h.startsWith("http") }), image: (s: string) => "/img/" + s };
    expect(renderMarkdown("[a](b.md) [c](http://d)", o)).toBe('<p><a href="/x/b.md">a</a> <a href="/x/http://d" target="_blank" rel="noopener">c</a></p>');
    expect(renderMarkdown("![alt](p.webp)", o)).toContain('<img src="/img/p.webp" alt="alt" loading="lazy">');
    expect(renderMarkdown("[x](javascript:alert)")).toBe("<p>x</p>");
  });
  test("lists, nested and ordered", () => {
    expect(renderMarkdown("1. a\n2. b")).toBe("<ol><li>a</li><li>b</li></ol>");
    expect(renderMarkdown("- a\n  - b\n- c")).toBe("<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>");
    expect(renderMarkdown("- a\n  more\n- b")).toBe("<ul><li>a more</li><li>b</li></ul>");
  });
  test("tables", () => {
    const h = renderMarkdown("| A | B |\n|---|:-:|\n| `x\\|y` | 2 |");
    expect(h).toContain("<th>A</th><th style=\"text-align:center\">B</th>");
    expect(h).toContain("<td style=\"text-align:center\">2</td>");
  });
  test("code blocks keep their text escaped", () => {
    expect(renderMarkdown("```sh\na <b> && c\n```")).toBe('<pre><code class="lang-sh">a &lt;b&gt; &amp;&amp; c</code></pre>');
  });
  test("blockquotes and alerts", () => {
    expect(renderMarkdown("> hi")).toBe("<blockquote><p>hi</p></blockquote>");
    expect(renderMarkdown("> [!NOTE]\n> hi")).toContain('<blockquote class="alert note"><p class="alert-title">Note</p><p>hi</p>');
  });
  test("every guide page renders, and none leaves raw markup behind", () => {
    const dir = join(import.meta.dir, "..", "docs", "guide");
    const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const h = renderMarkdown(readFileSync(join(dir, f), "utf8"));
      expect(h).toContain("<h1");
      expect(h).not.toMatch(/\*\*|\]\(|^\s*[-*] |\|---/m);
    }
  });
});
