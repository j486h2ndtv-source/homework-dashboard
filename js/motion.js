// Movement. Pages are drawn again as whole HTML, so everything here works from remembered values: a number, tube or ring
// moves from what it last showed to what it shows now, and a running movement carries on after the page is drawn again.
import { glass } from "./glass.js";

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

// kind: "tab" rises, "in" comes from the right, "back" from the left
export function arrive(kind) { enter = still.matches ? null : { kind, t: performance.now() }; }

function arriving(now) {
  if (!enter) return;
  const at = now - enter.t;
  if (at > 1100) { enter = null; return; }
  const from = { tab: "translateY(34px) scale(.97)", in: "translateX(46px)", back: "translateX(-46px)" }[enter.kind];
  let i = 0;
  for (const el of app.querySelectorAll(".top,.h,.card,.sub,.back,.quiet")) {
    if (el.getBoundingClientRect().top > innerHeight) break;
    play(el, [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: 620, delay: Math.min(i++, 9) * 42, easing: OUT }, at).onfinish = () => glass();
  }
  glass(1100 - at);
}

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

// Cards give a little under the finger; the glass has to follow them.
for (const t of ["pointerdown", "pointerup", "pointercancel"]) app.addEventListener(t, e => { if (e.target.closest("button.card,.hero")) glass(500); }, { passive: true });
