// Liquid Glass over a backdrop that stays still (#back in app.css). The cards are drawn on a canvas that scrolls with
// the page, so their edges never slip from the text; only the picture bent inside them is redrawn while scrolling.
// Each card bends the backdrop at its rim, splits it slightly into colours and catches light.
// Without WebGL2 the cards fall back to the plain CSS glass in app.css.
const FS = `#version 300 es
precision highp float;
uniform sampler2D tex;uniform vec4 box;uniform vec2 light;uniform float uS,vw,scr,rad,frost,dark,al;in vec2 p;out vec4 o;
vec3 bg(vec2 q,float l){return textureLod(tex,vec2(q.x/vw,(q.y-scr)/(vw*3.)),l).rgb;}
float sd(vec2 q){vec2 h=box.zw*.5,d=abs(q-box.xy-h)-h+rad;return length(max(d,0.))+min(max(d.x,d.y),0.)-rad;}
vec3 soft(vec2 q,float r,float l){vec3 c=bg(q,l)*2.;for(int i=0;i<8;i++){float a=float(i)*.7854;c+=bg(q+r*vec2(cos(a),sin(a)),l)+bg(q+r*1.9*vec2(cos(a+.39),sin(a+.39)),l+.6)*.6;}return c/14.8;}
void main(){
  float d=sd(p);
  float s=.17*exp(-pow(max(sd(p-vec2(0.,12.))+8.,0.)/17.,2.))+.07*exp(-max(sd(p-vec2(0.,1.5)),0.)/2.5);
  s*=1.+1.6*dark;vec3 sh=mix(vec3(.20,.30,.45),vec3(0.),dark);
  float in_=clamp(.5-d*uS,0.,1.);
  if(in_<=0.){o=vec4(sh*s,s)*al;return;}
  vec2 n=normalize(vec2(sd(p+vec2(.5,0.))-sd(p-vec2(.5,0.)),sd(p+vec2(0.,.5))-sd(p-vec2(0.,.5)))+1e-5);
  float w=min(24.,min(box.z,box.w)*.42),e=clamp(1.+d/w,0.,1.),b=1.-sqrt(1.-e*e*.985);
  vec2 off=-n*b*w*2.4;
  vec3 c=soft(p+off,3.5,1.2);if(e>.05){c.r=soft(p+off*.92,3.5,1.2).r;c.b=soft(p+off*1.09,3.5,1.2).b;}
  float f=frost*(1.-.72*smoothstep(.0,.9,e));
  c=mix(c,mix(vec3(1.),vec3(.115,.140,.185),dark),mix(f,min(f*1.15,.92),dark));
  c=mix(c,c*vec3(.80,.87,.95),.55*smoothstep(.55,1.,e)*(1.-smoothstep(.93,1.,e)));
  float L=dot(n,light);
  float rim=smoothstep(1.7,.2,abs(d+1.1))*mix(1.,.62,dark),lit=pow(abs(L),2.2),k=mix(1.,.45,dark);
  c+=rim*(.18+.95*lit);
  c+=k*.16*smoothstep(.25,.95,e)*pow(max(L,0.),3.)+k*.10*smoothstep(.35,.95,e)*pow(max(-L,0.),4.);
  c-=.07*smoothstep(1.4,.0,abs(d+.2))*(1.-lit);
  o=vec4(mix(sh*s,min(c,1.),in_),mix(s,1.,in_))*al;
}`;
const VS = `#version 300 es
uniform vec4 quad;uniform vec2 size;uniform float org;out vec2 p;void main(){vec2 v=vec2(gl_VertexID%2,gl_VertexID/2);p=quad.xy+v*quad.zw;gl_Position=vec4(p.x/size.x*2.-1.,1.-(p.y-org)/size.y*2.,0,1);}`;

const root = document.documentElement, app = document.getElementById("app"), cv = document.createElement("canvas");
cv.id = "glass"; cv.setAttribute("aria-hidden", "true");
const dark = matchMedia("(prefers-color-scheme: dark)"), still = matchMedia("(prefers-reduced-motion: reduce)");
const UNIFORMS = ["box", "light", "uS", "vw", "scr", "rad", "frost", "dark", "al", "quad", "size", "org"];
let g = null, U = {}, img = null, tex = null, raf = 0;
let boxes = [], pageH = 0, stale = true, liveUntil = 0;   // measured cards (page coordinates)
let top = 0, tall = 0, scale = 1;                          // the part of the page the canvas covers
let quality = 1, slow = 0, lastT = 0, tilt = 0, tiltTo = 0;

function texture() {
  if (tex) g.deleteTexture(tex);
  tex = g.createTexture(); g.bindTexture(g.TEXTURE_2D, tex);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, img); g.generateMipmap(g.TEXTURE_2D);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.MIRRORED_REPEAT);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.MIRRORED_REPEAT);
}

function init() {
  g = cv.getContext("webgl2", { antialias: false, depth: false });
  if (!g) return false;
  const pr = g.createProgram();
  for (const [t, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) {
    const sh = g.createShader(t); g.shaderSource(sh, s); g.compileShader(sh); g.attachShader(pr, sh);
  }
  g.linkProgram(pr);
  if (!g.getProgramParameter(pr, g.LINK_STATUS)) { console.warn(g.getProgramInfoLog(pr)); return false; }
  g.useProgram(pr);
  for (const k of UNIFORMS) U[k] = g.getUniformLocation(pr, k);
  texture();
  g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
  return true;
}

function measure() {
  stale = false;
  pageH = Math.max(Math.ceil(app.getBoundingClientRect().bottom + scrollY), innerHeight);
  boxes = [];
  for (const el of app.querySelectorAll(".card,.seg")) {
    const r = el.getBoundingClientRect(), c = getComputedStyle(el);
    if (!r.width) continue;
    boxes.push({ x: r.left, y: r.top + scrollY, w: r.width, h: r.height, a: +c.opacity,
      r: Math.min(parseFloat(c.borderTopLeftRadius) || 0, r.height / 2),
      f: el.classList.contains("prob") ? .8 : el.classList.contains("seg") ? .3 : .46 });
  }
}

// The canvas is a little taller than the screen and moves only when the screen is about to leave it.
function place(w) {
  const vh = innerHeight, h = Math.min(pageH, Math.ceil(vh * 1.6)), y = Math.max(0, Math.min(scrollY, pageH - vh));
  const s = Math.min(devicePixelRatio || 1, 2, Math.sqrt(9e6 / (w * h))) * quality;
  const W = Math.round(w * s), H = Math.round(h * s);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; cv.style.height = `${h}px`; }
  if (h !== tall || y < top + Math.min(top, vh * .1) || y + vh > top + h - Math.min(pageH - top - h, vh * .1)) {
    top = Math.round(Math.max(0, Math.min(y - (h - vh) / 2, pageH - h)));
    cv.style.top = `${top}px`;
  }
  tall = h; scale = s;
}

function draw(now) {
  raf = 0;
  if (!g || g.isContextLost()) return;
  const live = now < liveUntil, dt = now - lastT; lastT = now;
  // A device that cannot keep up while things move gets a coarser canvas once, instead of a jerky one.
  if (dt < 100 && quality === 1) { slow = dt > 24 ? slow + 1 : Math.max(0, slow - 1); if (slow > 24) quality = .66; }
  if (stale || live) measure();
  const w = root.clientWidth;
  place(w);
  tilt += (tiltTo - tilt) * .14;
  const turning = Math.abs(tiltTo - tilt) > .004;
  const a = -2.15 + tilt + (still.matches ? 0 : Math.max(-1, Math.min(1.6, scrollY / innerHeight)) * .45);
  g.viewport(0, 0, cv.width, cv.height); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
  g.uniform2f(U.size, w, tall); g.uniform1f(U.org, top); g.uniform1f(U.vw, w); g.uniform1f(U.scr, scrollY);
  g.uniform1f(U.uS, scale); g.uniform1f(U.dark, dark.matches ? 1 : 0); g.uniform2f(U.light, Math.cos(a), Math.sin(a));
  for (const b of boxes) {
    const m = 52;
    if (!b.a || b.y - m > top + tall || b.y + b.h + m < top) continue;
    g.uniform4f(U.box, b.x, b.y, b.w, b.h); g.uniform1f(U.rad, b.r); g.uniform1f(U.frost, b.f); g.uniform1f(U.al, b.a);
    g.uniform4f(U.quad, b.x - m, b.y - m, b.w + 2 * m, b.h + 2 * m); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  }
  if (live) stale = true;
  if (live || turning) ask();
}
const ask = () => { raf ||= requestAnimationFrame(draw); };
// Call after the layout changed. With a time, the cards are followed for that long while they move.
export const glass = (ms = 0) => { stale = true; liveUntil = Math.max(liveUntil, performance.now() + ms); ask(); };

const start = () => { if (init()) { document.body.prepend(cv); root.classList.add("lg"); stale = true; ask(); } };
cv.addEventListener("webglcontextlost", e => { e.preventDefault(); g = tex = null; root.classList.remove("lg"); });
cv.addEventListener("webglcontextrestored", start);
new ResizeObserver(() => glass()).observe(app);
addEventListener("resize", () => glass());
addEventListener("scroll", ask, { passive: true });
// With a mouse, the light on the rims follows the pointer.
addEventListener("pointermove", e => {
  if (e.pointerType !== "mouse" || still.matches) return;
  tiltTo = (e.clientX / innerWidth - .5) * 1.5; ask();
}, { passive: true });
async function load() {
  const d = dark.matches, i = new Image();
  i.src = globalThis.TUTORING_GLASS?.[+d] || (d ? "img/glass-dark.jpg" : "img/glass.jpg");
  try { await i.decode(); } catch (e) { return console.warn("glass", e); }
  if (d !== dark.matches) return;
  img = i;
  if (g) { texture(); ask(); } else start();
}
dark.addEventListener("change", load);
load();
