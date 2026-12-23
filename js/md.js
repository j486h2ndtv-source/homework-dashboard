// Small Markdown + KaTeX renderer for problem sets: paragraphs, lists, tables, $…$, $$…$$ and inline <svg>.
const esc = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let ready;
export function loadKatex() {
  if (globalThis.katex) return Promise.resolve();
  return ready ||= new Promise((ok, ng) => {
    const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "vendor/katex/katex.min.css" });
    const js = Object.assign(document.createElement("script"), { src: "vendor/katex/katex.min.js", onload: ok });
    js.onerror = () => { ready = null; js.remove(); ng(new Error("katex")); };
    document.head.append(css, js);
  });
}

const tex = (src, displayMode) => globalThis.katex.renderToString(src, { displayMode, throwOnError: false, strict: false });

const TAGS = new Set("svg g path line polyline polygon rect circle ellipse text tspan defs marker title".split(" "));
function cleanSvg(src) {
  const root = new DOMParser().parseFromString(src, "image/svg+xml").documentElement;
  if (root.nodeName !== "svg") return "";
  for (const el of [root, ...root.querySelectorAll("*")]) {
    if (!TAGS.has(el.nodeName)) { el.remove(); continue; }
    for (const a of [...el.attributes]) if (/^on|href|^style$/i.test(a.name)) el.removeAttribute(a.name);
  }
  return root.outerHTML;
}

function inline(s, keep) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(\u0000\d+\u0000)([。、,.)]+)/g, '<span class="join">$1$2</span>')   // no line starts with 。 or 、
    .replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
}

export function md(src) {
  const keep = [];
  const hold = html => `\u0000${keep.push(html) - 1}\u0000`;
  const text = String(src || "")
    .replace(/\u0000/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/g, m => hold(cleanSvg(m)))
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => `\n\n${hold(`<div class="dm">${tex(m.trim(), true)}</div>`)}\n\n`)
    .replace(/\$([^$\n]+?)\$/g, (_, m) => hold(m.length <= 24 ? `<span class="nb">${tex(m, false)}</span>` : tex(m, false)));
  return text.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map(b => {
    const lines = b.split("\n");
    if (/^\u0000\d+\u0000$/.test(b)) return inline(b, keep);
    if (lines.length > 1 && /^\|[\s:|-]+\|$/.test(lines[1])) {
      const cells = l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
      const head = cells(lines[0]);
      const tr = (l, t) => `<tr>${cells(l).map(c => `<${t}>${inline(c, keep)}</${t}>`).join("")}</tr>`;
      return `<div class="tw"><table>${head.some(Boolean) ? tr(lines[0], "th") : ""}${lines.slice(2).map(l => tr(l, "td")).join("")}</table></div>`;
    }
    if (lines.every(l => /^\s*- /.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^\s*- /, ""), keep)}</li>`).join("")}</ul>`;
    return `<p>${lines.map(l => inline(l, keep)).join("<br>")}</p>`;
  }).join("");
}
