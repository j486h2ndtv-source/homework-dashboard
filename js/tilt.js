// Light that follows the way the phone is held. iPhone asks once, and only after a tap.
import { lean } from "./glass.js";
import { memo } from "./memo.js";

const E = globalThis.DeviceOrientationEvent, KEY = "tilt";
const touch = matchMedia("(pointer: coarse)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;
const asks = touch && typeof E?.requestPermission === "function";
let rest = null, on = false;

function listen() {
  if (on) return;
  on = true;
  addEventListener("deviceorientation", e => {
    if (e.gamma == null) return;
    const flat = Math.abs(e.beta) < 80 || Math.abs(e.beta) > 100, v = flat ? e.gamma : rest ?? 0;   // gamma jumps when upright
    rest = rest == null ? v : rest + (v - rest) * .01;                                             // the usual grip becomes the middle
    lean(Math.max(-1.2, Math.min(1.2, (v - rest) / 26)));
  });
}

// true while the button should be offered
export const canTilt = () => asks && !on && !memo.get(KEY);
export async function askTilt() {
  const r = await E.requestPermission().catch(() => "denied");
  memo.set(KEY, r);
  if (r === "granted") listen();
  return r === "granted";
}
if (touch && E && !asks) listen();
// Allowed before: the browser still wants a tap in each new session, but does not ask again.
if (asks && memo.get(KEY) === "granted") {
  const again = () => E.requestPermission().then(r => { if (r === "granted") { listen(); removeEventListener("click", again); } }, () => {});
  addEventListener("click", again); again();
}
