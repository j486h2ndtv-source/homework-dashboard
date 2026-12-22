// Liquid Glass. The backdrop and every card are drawn on one canvas that scrolls with the page: each card bends the
// backdrop at its rim, splits it slightly into colours and catches light. Drawn again only when the layout changes.
// Without WebGL2 the cards fall back to the plain CSS glass in app.css.
const FS = `#version 300 es
precision highp float;
uniform sampler2D tex;uniform vec2 page;uniform vec4 box;uniform float rad,frost,mode,dark;in vec2 p;out vec4 o;
vec3 bg(vec2 q,float l){return textureLod(tex,vec2(q.x/page.x,q.y/(page.x*3.)),l).rgb;}
float sd(vec2 q){vec2 h=box.zw*.5,d=abs(q-box.xy-h)-h+rad;return length(max(d,0.))+min(max(d.x,d.y),0.)-rad;}
vec3 soft(vec2 q,float r,float l){vec3 c=bg(q,l)*2.;for(int i=0;i<8;i++){float a=float(i)*.7854;c+=bg(q+r*vec2(cos(a),sin(a)),l)+bg(q+r*1.9*vec2(cos(a+.39),sin(a+.39)),l+.6)*.6;}return c/14.8;}
void main(){
  if(mode<.5){o=vec4(bg(p,0.),1.);return;}
  float d=sd(p);
  float s=.17*exp(-pow(max(sd(p-vec2(0.,12.))+8.,0.)/17.,2.))+.07*exp(-max(sd(p-vec2(0.,1.5)),0.)/2.5);
  s*=1.+1.6*dark;vec3 sh=mix(vec3(.20,.30,.45),vec3(0.),dark);
  float in_=clamp(.5-d*OSS,0.,1.);
  if(in_<=0.){o=vec4(sh*s,s);return;}
  vec2 n=normalize(vec2(sd(p+vec2(.5,0.))-sd(p-vec2(.5,0.)),sd(p+vec2(0.,.5))-sd(p-vec2(0.,.5)))+1e-5);
  float w=min(24.,min(box.z,box.w)*.42),e=clamp(1.+d/w,0.,1.),b=1.-sqrt(1.-e*e*.985);
  vec2 off=-n*b*w*2.4;
  vec3 c;c.r=soft(p+off*.92,3.5,1.2).r;c.g=soft(p+off,3.5,1.2).g;c.b=soft(p+off*1.09,3.5,1.2).b;
  float f=frost*(1.-.72*smoothstep(.0,.9,e));
  c=mix(c,mix(vec3(1.),vec3(.115,.140,.185),dark),mix(f,min(f*1.15,.92),dark));
  c=mix(c,c*vec3(.80,.87,.95),.55*smoothstep(.55,1.,e)*(1.-smoothstep(.93,1.,e)));
  float L=dot(n,normalize(vec2(-.55,-.84)));
  float rim=smoothstep(1.7,.2,abs(d+1.1))*mix(1.,.62,dark),lit=pow(abs(L),2.2),k=mix(1.,.45,dark);
  c+=rim*(.18+.95*lit);
  c+=k*.16*smoothstep(.25,.95,e)*pow(max(L,0.),3.)+k*.10*smoothstep(.35,.95,e)*pow(max(-L,0.),4.);
  c-=.07*smoothstep(1.4,.0,abs(d+.2))*(1.-lit);
  o=vec4(mix(sh*s,min(c,1.),in_),mix(s,1.,in_));
}`;
const VS = `#version 300 es
uniform vec4 quad;uniform vec2 size;out vec2 p;void main(){vec2 v=vec2(gl_VertexID%2,gl_VertexID/2);p=quad.xy+v*quad.zw;gl_Position=vec4(p.x/size.x*2.-1.,1.-p.y/size.y*2.,0,1);}`;

const root = document.documentElement, app = document.getElementById("app"), cv = document.createElement("canvas");
cv.id = "glass"; cv.setAttribute("aria-hidden", "true");
const dark = matchMedia("(prefers-color-scheme: dark)");
let g = null, U = {}, img = null, tex = null, raf = 0;

function texture() {
  if (tex) g.deleteTexture(tex);
  tex = g.createTexture(); g.bindTexture(g.TEXTURE_2D, tex);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, img); g.generateMipmap(g.TEXTURE_2D);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.MIRRORED_REPEAT);
}

function init() {
  g = cv.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!g) return false;
  const pr = g.createProgram();
  for (const [t, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS.replace("OSS", "uS")]]) {
    const sh = g.createShader(t); g.shaderSource(sh, s.replace("uniform sampler2D tex;", "uniform sampler2D tex;uniform float uS;")); g.compileShader(sh); g.attachShader(pr, sh);
  }
  g.linkProgram(pr);
  if (!g.getProgramParameter(pr, g.LINK_STATUS)) { console.warn(g.getProgramInfoLog(pr)); return false; }
  g.useProgram(pr);
  for (const k of ["page", "box", "rad", "frost", "mode", "dark", "quad", "size", "uS"]) U[k] = g.getUniformLocation(pr, k);
  texture();
  g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
  return true;
}

function draw() {
  raf = 0;
  if (!g || g.isContextLost()) return;
  const w = root.clientWidth, h = Math.max(Math.ceil(app.getBoundingClientRect().bottom + scrollY), innerHeight);
  // Long pages lower the resolution instead of passing the size a phone can hold.
  const s = Math.min(devicePixelRatio || 1, 2, g.getParameter(g.MAX_RENDERBUFFER_SIZE) / h, Math.sqrt(12e6 / (w * h)));
  const W = Math.round(w * s), H = Math.round(h * s);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  cv.style.height = `${h}px`;
  g.viewport(0, 0, W, H); g.uniform2f(U.size, w, h); g.uniform2f(U.page, w, h); g.uniform1f(U.uS, s); g.uniform1f(U.dark, dark.matches ? 1 : 0);
  g.uniform1f(U.mode, 0); g.uniform4f(U.quad, 0, 0, w, h); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  g.uniform1f(U.mode, 1);
  for (const el of app.querySelectorAll(".card,.seg")) {
    const r = el.getBoundingClientRect(), x = r.left + scrollX, y = r.top + scrollY, m = 52;
    if (!r.width) continue;
    g.uniform4f(U.box, x, y, r.width, r.height);
    g.uniform1f(U.rad, Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r.height / 2));
    g.uniform1f(U.frost, el.classList.contains("prob") ? .8 : el.classList.contains("seg") ? .3 : .46);
    g.uniform4f(U.quad, x - m, y - m, r.width + 2 * m, r.height + 2 * m); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  }
}
export const glass = () => { raf ||= requestAnimationFrame(draw); };

const start = () => { if (init()) { document.body.prepend(cv); root.classList.add("lg"); draw(); } };
cv.addEventListener("webglcontextlost", e => { e.preventDefault(); g = tex = null; root.classList.remove("lg"); });
cv.addEventListener("webglcontextrestored", start);
new ResizeObserver(glass).observe(app);
addEventListener("resize", glass);
async function load() {
  const d = dark.matches, i = new Image();
  i.src = globalThis.TUTORING_GLASS?.[+d] || (d ? "img/glass-dark.jpg" : "img/glass.jpg");
  try { await i.decode(); } catch (e) { return console.warn("glass", e); }
  if (d !== dark.matches) return;
  img = i;
  if (g) { texture(); draw(); } else start();
}
dark.addEventListener("change", load);
load();
