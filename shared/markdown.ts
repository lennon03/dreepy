// A small Markdown to HTML renderer for the guide (docs/guide/*.md): headings, paragraphs, lists, tables, links, images, bold, italic,
// inline code, code blocks, blockquotes (and GitHub alerts) and rules. No raw HTML: everything is escaped. Pure, no DOM.

export interface MdOptions {
  /** Maps a link target to its href and says whether it leaves the app (opens in a new tab). */
  link?: (href: string) => { href: string; external?: boolean };
  /** Maps an image source to its URL. */
  image?: (src: string) => string;
}

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const plain = (s: string) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*_]/g, "");

/** A link target is safe when it is a web, mail, relative or anchor address (never javascript: and the like). */
const safe = (u: string) => !/^\s*[a-z][a-z0-9+.-]*:/i.test(u) || /^\s*(https?|mailto):/i.test(u);

function inline(src: string, o: MdOptions): string {
  const hold: string[] = [];
  const keep = (h: string) => `\u0000${hold.push(h) - 1}\u0000`;
  let s = src.replace(/`+([^`]+?)`+/g, (_, c) => keep(`<code>${esc(c.trim())}</code>`));
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, u) =>
    keep(safe(u) ? `<img src="${esc(o.image ? o.image(u) : u)}" alt="${esc(alt)}" loading="lazy">` : esc(alt)));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, text, u) => {
    if (!safe(u)) return text;
    const l = o.link ? o.link(u) : { href: u, external: /^https?:/i.test(u) };
    const ext = l.external ? ' target="_blank" rel="noopener"' : "";
    return keep(`<a href="${esc(l.href)}"${ext}>${inline(text, o)}</a>`);
  });
  s = esc(s)
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`)
    .replace(/(^|[^*\w])\*(?!\s)(.+?)(?<!\s)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_(?!\s)(.+?)(?<!\s)_(?![_\w])/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => hold[+i]!);
}

const ALERTS: Record<string, string> = { NOTE: "Note", TIP: "Tip", IMPORTANT: "Important", WARNING: "Warning", CAUTION: "Caution" };
const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
const bullet = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;

/** Renders Markdown to HTML. Headings get an `id` from their text. */
export function renderMarkdown(md: string, o: MdOptions = {}): string {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  const used = new Set<string>();
  const id = (t: string) => { let b = slugify(plain(t)) || "section", n = b, i = 1; while (used.has(n)) n = `${b}-${++i}`; used.add(n); return n; };
  let i = 0;
  const blank = (l: string) => !l.trim();
  const starts = (l: string) => /^(#{1,6})\s/.test(l) || /^\s*(```|~~~)/.test(l) || /^\s*>/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l) || bullet.test(l) || isRow(l);
  while (i < lines.length) {
    const l = lines[i]!;
    if (blank(l)) { i++; continue; }
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^\s*(```|~~~)\s*([\w-]*)/))) {
      const fence = m[1]!, body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.trim().startsWith(fence); i++) body.push(lines[i]!);
      i++;
      out.push(`<pre><code${m[2] ? ` class="lang-${esc(m[2])}"` : ""}>${esc(body.join("\n"))}</code></pre>`);
    } else if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      const n = m[1]!.length;
      out.push(`<h${n} id="${id(m[2]!)}">${inline(m[2]!, o)}</h${n}>`);
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push("<hr>"); i++; }
    else if (l.trimStart().startsWith(">")) {
      const q: string[] = [];
      for (; i < lines.length && lines[i]!.trimStart().startsWith(">"); i++) q.push(lines[i]!.replace(/^\s*> ?/, ""));
      const a = q[0]!.match(/^\[!(\w+)\]\s*$/);
      const kind = a && ALERTS[a[1]!.toUpperCase()] ? a[1]!.toLowerCase() : null;
      if (kind) out.push(`<blockquote class="alert ${kind}"><p class="alert-title">${ALERTS[kind.toUpperCase()]}</p>${renderMarkdown(q.slice(1).join("\n"), o)}</blockquote>`);
      else out.push(`<blockquote>${renderMarkdown(q.join("\n"), o)}</blockquote>`);
    } else if (isRow(l) && i + 1 < lines.length && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1]!)) {
      const head = cells(l), al = cells(lines[i + 1]!).map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : ""));
      const cell = (t: string, k: number, tag: string) => `<${tag}${al[k] ? ` style="text-align:${al[k]}"` : ""}>${inline(t, o)}</${tag}>`;
      const rows: string[] = [];
      for (i += 2; i < lines.length && isRow(lines[i]!); i++) rows.push(`<tr>${cells(lines[i]!).map((c, k) => cell(c, k, "td")).join("")}</tr>`);
      out.push(`<div class="table"><table><thead><tr>${head.map((c, k) => cell(c, k, "th")).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`);
    } else if ((m = l.match(bullet))) {
      // one list, items one level deep: a more indented bullet starts a nested list inside the item above
      const html = list(lines, i, m[1]!.length, o);
      out.push(html.html);
      i = html.next;
    } else {
      const p: string[] = [];
      for (; i < lines.length && !blank(lines[i]!) && (p.length === 0 || !starts(lines[i]!)); i++) p.push(lines[i]!.trim());
      out.push(`<p>${inline(p.join(" "), o)}</p>`);
    }
  }
  return out.join("\n");
}

function list(lines: string[], start: number, indent: number, o: MdOptions): { html: string; next: number } {
  const ordered = /\d/.test(lines[start]!.match(bullet)![2]!);
  const items: string[] = [];
  let i = start;
  while (i < lines.length) {
    const m = lines[i]!.match(bullet);
    if (!m || m[1]!.length !== indent || /\d/.test(m[2]!) !== ordered) break;
    let text = m[3]!;
    i++;
    let sub = "";
    while (i < lines.length && lines[i]!.trim()) {
      const n = lines[i]!.match(bullet);
      if (n && n[1]!.length > indent) { const r = list(lines, i, n[1]!.length, o); sub += r.html; i = r.next; }
      else if (!n && /^\s+\S/.test(lines[i]!)) { text += " " + lines[i]!.trim(); i++; } // a wrapped line of the item
      else break;
    }
    items.push(`<li>${inline(text, o)}${sub}</li>`);
    // a blank line between items keeps the list going
    let j = i;
    while (j < lines.length && !lines[j]!.trim()) j++;
    if (j > i && j < lines.length && lines[j]!.match(bullet)?.[1]!.length === indent) i = j;
  }
  const tag = ordered ? "ol" : "ul";
  return { html: `<${tag}>${items.join("")}</${tag}>`, next: i };
}
