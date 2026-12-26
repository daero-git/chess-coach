// Saved data. Games live in IndexedDB on this device; settings and practice results in localStorage.
// Sync (optional) works like the French app: a secret gist, using a GitHub token that can only edit gists.
import { setLevels, SUM_V, summarise } from './core.js';
const KEY = 'chessCoach', FILE = 'chess-coach.json';
export const S = { user: { cc: '', li: '', t: 0 }, cur: {}, pr: {}, del: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
export const games = new Map();
export const saveS = () => localStorage.setItem(KEY, JSON.stringify(S));
let db, book = null;
const wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function open(bookFn, onStep) {
  book = bookFn; const r = indexedDB.open(KEY, 1); r.onupgradeneeded = () => r.result.createObjectStore('games', { keyPath: 'id' }); db = await wait(r);
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  const all = await wait(db.transaction('games').objectStore('games').getAll()), old = await fillAll(all, onStep); if (old.length) await put(old); for (const g of all) games.set(g.id, g); setLevels(all);
}
// (Re)build the summary when it is missing or from an older version of the app.
export function fill(g) { if (!g.an || (g.sum && g.sum.v === SUM_V)) return false; try { g.sum = summarise(g, book); } catch (e) { delete g.an; delete g.sum; } return true; }
// The same for many games, letting the screen breathe. Returns the ones that changed.
async function fillAll(L, onStep) { const ch = []; for (let i = 0; i < L.length; i++) if (fill(L[i])) { ch.push(L[i]); if (ch.length % 10 === 0) { onStep?.(i, L.length); await new Promise(ok => setTimeout(ok)); } } return ch; }
export function put(list) {
  return new Promise((ok, no) => { const t = db.transaction('games', 'readwrite'), s = t.objectStore('games'); for (const g of list) { games.set(g.id, g); s.put(g); } t.oncomplete = () => { setLevels([...games.values()]); ok(); }; t.onerror = t.onabort = () => no(t.error); });
}
export async function remove(id) { S.del[id] = Date.now(); saveS(); games.delete(id); await wait(db.transaction('games', 'readwrite').objectStore('games').delete(id)); }
export async function addNew(list) {
  // Chess.com adds its own accuracy once a game has been reviewed there, so it can turn up later.
  const late = list.filter(g => g.ref && games.has(g.id) && !games.get(g.id).ref).map(g => { const h = games.get(g.id); h.ref = g.ref; if (h.sum) h.sum.acc = { ...g.ref }; return h; }); if (late.length) await put(late);
  const n = list.filter(g => !games.has(g.id) && !S.del[g.id]); if (n.length) await put(n); return n.length;
}

// ---------- Backup and merge ----------
// `full` keeps the summaries too: a bigger file, but it restores at once. Sync leaves them out.
export const dump = (full = false) => ({ app: 'chess-coach', v: 1, user: S.user, pr: S.pr, del: S.del, games: [...games.values()].map(({ sum, ...g }) => (full && sum ? { ...g, sum } : g)) });
export async function merge(d) {
  if (d.app !== 'chess-coach' || !Array.isArray(d.games)) throw new Error('This is not a Chess Coach backup file');
  Object.assign(S.del, d.del || {}); for (const id of Object.keys(d.del || {})) if (games.has(id)) await remove(id);
  await fillAll(d.games); const ch = []; let added = 0;
  for (const g of d.games) { const have = games.get(g.id); if (S.del[g.id]) continue; if (!have) { ch.push(g); added++; } else if (!have.an && g.an && g.sans === have.sans) { have.an = g.an; have.sum = g.sum; ch.push(have); } }
  if (ch.length) await put(ch);
  for (const [k, v] of Object.entries(d.pr || {})) if (!S.pr[k] || v.t > S.pr[k].t) S.pr[k] = v;
  if (d.user && (d.user.t || 0) > (S.user.t || 0)) { S.user = d.user; S.cur = {}; }
  saveS(); return { added, changed: ch.length };
}

// ---------- Sync ----------
export const sync = { msg: '', busy: false, on: () => !!localStorage.getItem(KEY + 'Token') };
export const setToken = t => { if (t) localStorage.setItem(KEY + 'Token', t); else localStorage.removeItem(KEY + 'Token'); localStorage.removeItem(KEY + 'Gist'); };
async function gh(path, method = 'GET', body) {
  const r = await fetch('https://api.github.com' + path, { method, cache: 'no-store', body: body && JSON.stringify(body), headers: { Authorization: 'Bearer ' + localStorage.getItem(KEY + 'Token'), Accept: 'application/vnd.github+json' } });
  if (r.status === 401) throw new Error('GitHub rejected the token (expired or mistyped?)');
  if (r.status === 403) throw new Error('the token is missing the “gist” permission');
  return r;
}
const okJson = async r => { if (!r.ok) throw new Error('GitHub error ' + r.status); return r.json(); };
async function gistId() {
  const id = localStorage.getItem(KEY + 'Gist'); if (id) return id; let hit;
  for (let p = 1; p <= 10 && !hit; p++) { const L = await okJson(await gh(`/gists?per_page=100&page=${p}`)); hit = L.find(x => x.files[FILE]); if (L.length < 100) break; }
  if (!hit) hit = await okJson(await gh('/gists', 'POST', { description: 'Chess Coach progress (sync, private)', public: false, files: { [FILE]: { content: JSON.stringify(dump()) } } }));
  localStorage.setItem(KEY + 'Gist', hit.id); return hit.id;
}
const mark = d => JSON.stringify([d.games.map(g => g.id + (g.an ? 1 : 0)).sort(), Object.entries(d.pr || {}).map(([k, v]) => k + v.t).sort(), d.user, Object.keys(d.del || {}).sort()]);
export async function syncNow() {
  if (!sync.on() || sync.busy) return null; sync.busy = true; let res = null;
  try {
    let id = await gistId(), r = await gh('/gists/' + id); if (r.status === 404) { localStorage.removeItem(KEY + 'Gist'); id = await gistId(); r = await gh('/gists/' + id); }
    const f = (await okJson(r)).files[FILE], txt = f ? (f.truncated ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content) : '';
    const remote = txt ? JSON.parse(txt) : { app: 'chess-coach', games: [] }; res = await merge(remote);
    const mine = dump(); if (mark(mine) !== mark(remote)) await okJson(await gh('/gists/' + id, 'PATCH', { files: { [FILE]: { content: JSON.stringify(mine) } } }));
    sync.msg = 'Synced ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (e) { sync.msg = /token/.test(e.message) ? 'Sync stopped: ' + e.message : 'Sync failed for now. Everything is still saved on this device.'; }
  sync.busy = false; return res;
}
