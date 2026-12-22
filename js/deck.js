// One problem at a time. The cards are moved by script, not by scrolling, so that the glass drawn on the canvas keeps up.
import { glass } from "./glass.js";

const still = matchMedia("(prefers-reduced-motion: reduce)");
const GAP = 12;
let el = null, pos = 0, goal = 0, speed = 0, raf = 0, drag = null, last = 0, onTurn = null, wheel = 0;

function lay() {
  const n = el.children.length, w = el.clientWidth, i = Math.floor(pos), p = pos - i;
  const extra = 76 * Math.sin(Math.PI * Math.max(0, Math.min(1, p)));   // the neck between two cards stretches, then breaks
  [...el.children].forEach((s, j) => {
    const r = j - pos, off = Math.abs(r) >= .999;
    s.style.visibility = off ? "hidden" : "";
    s.toggleAttribute("inert", j !== Math.round(goal));
    if (off) return;
    s.style.transform = `translateX(${r * (w + GAP) + Math.sign(r) * extra / 2}px)`;
    s.style.opacity = Math.min(1, (1 - Math.abs(r)) * 5);
    s.firstElementChild.dataset.pull = p > 0 && p < 1 ? 84 : 0;
  });
  const h = j => el.children[Math.max(0, Math.min(n - 1, j))].offsetHeight;
  el.style.height = `${h(i) + (h(i + 1) - h(i)) * p}px`;
  glass(80);
}

function step(now) {
  raf = 0;
  const n = Math.max(1, Math.min(6, Math.round((now - last) / 16.7))); last = now;
  if (!el?.isConnected || drag) return;
  for (let k = 0; k < n; k++) { speed += (goal - pos) * .055 - speed * .30; pos += speed; }   // settles without swinging
  if (Math.abs(goal - pos) < .0008 && Math.abs(speed) < .0008) { pos = goal; speed = 0; lay(); return; }
  lay(); raf = requestAnimationFrame(step);
}

export function turn(i) {
  if (!el) return;
  i = Math.max(0, Math.min(el.children.length - 1, i));
  const moved = i !== goal; goal = i;
  if (moved) { onTurn(i); scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" }); }
  if (still.matches) { pos = goal; lay(); } else raf ||= requestAnimationFrame(step);
}
export const turnBy = n => turn(goal + n);
export const relay = () => { if (el?.isConnected) lay(); };

export function deck(node, i, cb) {
  el = node; onTurn = cb; drag = null; pos = goal = i; speed = 0;
  lay();
  document.fonts?.ready.then(relay);
  node.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    const wide = e.target.closest(".dm,.tw");
    if (wide && wide.scrollWidth > wide.clientWidth + 1) return;   // a long formula scrolls by itself
    drag = { x: e.clientX, y: e.clientY, from: pos, on: false, lx: e.clientX, lt: e.timeStamp, v: 0 };
  });
  node.addEventListener("pointermove", e => {
    if (!drag || !e.isPrimary) return;
    const dx = e.clientX - drag.x;
    if (!drag.on) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - drag.y)) return;
      drag.on = true; drag.x = e.clientX; node.setPointerCapture(e.pointerId); return;
    }
    const w = el.clientWidth + GAP, n = el.children.length - 1;
    let to = drag.from - dx / w;
    to = Math.max(goal - 1, Math.min(goal + 1, to));
    if (to < 0) to *= .3; else if (to > n) to = n + (to - n) * .3;
    const dt = e.timeStamp - drag.lt;
    if (dt > 0) drag.v = drag.v * .5 + (drag.lx - e.clientX) / w / dt * .5;
    drag.lx = e.clientX; drag.lt = e.timeStamp;
    pos = to; lay();
  });
  const end = e => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.on) { if (pos !== goal) raf ||= requestAnimationFrame(step); return; }
    const far = pos - goal + (e.type === "pointerup" ? d.v * 140 : 0);
    speed = Math.max(-.08, Math.min(.08, d.v * 16));
    const to = goal + (far > .35 ? 1 : far < -.35 ? -1 : 0);
    to === goal ? raf ||= requestAnimationFrame(step) : turn(to);
  };
  node.addEventListener("pointerup", end); node.addEventListener("pointercancel", end);
  node.addEventListener("wheel", e => {   // two fingers sideways on a trackpad
    if (Math.abs(e.deltaX) < Math.abs(e.deltaY)) return;
    e.preventDefault();
    if (e.timeStamp < wheel) { if (Math.abs(e.deltaX) > 4) wheel = Math.max(wheel, e.timeStamp + 90); return; }
    if (Math.abs(e.deltaX) > 12) { wheel = e.timeStamp + 420; turnBy(Math.sign(e.deltaX)); }
  }, { passive: false });
}
addEventListener("resize", () => relay());
