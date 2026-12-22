import { connect } from "./store.js";
import { md, loadKatex } from "./md.js";
import { skyVars, sky, scene, figure, tone } from "./art.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STUDENT = "宮屋敷大晴", TUTOR = "小野瑛人";
const W = "日月火水木金土";
const SUBJECTS = ["英語", "数Ｉ", "数Ａ", "現国", "言文", "生物", "公共", "地理", "情報", "保健"];
const DEFAULT_RATE = 3000;

/* ---------- dates (all local, Japan) ---------- */
const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const at = (date, hm) => { const [h, m] = hm.split(":").map(Number); const d = pd(date); d.setHours(h, m); return d; };
const md2 = s => { const d = pd(s); return `${d.getMonth() + 1}/${d.getDate()}(${W[d.getDay()]})`; };
const dayDiff = (a, b) => Math.round((pd(a) - pd(b)) / 864e5);
const mins = hm => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const hm = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
const num = n => Number(n || 0).toLocaleString("ja-JP");
const hours = l => (mins(l.end) - mins(l.start)) / 60;
const rel = s => { const n = dayDiff(s, iso(new Date())); return n === 0 ? "今日" : n === 1 ? "明日" : n > 0 ? `${n}日後` : `${-n}日前`; };

/* ---------- icons ---------- */
const P = {
  today: '<rect x="4" y="5" width="16" height="15" rx="4"/><path d="M4 10h16M8.5 3v3.5M15.5 3v3.5"/><circle cx="12" cy="15" r="1.4" fill="currentColor" stroke="none"/>',
  home: '<circle cx="12" cy="12" r="8.5"/><path d="m8.4 12.3 2.5 2.5 4.8-5.2"/>',
  sched: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.4V12l3.2 2"/>',
  prob: '<path d="M6.8 3.8h7.4L19 8.6v9.6a2.4 2.4 0 0 1-2.4 2.4H7.4A2.4 2.4 0 0 1 5 18.2V5.6a1.8 1.8 0 0 1 1.8-1.8Z"/><path d="M14 4v5h5M8.7 13h6.6M8.7 16.5h4.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m5.5 12.5 4.3 4.3 8.7-9.6"/>',
  flag: '<path d="M6 21V4.5M6 5c4-2.5 7 2 12 0v8.5c-5 2-8-2.5-12 0"/>',
};
const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const chev = '<svg class="ic chev" viewBox="0 0 9 16" aria-hidden="true"><path d="m1.5 1.5 6 6.5-6 6.5"/></svg>';
const chevL = '<svg class="ic chev" style="transform:scaleX(-1)" viewBox="0 0 9 16" aria-hidden="true"><path d="m1.5 1.5 6 6.5-6 6.5"/></svg>';

// One day as a small sky: the higher the sun, the more of that day's cards are done.
const orb = rate => `<span class="orb" style="${skyVars(rate)}"><i></i></span>`;

/* ---------- state ---------- */
const S = { role: null, anki: null, ankiTutor: null, slots: null, exam: null, tasks: [], lessons: [], exams: [], sets: [], answers: [], settings: {} };
const UI = { tab: "today", seg: "plan", set: null, who: false, answers: true, hwMonth: null, hwDay: null, calMonth: null, calDay: null };
let store = null, frame = 0;
const tutor = () => S.role === "tutor";
const todayIso = () => iso(new Date());
const rate = () => S.settings.rate || DEFAULT_RATE;

/* ---------- derived ---------- */
const byTime = (a, b) => a.date.localeCompare(b.date) || String(a.start || "").localeCompare(b.start || "");
// Lessons come from the calendar once they have been held; nothing here guesses the next one.
const past = () => S.lessons.filter(l => at(l.date, l.end) <= new Date()).sort(byTime).reverse();

const freeSlots = () => (S.slots?.slots || []).map(s => ({ ...s, start: s.start || "00:00", end: s.end || "24:00" })).filter(s => at(s.date, s.end) > new Date()).sort(byTime);
const openTasks = () => S.tasks.filter(t => t.status !== "完了").sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
const doneTasks = () => S.tasks.filter(t => t.status === "完了").sort((a, b) => (b.due || "").localeCompare(a.due || ""));
const setsSorted = () => [...S.sets].sort((a, b) => b.date.localeCompare(a.date) || b.round - a.round);
const pct = r => Math.floor((r || 0) * 100);

function deadline(d) {
  const [h, m] = String(d.rollover || "4:00").split(":").map(Number);
  const now = new Date(), end = new Date(now); end.setHours(h, m || 0, 0, 0);
  if (end <= now) end.setDate(end.getDate() + 1);
  const n = Math.max(0, Math.floor((end - now) / 6e4));
  return `${Math.floor(n / 60)}時間${pad(n % 60)}分`;
}

/* ---------- shared pieces ---------- */
const card = (inner, cls = "") => `<div class="card ${cls}">${inner}</div>`;
const head = (t, right = "") => `<div class="h"><h2>${t}</h2>${right}</div>`;
const top = (title, eyebrow = "", btn = "") => `<header class="top"><div>${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ""}<h1 tabindex="-1">${title}</h1></div>${btn}</header>`;
const add = (act, label) => tutor() ? `<button class="round" data-act="${act}" aria-label="${label}">${ic("plus")}</button>` : "";
const dateBox = s => { const d = pd(s); return `<span class="date"><b class="n">${d.getDate()}</b><span>${d.getMonth() + 1}月 ${W[d.getDay()]}</span></span>`; };
const timeOf = s => s.allDay ? "終日" : `${s.start}~${s.end}`;

function taskRow(t) {
  const late = t.status !== "完了" && t.due && t.due < todayIso();
  const cls = t.status === "完了" ? "on" : t.status === "一部" ? "part" : "";
  const mark = `<i>${ic("check")}</i>`;
  const box = tutor()
    ? `<button class="check ${cls}" data-act="task-toggle" data-id="${esc(t.id)}" aria-pressed="${t.status === "完了"}" aria-label="${esc(t.title)}を${t.status === "完了" ? "未完了に戻す" : "完了にする"}">${mark}</button>`
    : `<span class="check ${cls}" role="img" aria-label="${esc(t.status)}">${mark}</span>`;
  const body = `<span class="t">${esc(t.title)}</span><span class="s">${esc(t.subject)}${t.due ? ` ･ ${md2(t.due)}まで` : ""}${t.status === "一部" ? " ･ 一部できた" : ""}</span>`;
  return `<li style="--in:58px" class="${t.status === "完了" ? "done" : ""}"><div class="row">${box}${tutor()
    ? `<button class="main" data-act="task-edit" data-id="${esc(t.id)}">${body}</button>` : `<span class="main">${body}</span>`}${late ? '<span class="tag bad">期限切れ</span>' : ""}</div></li>`;
}

function lessonRow(l) {
  return `<li style="--in:80px"><div class="row">${dateBox(l.date)}<span class="main"><span class="t n">${timeOf(l)}</span><span class="s">${esc(l.place || "場所未定")}</span></span><span class="v n">${hours(l)}時間</span></div></li>`;
}

// Hours of the day on one scale (9:00 to 24:00), for open time.
const X0 = 540, X1 = 1440, px = m => (Math.max(X0, Math.min(X1, m)) - X0) / (X1 - X0) * 100;
const span = (a, b) => `<i style="left:${px(a)}%;width:${Math.max(1, px(b) - px(a))}%"></i>`;
const scale = '<div class="scale" aria-hidden="true"><span></span><div>' + [9, 12, 15, 18, 21, 24].map(h => `<span class="n" style="left:${px(h * 60)}%">${h}</span>`).join("") + "</div></div>";
function slotRow(s) {
  return `<li style="--in:80px"><div class="row slot">${dateBox(s.date)}<span class="main"><span class="tl"><span class="t n">${timeOf(s)}</span><span class="s">${esc(s.place || "場所未定")}${s.note ? ` ･ ${esc(s.note)}` : ""}</span></span><span class="track">${span(mins(s.start), mins(s.end))}</span></span></div></li>`;
}

function book(s) {
  return `<button class="book" data-act="set-open" data-id="${esc(s.id)}"><span class="cover" style="${tone(s)}">${figure(s)}<span class="u">${esc(s.unit)}</span><b class="n"><small>No.</small>${s.round}</b></span>
    <span class="s n">${[s.range.replace("教科書 ", ""), `${s.problems.length}問`, md2(s.date)].filter(Boolean).map(x => `<span class="nb">${esc(x)}</span>`).join(" ･ ")}</span></button>`;
}
const shelf = (sets, cls = "") => sets.length ? `<div class="shelf ${cls}">${sets.map(book).join("")}</div>` : card('<p class="empty">まだ問題はありません。</p>');
const list = (rows, empty, before = "") => card(rows.length ? `${before}<ul class="list">${rows.join("")}</ul>` : `<p class="empty">${empty}</p>`);

/* ---------- pages ---------- */
function hero() {
  const d = S.anki, n = new Date(), date = `${n.getMonth() + 1}月${n.getDate()}日 ${W[n.getDay()]}曜日`;
  const t = d && (d.days.find(e => e.date === d.today) || { done: 0, left: 0, rate: 0 }), ok = t?.complete, p = ok ? 1 : t?.rate || 0;
  const cell = (k, v) => `<div><dt>${k}</dt><dd class="n">${v}</dd></div>`;
  return `<section class="sky" style="${skyVars(p)}">${scene(p)}<div class="in">${top("今日", date)}
    ${!d ? '<p class="count">Ankiの進み具合を読み込んでいます。</p>' : `<div class="count"><span>Anki</span><p class="n">${ok ? "<b>完了</b>" : `あと<b>${num(t.left)}</b>枚`}</p></div>
    <dl>${ok ? cell("今日", `${num(t.done)}枚`) + cell("連続達成", `${d.streak}日`) + cell("覚えてきた枚数", num(d.cards_learned))
    : cell("新規", num(t.left_new)) + cell("復習", num((t.left_review || 0) + (t.left_learn || 0))) + cell("締切まで", deadline(d))}</dl>
    <button class="cover-btn" data-act="tab" data-tab="home" aria-label="宿題を開く"></button>`}</div></section>`;
}
const setSky = () => { const d = S.anki, t = d?.days.find(e => e.date === d.today), c = UI.tab === "today" ? sky(t?.complete ? 1 : t?.rate)[0] : ""; document.querySelectorAll("meta[name=theme-color]").forEach(m => { m.dataset.c ||= m.content; m.content = c || m.dataset.c; }); };

function pToday() {
  const next = freeSlots()[0], ex = S.exam, open = openTasks(), sets = setsSorted();
  const left = ex ? dayDiff(ex.from, todayIso()) : null;
  const open1 = `<button class="fact" data-act="tab" data-tab="sched" data-seg="plan"><span class="cap">空いている時間</span>${next
    ? `<span class="big n">${rel(next.date)}</span><span class="s n">${md2(next.date)} ${timeOf(next)}<br>${esc(next.place || "場所未定")}</span><span class="track">${span(mins(next.start), mins(next.end))}</span>`
    : '<span class="big">なし</span><span class="s">登録されると表示</span>'}</button>`;
  const exam = `<button class="fact" data-act="tab" data-tab="sched" data-seg="exam"><span class="cap">${esc(ex?.title || "試験")}</span>${ex
    ? `<span class="big n">${left > 0 ? `あと${left}<small>日</small>` : dayDiff(ex.to, todayIso()) >= 0 ? "試験期間" : "終了"}</span><span class="s n">${md2(ex.from)}~${md2(ex.to)}</span>${days(left)}`
    : '<span class="big">未定</span><span class="s">日程が決まったら表示</span>'}</button>`;
  return `${hero()}<div class="over"><div class="facts">${open1}${exam}</div>
    <div class="cols split"><section>${head("Anki以外の宿題", open.length ? `<small class="n">残り${open.length}件</small>` : "")}${list(open.slice(0, 4).map(taskRow), "今はありません。")}</section>
    <section>${head("新しい問題", sets.length > 3 ? '<button class="link" data-act="tab" data-tab="prob">すべて見る</button>' : "")}${shelf(sets.slice(0, 3), "strip")}</section></div></div>`;
}
// One dot for every day left; Mondays are a little stronger, so weeks can be counted.
const days = n => n > 0 && n <= 120 ? `<span class="days" aria-hidden="true">${Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return `<i class="${d.getDay() === 1 ? "m" : ""}"></i>`; }).join("")}</span>` : "";

const shift = (m, n) => { const [y, mo] = m.split("-").map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
function monthGrid(m, cell) {
  const [y, mo] = m.split("-").map(Number), n = new Date(y, mo, 0).getDate(), lead = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
  return `<div class="cal">${[..."月火水木金土日"].map(w => `<span class="w">${w}</span>`).join("")}${"<span></span>".repeat(lead)}${Array.from({ length: n }, (_, i) => cell(`${m}-${pad(i + 1)}`, i + 1)).join("")}</div>`;
}
const monthHead = (m, act, prev, next) => { const [y, mo] = m.split("-"); return `<div class="mh"><b class="n">${y}年${+mo}月</b><div><button data-act="${act}" data-n="-1" aria-label="前の月" ${prev ? "" : "disabled"}>${chevL}</button><button data-act="${act}" data-n="1" aria-label="次の月" ${next ? "" : "disabled"}>${chev}</button></div></div>`; };

// The same view for both people; the tutor's day counts as done at a fixed number of cards.
function ankiView(d) {
  if (!d) return card('<p class="empty">Ankiの進み具合を読み込んでいます。</p>');
  const by = Object.fromEntries(d.days.map(e => [e.date, e]));
  const cur = d.today.slice(0, 7), first = d.tracking_since.slice(0, 7), m = UI.hwMonth || cur, sel = UI.hwDay || d.today;
  const cell = (s, i) => {
    const e = by[s], off = s > d.today || s < d.tracking_since;
    return off ? `<span class="o fut rg"><span class="orb none"></span><em class="n">${i}</em></span>`
      : `<button class="rg ${s === sel ? "sel" : ""} ${s === d.today ? "now" : ""}" data-act="hw-day" data-d="${s}" aria-label="${md2(s)} ${e ? pct(e.rate) : 0}%">${orb(e?.complete ? 1 : (e?.rate || 0) * .9)}<em class="n">${i}</em></button>`;
  };
  const e = by[sel] || { done: 0, rate: 0 };
  const last = d.days.slice(-14), max = Math.max(10, ...last.map(x => x.done || 0));
  const learned = d.cards_learned || 0, left = d.cards_new_left || 0, per = d.new_per_day || 50;
  const t = by[d.today] || {}, fin = pd(d.today); fin.setDate(fin.getDate() + Math.ceil(left / per) - (t.complete || !t.left_new ? 0 : 1));
  const f = iso(fin), before = S.exam ? dayDiff(S.exam.from, f) : null;
  return `<div class="cols"><div class="grid"><div class="stats"><div><b class="n">${d.streak}<small>日</small></b><span>連続達成</span></div><div><b class="n">${d.best_streak}<small>日</small></b><span>自己ベスト</span></div><div><b class="n">${pct(d.avg_rate)}<small>%</small></b><span>平均達成率</span></div></div>
    ${card(`${monthHead(m, "hw-month", m > first, m < cur)}${monthGrid(m, cell)}<div class="detail" aria-live="polite"><span class="n">${md2(sel)}</span><span class="n">${num(e.done)}枚 ･ ${e.complete ? "完了" : `${pct(e.rate)}%${sel === d.today ? "" : e.left != null ? ` (残り${num(e.left)}枚)` : ""}`}</span></div>`)}</div>
    <div class="grid" id="ankiR">${card(`<div class="mh"><b>毎日の枚数</b></div><div class="bars">${last.map(x => `<div><span class="n">${x.done || 0}</span><i style="${skyVars(x.complete ? 1 : (x.rate || 0) * .9)};height:${Math.round((x.done || 0) / max * 108)}px"></i><small class="n">${pd(x.date).getDate()}</small></div>`).join("")}</div>`)}
    ${card(`<span class="cap">覚えてきた枚数</span><span class="big n">${num(learned)}<small>枚</small></span><div class="meter"><i style="width:${learned + left ? learned / (learned + left) * 100 : 0}%"></i></div><p class="s n" style="color:var(--ink2);font-size:14px">${d.quota ? `${md2(d.tracking_since)}から${num(d.complete_days)}日完了しています。` : left ? `新規は残り${num(left)}枚。毎日続ければ${md2(f)}に終わります${before > 0 ? ` (試験の${before}日前)` : ""}。` : "新規カードはすべて終わっています。"}</p>`, "pad")}</div></div>
    <p class="note">太陽の高さがその日の達成率です。${d.quota ? `1日${num(d.quota)}枚で完了です。` : "その日のうちに一度でも新規と復習が0になれば完了です。"}日付は${esc(d.rollover)}に切り替わります。最終更新 ${stamp(d.updated)}</p>`;
}

function pHome() {
  if (UI.who) return `<button class="back" data-act="who" data-v="">${chev}宿題</button>${top("Anki", TUTOR)}${ankiView(S.ankiTutor)}`;
  const open = openTasks(), done = doneTasks();
  return top("宿題") + `<section class="tasks">${head("Anki以外の宿題", add("task-new", "宿題を追加"))}${list([...open, ...done.slice(0, 5)].map(taskRow), "今はありません。")}</section>
    <section>${head("Anki", `<small>${STUDENT}</small>`)}${ankiView(S.anki)}</section>
    ${S.ankiTutor ? `<p class="quiet"><button data-act="who" data-v="1">${TUTOR}のAnki</button></p>` : ""}`;
}
const stamp = t => { const d = new Date(t * 1000); return `${md2(iso(d))} ${d.getHours()}:${pad(d.getMinutes())}`; };

function pSched() {
  const segs = [["plan", "予定"], ["exam", "試験"], ...(tutor() ? [["fee", "授業料"]] : [])];
  const seg = segs.some(s => s[0] === UI.seg) ? UI.seg : "plan";
  const body = { plan: vPlan, exam: vExam, fee: vFee }[seg]();
  return top("日程") + `<div class="seg">${segs.map(([k, l]) => `<button data-act="seg" data-seg="${k}" aria-pressed="${k === seg}">${l}</button>`).join("")}</div>${body}`;
}

function vPlan() {
  const m = UI.calMonth || todayIso().slice(0, 7), free = freeSlots(), old = past(), ex = S.exam, sel = UI.calDay;
  const inExam = s => ex && s >= ex.from && s <= ex.to;
  const cell = (s, i) => {
    const L = S.lessons.some(l => l.date === s), F = free.some(l => l.date === s), E = inExam(s);
    const label = [L && "授業", F && "空き", E && "試験"].filter(Boolean).join("･");
    return `<button class="${s === sel ? "sel" : ""} ${s === todayIso() ? "now" : ""} ${s < todayIso() ? "fut" : ""}" data-act="cal-day" data-d="${s}" aria-pressed="${s === sel}" aria-label="${md2(s)} ${label}"><em class="n">${i}</em><span class="dots">${L ? "<i></i>" : ""}${F ? '<i class="av"></i>' : ""}${E ? '<i class="e"></i>' : ""}</span></button>`;
  };
  const cal = card(`${monthHead(m, "cal-month", true, true)}${monthGrid(m, cell)}<div class="key"><span><i></i>授業</span><span><i class="av"></i>空き</span><span><i class="e"></i>試験</span></div>`);
  const on = l => !sel || l.date === sel;
  const right = sel
    ? `${head(md2(sel), '<button class="link" data-act="cal-day" data-d="">すべて表示</button>')}${list([...S.lessons.filter(on).sort(byTime).map(lessonRow), ...free.filter(on).map(slotRow)], inExam(sel) ? "試験期間です。" : "この日の予定はありません。")}`
    : `${head("空いている時間")}${list(free.map(slotRow), "今は登録されていません。", scale)}`;
  const hist = !sel && old.length ? `${head("これまでの授業", `<small class="n">${old.length}回</small>`)}${list((UI.allPast ? old : old.slice(0, 5)).map(lessonRow))}${old.length > 5 && !UI.allPast ? '<div class="h" style="padding-top:12px"><button class="link" data-act="past-all">すべて見る</button></div>' : ""}` : "";
  return `<div class="plan"><div class="a">${cal}</div><div class="b">${right}</div><div class="c">${hist}</div></div>`;
}

function vExam() {
  const ex = S.exam, by = Object.fromEntries(S.exams.map(e => [e.id, e])), left = ex && dayDiff(ex.from, todayIso());
  const rows = SUBJECTS.map(s => ({ s, ...by[s] })).sort((a, b) => (a.date || "9").localeCompare(b.date || "9") || (a.start || "").localeCompare(b.start || ""));
  const row = r => {
    const when = r.date ? `${md2(r.date)}${r.start ? ` ${r.start}${r.end ? `~${r.end}` : ""}` : ""}` : "日時未定";
    const inner = `<span class="main"><span class="t">${esc(r.s)}</span><span class="s">${esc(r.range || "範囲未定")}</span></span><span class="v n">${when}</span>`;
    return `<li>${tutor() ? `<button class="row" data-act="exam-edit" data-id="${esc(r.s)}">${inner}${chev}</button>` : `<div class="row">${inner}</div>`}</li>`;
  };
  const box = ex ? `<span class="cap">${esc(ex.title)}</span><span class="big n">${left > 0 ? `あと${left}<small>日</small>` : dayDiff(ex.to, todayIso()) >= 0 ? "試験期間" : "終了"}</span><span class="s n">${md2(ex.from)}~${md2(ex.to)}</span>${days(left)}` : '<span class="cap">試験</span><span class="big">未定</span>';
  return `<div class="cols"><section>${tutor() ? `<button class="card sum" style="width:100%" data-act="exam-period">${box}</button>` : card(box, "sum")}</section><section>${head("科目と範囲")}${list(rows.map(row))}</section></div>`;
}

function vFee() {
  const g = {};
  for (const l of past()) (g[l.date.slice(0, 7)] ||= []).push(l);
  const cur = todayIso().slice(0, 7), yen = ls => ls.reduce((a, l) => a + hours(l) * rate(), 0), hr = ls => ls.reduce((a, l) => a + hours(l), 0);
  const top1 = Math.max(1, ...Object.values(g).map(yen));
  const now = g[cur] || [], rows = Object.keys(g).sort().reverse().filter(m => m !== cur);
  return `<div class="cols"><section>${card(`<span class="cap">${+cur.slice(5)}月 (今日まで)</span><span class="big n">${num(yen(now))}<small>円</small></span><span class="s n" style="color:var(--ink2)">${now.length}回 ･ ${hr(now)}時間</span>`, "sum")}</section>
    <section>${head("これまで")}${list(rows.map(m => `<li><div class="row"><span class="main"><span class="t n">${m.slice(0, 4)}年${+m.slice(5)}月</span><span class="s n">${g[m].length}回 ･ ${hr(g[m])}時間</span><span class="track fee">${`<i class="on" style="left:0;width:${yen(g[m]) / top1 * 100}%"></i>`}</span></span><span class="t n">${num(yen(g[m]))}円</span></div></li>`), "まだありません。")}
    <p class="note n">終わった授業を時給${num(rate())}円で計算しています。授業の時間は、授業OKカレンダーに登録した終わった予定から読んでいます。この画面は${TUTOR}のリンクだけに表示されます。</p></section></div>`;
}

function pProb() {
  if (UI.set) return vSet();
  const by = {};
  for (const s of setsSorted()) (by[`${s.subject}`] ||= []).push(s);
  const keys = SUBJECTS.filter(k => by[k]);
  return top("問題") + `<div>${keys.length ? keys.map(k => head(k, `<small class="n">${by[k].length}回分</small>`) + shelf(by[k])).join("") : card('<p class="empty">まだ問題はありません。</p>')}</div>`;
}

function vSet() {
  const s = S.sets.find(x => x.id === UI.set);
  if (!s) return top("問題");
  const back = `<button class="back" data-act="back">${chev}問題</button>`;
  const h = `<div class="banner" style="${tone(s)}">${figure(s)}${back}${top(esc(s.unit), `${esc(s.subject)} No.${s.round}`)}<p class="sub n">${esc([s.range, `全${s.problems.length}問`, md2(s.date)].filter(Boolean).join(" ･ "))}</p></div>`;
  if (!globalThis.katex) {
    loadKatex().then(render, () => { UI.katexFail = true; render(); });
    return h + card(`<p class="empty">${UI.katexFail ? "数式を読み込めませんでした。通信を確認して、開き直してください。" : "読み込んでいます。"}</p>`);
  }
  const a = tutor() && S.answers.find(x => x.id === s.id)?.problems;
  const show = a && UI.answers;
  return `${h}<div class="read">${a ? `<div class="seg"><button data-act="ans" data-v="" aria-pressed="${!show}">問題だけ</button><button data-act="ans" data-v="1" aria-pressed="${!!show}">解答付き</button></div>` : ""}
    ${s.problems.map(p => { const x = show && a[p.no]; return `<article class="card prob"><h3 class="n">問${p.no}</h3><div class="md">${md(p.question)}</div>${x
    ? `<div class="ans"><p class="cap">解答</p><div class="md">${md(x.solution)}</div><div class="fin"><p class="cap">答</p><div class="md">${md(x.answer)}</div></div>${x.note ? `<div class="fin"><p class="cap">注意</p><div class="md">${md(x.note)}</div></div>` : ""}</div>` : ""}</article>`; }).join("")}</div>`;
}

/* ---------- render ---------- */
const TABS = [["today", "今日", pToday], ["home", "宿題", pHome], ["sched", "日程", pSched], ["prob", "問題", pProb]];
function render() {
  cancelAnimationFrame(frame);
  if (!S.role) return;
  $("#nav").innerHTML = `${TABS.map(([k, l]) => `<button data-act="tab" data-tab="${k}" ${UI.tab === k ? 'aria-current="page"' : ""}>${ic(k)}<span>${l}</span></button>`).join("")}`;
  $("#nav").hidden = false;
  const f = document.activeElement?.closest?.("#app [data-act]"), again = f && `[data-act="${f.dataset.act}"]${["id", "d", "seg", "n", "v"].map(k => f.dataset[k] == null ? "" : `[data-${k}="${CSS.escape(f.dataset[k])}"]`).join("")}`;
  document.body.dataset.tab = UI.tab === "prob" && UI.set ? "set" : UI.tab; setSky();
  $("#app").innerHTML = TABS.find(t => t[0] === UI.tab)[2]();
  if (again) $(`#app ${again}`)?.focus({ preventScroll: true });
}
const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(render); };
function go(patch, push = true) {
  Object.assign(UI, patch);
  const st = { tab: UI.tab, seg: UI.seg, set: UI.set, who: UI.who };
  push ? history.pushState(st, "") : history.replaceState(st, "");
  render(); scrollTo(0, 0); $("h1")?.focus({ preventScroll: true });
}
addEventListener("popstate", e => { $("#sheet").close(); if (e.state) { Object.assign(UI, e.state); render(); } });

function gate(title, text) { $("#nav").hidden = true; $("#app").innerHTML = `<div class="gate"><b>${title}</b><p>${text}</p></div>`; }
let toastT;
function toast(s) { const t = $("#toast"); t.textContent = s; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2200); }

/* ---------- sheets ---------- */
let submit = null, del = null;
function sheet(title, body, { ok, onOk, onDel, delLabel = "削除" } = {}) {
  submit = onOk; del = onDel;
  $("#sheet").innerHTML = `<form method="dialog" novalidate><div class="sh"><button type="button" data-act="close" aria-label="閉じる">${ic("x")}</button><b id="sheetT">${title}</b><span></span></div>
    <div class="sb">${body}<p class="err" role="alert"></p>${ok ? `<button class="btn">${ok}</button>` : ""}${onDel ? `<button type="button" class="btn sec" data-act="del">${delLabel}</button>` : ""}</div></form>`;
  $("#sheet").showModal();
}
const field = (label, name, val = "", attr = 'type="text"') => `<li><label class="f"><span>${label}</span><input id="f-${name}" name="${name}" value="${esc(val)}" ${attr}></label></li>`;
const pick = (label, name, val, opts) => `<li><label class="f"><span>${label}</span><select id="f-${name}" name="${name}">${opts.map(o => `<option ${o === val ? "selected" : ""}>${o}</option>`).join("")}</select></label></li>`;
const area = (label, name, val = "") => `<li><label class="f"><span>${label}</span><textarea id="f-${name}" name="${name}" rows="2">${esc(val)}</textarea></label></li>`;
const fields = (...x) => card(`<ul class="list">${x.join("")}</ul>`);
const err = s => { $("#sheet .err").textContent = s; return false; };

function taskSheet(t) {
  sheet(t ? "宿題を編集" : "宿題を追加", fields(
    pick("科目", "subject", t?.subject || "数Ｉ", SUBJECTS), area("内容", "title", t?.title), field("期限", "due", t?.due, 'type="date"'), pick("状況", "status", t?.status || "未着手", ["未着手", "一部", "完了"])), {
    ok: t ? "保存" : "追加",
    onOk: v => v.title.trim() ? store.save("tasks", t?.id, { ...t, ...v, title: v.title.trim() }) : err("内容を入力してください。"),
    onDel: t && (() => store.remove("tasks", t.id)),
  });
}
function examSheet(s) {
  const e = S.exams.find(x => x.id === s) || {};
  sheet(esc(s), fields(field("日付", "date", e.date || "", `type="date"${S.exam ? ` min="${S.exam.from}" max="${S.exam.to}"` : ""}`), field("開始", "start", e.start, 'type="time"'), field("終了", "end", e.end, 'type="time"'), area("範囲", "range", e.range)), {
    ok: "保存", onOk: v => store.save("exams", s, v),
  });
}
function periodSheet() {
  const e = S.exam || {};
  sheet("試験期間", fields(field("名前", "title", e.title), field("初日", "from", e.from, 'type="date"'), field("最終日", "to", e.to, 'type="date"')), {
    ok: "保存", onOk: v => !v.title || !v.from || !v.to ? err("すべて入力してください。") : v.to < v.from ? err("最終日は初日以降にしてください。") : store.save("shared", "exam", v),
  });
}
/* ---------- actions ---------- */
const ACT = {
  tab: d => go({ tab: d.tab, set: null, who: false, hwDay: null, hwMonth: null, seg: d.seg || UI.seg }),
  seg: d => { UI.seg = d.seg; go({}, false); },
  "set-open": d => go({ tab: "prob", set: d.id }),
  back: () => go({ set: null }),
  ans: d => { UI.answers = !!d.v; render(); },
  "hw-day": d => { UI.hwDay = d.d; render(); },
  "hw-month": d => { UI.hwMonth = shift(UI.hwMonth || S.anki.today.slice(0, 7), +d.n); render(); },
  "cal-day": d => { UI.calDay = d.d === UI.calDay ? null : d.d || null; render(); },
  "cal-month": d => { UI.calMonth = shift(UI.calMonth || todayIso().slice(0, 7), +d.n); UI.calDay = null; render(); },
  "past-all": () => { UI.allPast = true; render(); },
  who: d => go({ who: !!d.v, hwDay: null, hwMonth: null }),
  close: () => $("#sheet").close(),
  del: async (_, b) => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "もう一度押すと消えます"; return; }
    await run(del); $("#sheet").close();
  },
  "task-new": () => taskSheet(),
  "task-edit": d => taskSheet(S.tasks.find(t => t.id === d.id)),
  "task-toggle": d => { const t = S.tasks.find(x => x.id === d.id); run(() => store.save("tasks", t.id, { ...t, status: t.status === "完了" ? "未着手" : "完了" })); },
  "exam-edit": d => examSheet(d.id),
  "exam-period": periodSheet,
};
async function run(fn, msg) {
  try { const r = await Promise.race([fn(), new Promise(ok => setTimeout(ok, 4000, "slow"))]); if (r === false) return false; toast(r === "slow" ? "通信が戻ったら保存します" : msg || "保存しました"); return true; }
  catch (e) { console.error(e); toast("保存できませんでした"); return false; }
}
document.addEventListener("click", e => {
  if (e.target === $("#sheet")) return $("#sheet").close();
  const b = e.target.closest("[data-act]");
  if (b) { ACT[b.dataset.act]({ ...b.dataset }, b); }
});
document.addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $(".btn", e.target); if (!submit || btn.disabled) return;
  btn.disabled = true;
  if (await run(() => submit(Object.fromEntries(new FormData(e.target))))) $("#sheet").close(); else btn.disabled = false;
});

/* ---------- start ---------- */
history.replaceState({ tab: UI.tab, seg: UI.seg, set: null, who: false }, "");
connect(patch => {
  if (patch.error) { console.error(patch.error); return toast("最新の情報を読み込めませんでした"); }
  Object.assign(S, patch); later();
}).then(s => { store = s; }, e => {
  console.error(e);
  if (e.code === "no-link") gate("専用リンクから開いてください", "LINEで届いた自分用のリンクを開くと、ここに表示されます。");
  else if (/auth\/(invalid|user|wrong)/.test(e.code)) gate("このリンクは使えなくなりました", "新しいリンクを受け取って、開き直してください。");
  else gate("読み込めませんでした", "通信を確認して、もう一度開いてください。");
});
setInterval(() => { if (!document.hidden && !$("#sheet").open) later(); }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) later(); });
