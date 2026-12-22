// Movement. Pages are drawn again as whole HTML, so everything here works from remembered values: a number, tube or ring
// moves from what it last showed to what it shows now, and a running movement carries on after the page is drawn again.
import { glass, cling, grip, lap } from "./glass.js";

const still = matchMedia("(prefers-reduced-motion: reduce)");
const SPRING = "cubic-bezier(.22,1.25,.36,1)", OUT = "cubic-bezier(.16,1,.3,1)";
const app = document.getElementById("app");
const seen = new Map();
let enter = null, counting = 0;

const play = (el, frames, opt, at = 0) => {
  const a = el.animate(frames, { fill: "backwards", ...opt });
  if (at) a.currentTime = at;
  return a;
};
const easeOut = t => 1 - (1 - t) ** 4;

// kind: "tab" rises, "in" comes from the right, "back" from the left, "open" grows out of the tapped card, "shut" returns to it
export function arrive(kind, from = null) { enter = still.matches ? null : { kind, from, t: performance.now() }; }

// Where a card is on the screen now, for "open".
export function placeOf(el) {
  const box = (el.closest(".row") || el).getBoundingClientRect(), t = el.querySelector(".t"), r = t?.getBoundingClientRect();
  return { x: box.left, y: box.top, w: box.width, h: box.height, r: el.matches(".row") ? 24 : 30,
    title: r && { x: r.left, y: r.top, size: parseFloat(getComputedStyle(t).fontSize) } };
}

// A sheet of glass between the card's place and the whole screen.
function spread(at, a, open) {
  const e = Object.assign(document.createElement("div"), { className: "card ghost" }), y0 = scrollY;
  e.setAttribute("aria-hidden", "true"); app.append(e);
  const small = { left: `${a.x}px`, top: `${a.y + y0}px`, width: `${a.w}px`, height: `${a.h}px`, borderRadius: `${a.r}px` };
  const large = { left: "0px", top: `${y0}px`, width: `${document.documentElement.clientWidth}px`, height: `${innerHeight}px`, borderRadius: "46px" };
  const ms = open ? 640 : 520, opt = { duration: ms, easing: open ? "cubic-bezier(.3,1.12,.4,1)" : OUT, fill: "both" };
  play(e, open ? [small, large] : [large, small], opt, at);
  play(e, open ? [{ opacity: 1 }, { opacity: 1, offset: .5 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .7 }, { opacity: 0 }], { ...opt, easing: "linear" }, at)
    .onfinish = () => { e.remove(); glass(); };
}

const rising = ".top,.h,.card:not(.ghost),.sub,.back,.quiet,.fbar";
function arriving(now) {
  if (!enter) return;
  const at = now - enter.t;
  if (at > 1200) { enter = null; return; }
  let { kind, from } = enter;
  if (kind === "shut") { const el = from && app.querySelector(from); if (el) from = placeOf(el); else kind = "back"; }
  const open = kind === "open", shut = kind === "shut";
  const start = { tab: "translateY(34px) scale(.97)", in: "translateX(46px)", back: "translateX(-46px)", open: "translateY(26px) scale(.96)", shut: "scale(.965)" }[kind];
  let i = 0;
  for (const el of app.querySelectorAll(rising)) {
    if (el.getBoundingClientRect().top > innerHeight) break;
    if (open && from.title && el.matches(".top")) continue;
    play(el, [{ opacity: 0, transform: start }, { opacity: 1, transform: "none" }],
      { duration: shut ? 460 : 620, delay: (open ? 230 : 0) + (shut ? 0 : Math.min(i++, 9) * 42), easing: OUT }, at).onfinish = () => glass();
  }
  if (open || shut) spread(at, from, open);
  if (open && from.title) {   // the row's title becomes the heading
    const h = app.querySelector("h1"), r = h.getBoundingClientRect(), z = from.title.size / parseFloat(getComputedStyle(h).fontSize);
    h.style.transformOrigin = "0 0";
    play(h, [{ transform: `translate(${from.title.x - r.left}px,${from.title.y - r.top}px) scale(${z})` }, { transform: "none" }], { duration: 620, easing: OUT }, at);
    const up = h.previousElementSibling;
    if (up) play(up, [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 300 }, at);
  }
  glass(1200 - at);
  if (!at || at < 60) cling(kind === "tab" ? 980 : 760);
}

// Everything is done for today: the number runs out, light goes once around the glass, then the word.
export function celebrate(before) {
  const word = app.querySelector(".hero .huge.word");
  if (!word || still.matches) return;
  lap(".hero", 760, 1900);
  word.innerHTML = [...word.textContent].map(c => `<span>${c}</span>`).join("");
  [...word.children].forEach((c, i) => play(c, [{ opacity: 0, transform: "translateY(.32em) scale(.86)", filter: "blur(10px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], { duration: 760, delay: 980 + i * 130, easing: OUT }));
  if (before > 0) {
    const n = Object.assign(document.createElement("span"), { className: "huge n was", textContent: before });
    n.setAttribute("aria-hidden", "true"); word.after(n);
    const t0 = performance.now(), run = () => { const t = Math.min(1, (performance.now() - t0) / 820); n.textContent = Math.round(before * (1 - easeOut(t))); if (t < 1) requestAnimationFrame(run); };
    run();
    play(n, [{ opacity: 1 }, { opacity: 1, offset: .74 }, { opacity: 0, filter: "blur(8px)" }], { duration: 1060, fill: "both" }).onfinish = () => n.remove();
  }
}
export const lastShown = k => seen.get(k)?.to;

function count(now) {
  counting = 0;
  let more = false;
  for (const el of app.querySelectorAll("[data-k][data-count]")) {
    const m = seen.get(el.dataset.k), t = Math.min(1, Math.max(0, (now - m.t) / 1000));
    el.firstChild.data = Math.round(m.from + (m.to - m.from) * easeOut(t)).toLocaleString("ja-JP");
    more ||= t < 1;
  }
  if (more) counting = requestAnimationFrame(count);
}

function values(now) {
  let counts = false;
  for (const el of app.querySelectorAll("[data-k]")) {
    const k = el.dataset.k, v = +el.dataset.v;
    let m = seen.get(k);
    if (!m || m.to !== v) seen.set(k, m = { from: m ? m.to : el.matches(".seg,.check") ? v : 0, to: v, t: now + (m ? 0 : 160) });
    const at = now - m.t;
    if (at > 1200 || m.from === m.to) continue;
    const opt = { duration: 1000, easing: OUT };
    if (el.dataset.count != null) counts = true;
    else if (el.matches("circle")) { const c = +el.getAttribute("stroke-dasharray"); play(el, [{ strokeDashoffset: c * (1 - m.from) }, { strokeDashoffset: c * (1 - v) }], opt, Math.max(0, at)); }
    else if (el.matches(".check")) { if (v) play(el.firstElementChild, [{ transform: "scale(.5)" }, { transform: "scale(1.22)", offset: .45 }, { transform: "none" }], { duration: 460, easing: "ease-out" }, Math.max(0, at)); }
    else if (el.matches(".seg")) {
      const b = el.querySelector(".bead"), x = i => `translateX(${(i - v) * 100}%)`;
      play(b, [{ transform: x(m.from) }, { transform: `${x((m.from + v) / 2)} scale(1.12,.9)`, offset: .3 }, { transform: "none" }], { duration: 480, easing: OUT }, Math.max(0, at));
    } else if (el.matches(".bars i")) play(el, [{ height: `${m.from}px` }, { height: `${v}px` }], opt, Math.max(0, at));
    else play(el, [{ width: `${m.from * 100}%` }, { width: `${v * 100}%` }], opt, Math.max(0, at));
  }
  if (counts) { cancelAnimationFrame(counting); count(now); }
}

// Called after every drawing of the page.
export function settle() {
  if (still.matches) return;
  const now = performance.now();
  values(now); arriving(now);
}

export const pop = el => { if (el && !still.matches) play(el, [{ transform: "scale(.8)" }, { transform: "none" }], { duration: 420, easing: SPRING }); };

// The bead behind the current tab slides and stretches like a drop.
export function moveBead(nav, i) {
  const b = nav.querySelector(".bead"), to = nav.querySelectorAll("button")[i];
  const x = to.offsetLeft, was = b.dataset.x;
  b.style.width = `${to.offsetWidth}px`; b.style.transform = `translateX(${x}px)`; b.dataset.x = x;
  if (was == null || +was === x || still.matches) return;
  const far = Math.min(1.5, 1.15 + Math.abs(x - was) / 900);
  play(b, [{ transform: `translateX(${was}px)` }, { transform: `translateX(${(+was + x) / 2}px) scale(${far},.84)`, offset: .32 }, { transform: `translateX(${x}px) scale(.97,1.04)`, offset: .72 }, { transform: `translateX(${x}px)` }], { duration: 560, easing: "ease-out" });
}

export function shut(dialog) {
  if (!dialog.open) return;
  if (still.matches) return dialog.close();
  const wide = innerWidth >= 600;
  const a = dialog.animate([{}, { transform: wide ? "translateY(18px) scale(.97)" : "translateY(100%)", opacity: wide ? 0 : 1 }], { duration: 240, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" });
  a.onfinish = () => { dialog.close(); a.cancel(); };
}

// Cards give a little under the finger and draw their neighbours in; the glass has to follow them.
app.addEventListener("pointerdown", e => { const c = e.target.closest("button.card,.hero"); if (c && !e.target.closest(".ext")) grip(c); }, { passive: true });
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => grip(null), { passive: true });
