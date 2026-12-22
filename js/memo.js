// Small things this device remembers. Where storage is closed (some embedded or private pages) they last until the page is left.
const held = new Map();
export const memo = {
  get(k) { try { return localStorage.getItem(k); } catch { return held.get(k) ?? null; } },
  set(k, v) { held.set(k, v); try { localStorage.setItem(k, v); } catch { /* kept above */ } },
};
