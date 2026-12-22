/* Drawing: one sky for progress (the sun rises with the day's rate) and line-art covers for problem sets. */
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
// rate: upper sky, middle, horizon, sun, sea near, sea far
const SKY = [
  [0, "#070C1C", "#172649", "#5B6E9E", "#F0A27C", "#060A16", "#24345C"],
  [.3, "#122650", "#31538F", "#DE9379", "#FFC08A", "#0C1B3A", "#48608F"],
  [.6, "#1D4C8C", "#4A7DB8", "#F6C391", "#FFE2AE", "#123A6B", "#5C8BBB"],
  [1, "#0A62BE", "#2C8BDD", "#BFE3F8", "#FFFFFF", "#0A4F97", "#4A9ADB"],
].map(([p, ...c]) => [p, c.map(hex)]);
export function sky(p) {
  p = Math.max(0, Math.min(1, p || 0));
  const i = Math.max(1, SKY.findIndex(k => k[0] >= p)), [a, x] = SKY[i - 1], [b, y] = SKY[i], t = (p - a) / (b - a);
  return x.map((c, k) => `rgb(${c.map((v, j) => Math.round(v + (y[k][j] - v) * t)).join(" ")})`);
}
export function skyVars(p) {
  const [a, b, c, s, n, f] = sky(p);
  return `--a:${a};--b:${b};--c:${c};--s:${s};--n:${n};--f:${f};--p:${Math.max(0, Math.min(1, p || 0))}`;
}
const STARS = [[6, 30], [14, 62], [22, 14], [31, 44], [39, 22], [47, 66], [55, 10], [61, 38], [68, 20], [77, 52], [84, 12], [90, 34], [96, 58]];
export const scene = p => `<div class="air" aria-hidden="true">${p < .35 ? `<div class="stars" style="opacity:${(1 - p / .35).toFixed(2)}">${STARS.map(([x, y], i) => `<i style="left:${x}%;top:${y}%${i % 3 ? "" : ";width:3px;height:3px"}"></i>`).join("")}</div>` : ""}<div class="glow"></div><div class="sun"></div></div>
  <div class="sea" aria-hidden="true">${[78, 56, 66, 40, 50, 26, 32, 14].map((w, i) => `<i style="width:${w}px;top:${4 + i * i * 1.6 + i * 6}px;opacity:${(.75 - i * .08).toFixed(2)}"></i>`).join("")}</div>`;

/* covers */
const TONES = [["#E0A23A", "#F3CB79", "#231A08"], ["#14233F", "#2F5088", "#fff"], ["#8E3B2B", "#CB6A4C", "#fff"], ["#0B474F", "#23838A", "#fff"], ["#1F56A8", "#4389DB", "#fff"]];
export const tone = s => { const [a, b, i] = TONES[(s.round + (s.subject === "数Ｉ" ? 0 : 2)) % TONES.length]; return `--ca:${a};--cb:${b};--ci:${i}`; };
const xy = (cx, cy, r, deg) => [cx + r * Math.cos(deg * Math.PI / 180), cy - r * Math.sin(deg * Math.PI / 180)].map(v => +v.toFixed(1));
const arc = (cx, cy, r, a, b) => { const p = xy(cx, cy, r, a), q = xy(cx, cy, r, b); return `M${p}A${r} ${r} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 0 : 1} ${q}`; };
const line = (...p) => `M${p.map(q => q.join(" ")).join("L")}`;
const FIG = {
  right(n) { // right triangle with its angle
    const t = 26 + n * 5, A = [-6, 176], C = [190, 176], B = [190, +(176 - 196 * Math.tan(t * Math.PI / 180)).toFixed(1)];
    return `<path class="fl" d="${line(A, B, C)}Z"/><path d="${line(A, B, C)}Z"/><path d="${arc(...A, 58, 0, t)}"/><path d="${arc(...A, 66, 0, t)}"/><path d="M176 176v-14h14"/>`;
  },
  half(n) { // unit half circle with an obtuse angle
    const c = [112, 172], r = 96, t = 128 + n * 4, P = xy(...c, r, t);
    return `<path class="fl" d="${line(c, P, [P[0], c[1]])}Z"/><path d="${arc(...c, r, 0, 180)}M-10 172H220M112 190V52"/><path d="${line(c, P, [P[0], c[1]])}"/><path d="${arc(...c, 24, 0, t)}"/><circle class="dot" cx="${P[0]}" cy="${P[1]}" r="3.4"/>`;
  },
  circum(n) { // triangle in its circumscribed circle
    const c = [116, 128], r = 92, [A, B, C] = [100 + n * 9, 205, 334].map(d => xy(...c, r, d));
    return `<path class="fl" d="${line(A, B, C)}Z"/><circle cx="${c[0]}" cy="${c[1]}" r="${r}"/><path d="${line(A, B, C)}Z${line(c, C)}"/><circle class="dot" cx="${c[0]}" cy="${c[1]}" r="3"/>`;
  },
  bits(n) {
    let o = "", h = n * 7919 + 13;
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) { h = h * 1103515245 + 12345 & 0x7fffffff; o += `<circle class="${h >> 16 & 1 ? "dot" : ""}" cx="${32 + x * 31}" cy="${42 + y * 31}" r="9"/>`; }
    return o;
  },
  data(n) { return [38, 74, 118, 146, 104, 62, 30].map((v, i) => { const h = v + (i * n * 7) % 18; return `<path class="fl" d="M${10 + i * 27} 190v-${h}h21v${h}"/><path d="M${10 + i * 27} 190v-${h}h21v${h}"/>`; }).join("") + '<path d="M-5 190H210"/>'; },
  rings(n) { return [22, 44, 66, 88, 110, 132].map(r => `<circle cx="${130 - n * 3}" cy="110" r="${r}"/>`).join(""); },
};
export function figure(s) {
  const u = s.unit, k = s.subject === "情報" ? "bits" : /^データ|相関|分散/.test(u) ? "data" : /^鋭角|直角/.test(u) ? "right" : /^三角比の拡張|方程式|不等式/.test(u) ? "half" : /正弦|余弦|面積|三角形|外接|内接/.test(u) ? "circum" : "rings";
  return `<svg class="fig" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${FIG[k](s.round % 6)}</svg>`;
}
