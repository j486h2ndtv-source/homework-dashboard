// Data layer. Firestore in production; an in-memory copy when window.TUTORING_DEMO is set (preview and tests).
import { firebaseConfig, SDK, emulator } from "./config.js";

const SHARED = ["anki", "ankiTutor", "slots", "exam"];
const LISTS = ["tasks", "lessons", "exams", "sets"];

function demo(on) {
  const d = structuredClone(globalThis.TUTORING_DEMO);
  const role = d.role || "tutor";
  delete d.role;
  if (role !== "tutor") { delete d.answers; delete d.settings; }
  on({ role, ...d });
  addEventListener("tutoring-role", e => on({ role: e.detail }));
  addEventListener("tutoring-patch", e => on(e.detail));
  const rows = {};
  const emit = c => on({ [c]: [...rows[c].values()] });
  for (const c of [...LISTS, "answers"]) rows[c] = new Map((d[c] || []).map(x => [x.id, x]));
  let n = 0;
  return {
    async save(col, id, data) {
      if (col === "shared") return on({ [id]: data });
      id ||= `new${++n}`;
      rows[col].set(id, { ...data, id }); emit(col);
    },
    async remove(col, id) { rows[col].delete(id); emit(col); },
  };
}

// The personal link carries "#k=<role>.<secret>". It stays in the address so that "Add to Home Screen" keeps working.
function keyFromLink() {
  const m = /[#&]k=(tutor|student|parent)\.([\w-]{20,})/.exec(location.hash);
  return m && { role: m[1], secret: m[2] };
}

export async function connect(on) {
  if (globalThis.TUTORING_DEMO) return demo(on);
  const key = keyFromLink();
  // Opening another link in a tab that already shows the page only changes the hash, so load again with the new link.
  addEventListener("hashchange", () => { if (keyFromLink()) location.reload(); });
  const [{ initializeApp }, A, F] = await Promise.all(
    ["app", "auth", "firestore"].map(m => import(`${SDK}/firebase-${m}.js`)));
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, {
    localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
  });
  if (emulator) {
    A.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    F.connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }
  await auth.authStateReady();
  const mail = r => `${r}@tutoring.example`;
  // Sign in again when the link changed: a renewed link must replace a session made with the old one.
  if (key && (auth.currentUser?.email !== mail(key.role) || localStorage.getItem("link") !== key.secret)) {
    await A.signInWithEmailAndPassword(auth, mail(key.role), key.secret);
    localStorage.setItem("link", key.secret);
  }
  if (!auth.currentUser) throw Object.assign(new Error("no link"), { code: "no-link" });
  const role = auth.currentUser.email.split("@")[0];
  on({ role });

  const fail = e => on({ error: e.code || String(e) });
  for (const id of SHARED) F.onSnapshot(F.doc(db, "shared", id), s => {
    if (!s.exists()) return;
    const v = s.data();
    on({ [id]: v.json ? JSON.parse(v.json) : v });
  }, fail);
  const lists = role === "tutor" ? [...LISTS, "answers"] : LISTS;
  for (const c of lists) F.onSnapshot(F.collection(db, c), s => on({ [c]: s.docs.map(x => ({ ...x.data(), id: x.id })) }), fail);
  if (role === "tutor") F.onSnapshot(F.doc(db, "private", "settings"), s => s.exists() && on({ settings: s.data() }), fail);

  return {
    save(col, id, data) {
      const { id: _, ...rest } = data;
      return id ? F.setDoc(F.doc(db, col, id), rest) : F.addDoc(F.collection(db, col), rest);
    },
    remove: (col, id) => F.deleteDoc(F.doc(db, col, id)),
  };
}
