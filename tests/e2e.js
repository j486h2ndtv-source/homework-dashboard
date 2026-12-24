// End to end against the Firebase emulators: links, roles, rules, editing, publishing a problem set.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const assert = require("assert"), fs = require("fs"), http = require("http"), os = require("os"), path = require("path");
const root = path.join(__dirname, ".."), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tut-"));
const NODE = process.env.FIREBASE_NODE;
const env = { ...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2" };
const CONFIG = `export const SDK="https://www.gstatic.com/firebasejs/13.5.1";export const emulator=true;
export const firebaseConfig={apiKey:"demo",authDomain:"demo-tutoring.firebaseapp.com",projectId:"demo-tutoring"};`;

const set = { subject: "数Ｉ", term: "T3", round: 9, date: "2026-12-22", unit: "テスト用の単元", range: "教科書 p.1~2",
  sections: [{ title: "節", problems: [{ no: 1, type: "M4-定義", question: "$\\sqrt{2}$ を答えよ。\n\n<svg viewBox=\"0 0 10 10\" onload=\"window.pwned=1\"><path d=\"M0 0L9 9\"/></svg>", solution: "ひみつの解説", answer: "$1$" }] }] };

(async () => {
  const day = n => { const d = new Date(Date.now() + n * 864e5 + 9 * 36e5); return d.toISOString().slice(0, 10); };
  fs.writeFileSync(`${tmp}/sa.json`, JSON.stringify({ project_id: "demo-tutoring" }));
  const stats = { updated: 1, today: day(0), rollover: "04:00", tracking_since: day(-3), streak: 1, best_streak: 2, avg_rate: .5, cards_learned: 10, cards_new_left: 5, new_per_day: 5, quota: 200,
    subjects: [{ name: "言文", learned: 30, total: 90, done: 4, left_review: 7 }, { name: "情報", learned: 8, total: 80, done: 8, left_review: 0 }],
    days: [-3, -2, -1, 0].map(n => ({ date: day(n), done: 5, left: 5, left_new: 2, left_review: 3, rate: .5, complete: n === -1 })) };
  fs.writeFileSync(`${tmp}/seed.json`, JSON.stringify({ "shared/anki": { json: JSON.stringify(stats) }, "shared/ankiTutor": { json: JSON.stringify(stats) },
    "shared/slots": { slots: [{ date: day(3), start: "13:00", end: "21:00", place: "渋谷", note: "" }] }, "private/settings": { rate: 3000 },
    "lessons/past": { date: day(-2), start: "10:00", end: "12:00", place: "日吉", note: "" },
    "lessons/next": { date: day(4), start: "15:00", end: "18:00", place: "渋谷", note: "" } }));
  const py = (...a) => execFileSync("python3", a, { env, cwd: root, encoding: "utf8" });
  const links = JSON.parse(py("tools/setup.py", "init", `${tmp}/sa.json`, `${tmp}/seed.json`));

  // publish with the same script the skill uses
  fs.copyFileSync(`${root}/tools/build.py`, `${tmp}/build.py`);
  fs.writeFileSync(`${tmp}/set.json`, JSON.stringify(set));
  fs.writeFileSync(`${tmp}/tool.json`, JSON.stringify({ project: "demo-tutoring", apiKey: "demo", key: links.tutor.split(".").pop(),
    authHost: "http://127.0.0.1:9099/identitytoolkit.googleapis.com", storeHost: "http://127.0.0.1:8080" }));
  py(`${tmp}/build.py`, `${tmp}/set.json`);
  assert.equal(JSON.parse(fs.readFileSync(`${tmp}/history.json`)).sessions[0].id, "数Ｉ-T3-09");

  const srv = http.createServer((q, r) => {
    const p = q.url.split("?")[0], f = path.join(root, p === "/" ? "index.html" : p);
    if (p === "/js/config.js") return r.writeHead(200, { "Content-Type": TYPES[".js"] }).end(CONFIG);
    if (!fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "text/plain" }).end(fs.readFileSync(f));
  }).listen(8124);
  const b = await chromium.launch(), errs = [];
  const open = async hash => {
    const x = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Tokyo", locale: "ja-JP", reducedMotion: "reduce" });
    await x.route("https://www.gstatic.com/firebasejs/**", r => r.fulfill({ path: `${NODE}/firebase/${r.request().url().split("/").pop()}`, contentType: "text/javascript" }));
    const p = await x.newPage(); p.on("pageerror", e => errs.push(e.message));
    await p.goto(`http://localhost:8124/${hash}`); return p;
  };
  const hash = l => l.slice(l.indexOf("#"));

  const no = await open(""); await no.getByText("専用リンクから開いてください").waitFor();
  const bad = await open("#k=student.aaaaaaaaaaaaaaaaaaaaaaaaaaaa"); await bad.getByText("使えなくなりました").waitFor();

  const [t, s, parent] = await Promise.all([links.tutor, links.student, links.parent].map(l => open(hash(l))));
  const tab = (p, k) => p.click(`.nav [data-tab=${k}]`);
  assert.equal(await parent.locator(".hero a.ext").getAttribute("href"), "https://ankiweb.net/decks");
  await parent.locator(".huge", { hasText: /^5枚のこり$/ }).waitFor();

  for (const p of [t, s]) await p.locator(".tile", { hasText: "次の授業" }).filter({ hasText: "4日後" }).filter({ hasText: "15:00~18:00" }).waitFor();

  // homework: the tutor adds, the student sees it live but has no controls
  await tab(t, "home"); await t.click("[data-act=task-new]"); await t.fill("[name=title]", "<b>問題集</b> p.5"); await t.fill("[name=due]", day(-1)); await t.click("dialog .btn");
  await tab(s, "home"); await s.locator(".subs .card", { hasText: "言文" }).filter({ hasText: "復習 残り7枚" }).filter({ hasText: "覚えた 30 / 90枚" }).waitFor(); await s.locator(".subs .card", { hasText: "情報" }).getByText("復習は完了").waitFor();
  await s.getByText("全科目合わせてあと2枚").waitFor();
  await s.getByText("<b>問題集</b> p.5").waitFor(); await s.getByText("期限切れ").waitFor();
  assert.equal(await s.locator("[data-act^=task-], [data-act^=lesson-], .round").count(), 0);
  await t.click("[data-act=task-toggle]"); await s.locator(".check.on").waitFor();

  // schedule: open times for everyone, held lessons, and the fee for the tutor only; nothing to edit
  for (const p of [t, s]) { await tab(p, "sched"); await p.getByText("13:00~21:00").waitFor(); await p.getByText("10:00~12:00").waitFor(); await p.getByText("15:00~18:00").waitFor(); assert.equal(await p.locator("[data-act^=lesson-]").count(), 0); }
  assert.equal(await s.getByText("授業料").count(), 0);
  await t.click("[data-seg=fee]"); const fee = await t.innerText("#app"); assert(fee.includes("6,000"), fee);

  // the tutor's own Anki has the same view behind a small link
  await tab(s, "home"); await s.click("[data-act=who]"); await s.locator("h1").getByText("Anki").waitFor(); assert.equal(await s.locator(".bars").count(), 1);
  await s.goBack(); await s.locator("h1").getByText("宿題", { exact: true }).waitFor();

  // problems: math renders, svg is cleaned, solutions only for the tutor
  for (const p of [t, s]) { await tab(p, "prob"); await p.click("[data-act=set-open]"); await p.locator(".katex").first().waitFor(); }
  assert.equal(await s.evaluate(() => window.pwned), undefined);
  await t.getByText("ひみつの解説").waitFor(); assert.equal(await s.getByText("ひみつの解説").count(), 0);
  // one at a time: the tutor opens the answer by hand, the student has no way to
  for (const p of [t, s]) { await p.click(".act [data-act=focus]"); await p.locator(".fbar").getByText("1 / 1").waitFor(); }
  assert.equal(await s.locator("[data-act=bare]").count(), 0); await t.getByText("ひみつの解説").waitFor();
  await t.click("[data-act=bare]"); await t.getByText("ひみつの解説").waitFor({ state: "hidden" }); await t.click("[data-act=bare]"); await t.getByText("ひみつの解説").waitFor();
  await s.goBack(); await s.locator(".act [data-act=focus]").waitFor();
  await s.goBack(); await s.locator("h1").getByText("問題", { exact: true }).waitFor();

  // rules: straight to the database, without the page
  const sign = async l => { const m = hash(l).match(/k=(\w+)\.(.+)/); const r = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `${m[1]}@tutoring.example`, password: m[2], returnSecureToken: true }) }); return (await r.json()).idToken; };
  const db = "http://127.0.0.1:8080/v1/projects/demo-tutoring/databases/(default)/documents";
  const code = async (tok, p, method = "GET") => (await fetch(`${db}/${p}`, { method, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: method === "PATCH" ? '{"fields":{}}' : undefined })).status;
  for (const l of [links.student, links.parent]) {
    const tok = await sign(l);
    assert.equal(await code(tok, "tasks"), 200);
    for (const p of ["answers", "private/settings", "roles"]) assert.equal(await code(tok, p), 403, p);
    for (const p of ["tasks/x", "lessons/x", "shared/exam", "sets/x", "roles/x"]) assert.equal(await code(tok, p, "PATCH"), 403, p);
  }
  assert.equal(await code(await sign(links.tutor), "lessons/x", "PATCH"), 403);
  for (const p of ["tasks", "sets", "shared/anki"]) assert.equal(await code(null, p), 403, p);

  // a renewed link shuts the old one out
  const renewed = py("tools/setup.py", "links", `${tmp}/sa.json`, "student").trim();
  await (await open(hash(links.student))).getByText("使えなくなりました").waitFor();
  await (await open(hash(renewed))).locator("#nav button").first().waitFor();
  await s.goto("about:blank"); await s.goto(`http://localhost:8124/${hash(renewed)}`);
  await tab(s, "home"); await s.getByText("<b>問題集</b> p.5").waitFor();
  assert.equal(await s.evaluate(() => localStorage.getItem("link")), renewed.split(".").pop());
  assert.deepEqual(errs, []);
  await b.close(); srv.close(); console.log("e2e passed");
})().catch(e => { console.error(e); process.exit(1); });
