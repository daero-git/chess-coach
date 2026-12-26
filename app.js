// Chess Coach: screens and background work. Analysis lives in core.js, wording in coach.js, saved data in store.js.
import { Chess } from './lib/chess.js';
import { analyse, BAD, fmtScore, hashId, isMate, makeBook, mean, parseGame, splitPgn, winPct } from './core.js';
import { insights, KIND, moments, note, outcome, sanLine, story, THEME } from './coach.js';
import { addNew, dump, fill, games, merge, open, put, remove, S, saveS, setToken, sync, syncNow } from './store.js';
import { chesscom, lichess } from './sources.js';
import { evaluate } from './engine.js';

const $app = document.getElementById('app'), $ = s => $app.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const day = t => (t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
const list = () => [...games.values()].sort((a, b) => (b.t || 0) - (a.t || 0));
const myLv = g => g.sum?.lvl[g.me] ?? null, opp = g => (g.me === 'b' ? g.white : g.black);
const band = v => (v == null ? 'none' : v < 500 ? 'b1' : v < 900 ? 'b2' : v < 1400 ? 'b3' : 'b4');
const icon = k => `<span class="k ${k}" aria-hidden="true">${KIND[k].i}</span>`;
let toastT; function toast(m) { const t = document.getElementById('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3500); }
const UI = { filter: 'all', show: 30, span: 30, status: '', job: null };

// ---------- Background work: fetch, then analyse newest first ----------
let pulling = false;
async function pull(loud) {
  if (pulling || (!S.user.cc && !S.user.li)) return; pulling = true; let n = 0; const errs = [];
  for (const [k, fn, name] of [['cc', chesscom, 'Chess.com'], ['li', lichess, 'Lichess']]) {
    if (!S.user[k]) continue; UI.status = `Checking ${name}…`; statusLine();
    try { S.cur[k] = await fn(S.user[k], S.cur[k], async L => { n += await addNew(L); refresh(); }); saveS(); } catch (e) { errs.push(e.message); }
  }
  pulling = false; UI.status = errs.join(' · '); if (n || errs.length) refresh(); statusLine();
  if (loud || n) toast(errs.length ? errs[0] : n ? `${n} new game${n > 1 ? 's' : ''}` : 'You’re up to date');
  work();
}
// Background work redraws only screens where nothing is being typed or solved.
function refresh() { const r = route(); if (['games', 'progress'].includes(r.v) || (r.v === 'game' && !games.get(r.id)?.sum)) draw(); }
let working = false, urgent = null; const failed = new Set();
async function work() {
  if (working) return; working = true;
  for (;;) {
    const todo = list().filter(g => !g.an && !failed.has(g.id)), g = todo.find(x => x.id === urgent) || todo[0]; if (!g) break;
    UI.job = { id: g.id, left: todo.length, p: 0 }; statusLine(); let fresh = true;
    try {
      g.an = await analyse(g.sans, fen => { const r = evaluate(fen, { fresh }); fresh = false; return r; }, (i, n) => { UI.job.p = i / n; statusLine(); });
      fill(g); if (games.has(g.id)) await put([g]);
    } catch (e) { failed.add(g.id); UI.status = e.message; if (/engine/.test(e.message)) break; }
    const r = route(); if (r.v === 'games' || r.id === g.id) draw();
  }
  UI.job = null; working = false; statusLine(); syncSoon(1000);
}
function statusLine() {
  const el = $('#status'); if (!el) return; const j = UI.job;
  el.innerHTML = j ? `<div class="small muted">Analysing ${j.left} game${j.left > 1 ? 's' : ''}, newest first. Keep the app open.</div><div class="bar" style="margin-top:5px"><i style="width:${Math.round(j.p * 100)}%"></i></div>` : UI.status ? `<div class="small muted">${esc(UI.status)}</div>` : '';
}
let syncT; function syncSoon(ms = 5000) { if (!sync.on()) return; clearTimeout(syncT); syncT = setTimeout(async () => { const r = await syncNow(); if (r?.changed) { refresh(); work(); } else if (route().v === 'settings') draw(); }, ms); }

// ---------- Board ----------
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
function board(fen, { flip = false, last = [], arrows = [], sel = null, badge = null } = {}) {
  const c = new Chess(fen), to = sel ? c.moves({ square: sel, verbose: true }).map(m => m.to) : []; let h = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const F = flip ? 7 - f : f, R = flip ? r : 7 - r, sq = 'abcdefgh'[F] + (R + 1), p = c.get(sq);
    h += `<button class="sq${(F + R) % 2 ? '' : ' d'}${last.includes(sq) ? ' last' : ''}${sel === sq ? ' sel' : ''}${to.includes(sq) ? ' to' + (p ? ' cap' : '') : ''}" data-sq="${sq}" aria-label="${sq}${p ? ` ${p.color === 'w' ? 'white' : 'black'} ${NAMES[p.type]}` : ''}">${p ? `<img src="pieces/${p.color}${p.type.toUpperCase()}.svg" alt="">` : ''}${r === 7 ? `<small class="f">${sq[0]}</small>` : ''}${f === 0 ? `<small class="r">${sq[1]}</small>` : ''}${badge && badge[0] === sq ? icon(badge[1]) : ''}</button>`;
  }
  const xy = s => { const x = s.charCodeAt(0) - 97, y = +s[1] - 1; return flip ? [7.5 - x, y + 0.5] : [x + 0.5, 7.5 - y]; };
  const ar = arrows.filter(a => a[0]).map(([u, col]) => { const [x1, y1] = xy(u.slice(0, 2)), [x2, y2] = xy(u.slice(2, 4)), d = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / d, uy = (y2 - y1) / d, bx = x2 - ux * 0.42, by = y2 - uy * 0.42;
    return `<g fill="${col}" stroke="${col}" opacity=".82"><line x1="${x1 + ux * 0.25}" y1="${y1 + uy * 0.25}" x2="${bx}" y2="${by}" stroke-width=".17"/><path stroke="none" d="M${x2} ${y2}L${bx - uy * 0.26} ${by + ux * 0.26}L${bx + uy * 0.26} ${by - ux * 0.26}Z"/></g>`; }).join('');
  return `<div class="board">${h}<svg viewBox="0 0 8 8" aria-hidden="true">${ar}</svg></div>`;
}
const GREEN = '#2e9e5b', RED = '#d03b3b';

// ---------- Find-the-better-move (used by Retry and Practice) ----------
function solver(g, i, el, { done }) {
  const nt = note(g, i), flip = i % 2 === 1, st = { sel: null, fen: nt.fen, msg: `You played ${nt.m.san} here. Find something better.`, k: '', last: [], arrows: [], over: false, tries: 0, busy: false };
  const c0 = new Chess(nt.fen), sign = i % 2 ? -1 : 1, before = sign > 0 ? winPct(g.an.e[i]) : 100 - winPct(g.an.e[i]), mateHere = isMate(g.an.e[i]) && sign * g.an.e[i] > 0;
  const paint = () => {
    el.innerHTML = `<div class="card say"><div class="row">${st.k ? icon(st.k) : '<span class="k" aria-hidden="true">?</span>'}<b>${flip ? 'Black' : 'White'} to move</b></div><p style="margin-top:6px">${esc(st.msg)}</p></div>${board(st.fen, { flip, sel: st.sel, last: st.last, arrows: st.arrows })}
      <div class="ctl">${st.over ? '<button class="btn w2 alt" data-x="again">Try again</button><button class="btn w2" data-x="done">Continue</button>' : '<button class="btn w2 alt" data-x="hint">Hint</button><button class="btn w2 alt" data-x="show">Show answer</button>'}</div>`;
  };
  const finish = (ok, msg, fen, last, k) => { Object.assign(st, { over: true, sel: null, msg, fen, last, k }); paint(); if (!st.scored) { st.scored = 1; grade(g.id, i, ok && st.tries === 0); } };
  const attempt = async (from, to) => {
    const c = new Chess(nt.fen); let m; try { m = c.move({ from, to, promotion: 'q' }); } catch (e) { return; }
    const u = m.from + m.to + (m.promotion || ''); st.sel = null; st.arrows = [];
    if (u === nt.best || m.san.endsWith('#')) return finish(true, `${m.san} is the best move.${nt.bestLine ? ' The idea: ' + nt.bestLine : ''}`, c.fen(), [from, to], 'best');
    st.busy = true; st.fen = c.fen(); st.last = [from, to]; st.k = ''; st.msg = `Checking ${m.san}…`; paint();
    let win; const over = c.isGameOver();
    try { if (over) win = 50; else { const r = await evaluate(c.fen(), { first: true }), v = r.mate != null ? (r.mate > 0 ? 100 : 0) : winPct(r.cp); win = 100 - v; if (r.mate == null || r.mate > 0) st.rep = r.pv; if (mateHere && !(r.mate < 0)) st.near = win >= 80; } } catch (e) { win = null; }
    st.busy = false;
    if (win == null) { Object.assign(st, { fen: nt.fen, last: [], msg: 'The engine is not available right now. You can still show the answer.' }); return paint(); }
    if (st.near) { st.near = false; st.tries++; Object.assign(st, { fen: nt.fen, last: [], k: 'inaccuracy', msg: `${m.san} keeps you winning, but you can force checkmate here. Look again.` }); return paint(); }
    if (before - win < 5) return finish(true, `${m.san} works too. The engine slightly prefers ${nt.bestSan}.`, c.fen(), [from, to], 'good');
    st.tries++; const why = st.rep && !over ? sanLine(c.fen(), st.rep, 1) : '';
    Object.assign(st, { fen: nt.fen, last: [], k: 'mistake', msg: `${m.san} isn’t it.${why ? ` They would answer ${why}.` : ''} Try again.` }); paint();
  };
  el.onclick = e => {
    const b = e.target.closest('[data-x]'), s = e.target.closest('.sq'); if (st.busy) return;
    if (b) { const x = b.dataset.x;
      if (x === 'done') return done(); if (x === 'again') { Object.assign(st, { over: false, fen: nt.fen, last: [], arrows: [], k: '', msg: 'Find the better move.' }); return paint(); }
      if (x === 'hint') { st.tries++; st.sel = nt.best.slice(0, 2); st.msg = `Look at what your ${NAMES[c0.get(st.sel).type]} on ${st.sel} can do.`; return paint(); }
      if (x === 'show') { st.tries++; st.arrows = [[nt.best, GREEN]]; return finish(false, `The best move was ${nt.bestSan}.${nt.bestLine ? ' The idea: ' + nt.bestLine : ''}`, nt.fen, [], 'best'); } }
    if (!s || st.over) return; const sq = s.dataset.sq, p = c0.get(sq);
    if (p && p.color === c0.turn()) { st.sel = st.sel === sq ? null : sq; paint(); } else if (st.sel) attempt(st.sel, sq);
  };
  paint();
}
// Spaced repetition: right first time moves the position further into the future, wrong brings it back tomorrow.
const GAP = [1, 3, 7, 21, 60];
function grade(id, i, ok) { const k = id + '#' + i, p = S.pr[k] || { b: 0 }, b = ok ? Math.min(p.b + 1, GAP.length) : 0; S.pr[k] = { b, t: Date.now(), due: Date.now() + GAP[Math.max(0, b - 1)] * 864e5 - 36e5 * 4 }; saveS(); syncSoon(20000); }
function drills(theme) {
  const now = Date.now(), out = [];
  for (const g of list()) { if (!g.sum || !g.me) continue; g.sum.moves.forEach((m, i) => {
    if ((i % 2 ? 'b' : 'w') !== g.me || !BAD.includes(m.k) || !g.an.pv[i]) return; const w = g.me === 'w' ? winPct(g.an.e[i]) : 100 - winPct(g.an.e[i]);
    if (w < 20 || (theme && m.th !== theme) || ['openingPlay', 'positional', 'endgamePlay'].includes(m.th) && !theme) return;
    const p = S.pr[g.id + '#' + i]; if (!p || p.due <= now) out.push({ g, i, old: !!p }); }); }
  return [...out.filter(x => x.old), ...out.filter(x => !x.old)];
}

// ---------- Charts ----------
function trend(L) { // L oldest -> newest, each with a level
  const W = 600, H = 260, l = 56, r = 12, t = 14, b = 32, v = L.map(myLv), hi = Math.max(1000, Math.ceil(Math.max(...v) / 500) * 500), X = i => (L.length < 2 ? (l + W - r) / 2 : l + (W - l - r) * i / (L.length - 1)), Y = x => t + (H - t - b) * (1 - x / hi);
  const avg = v.map((_, i) => (i >= 4 ? mean(v.slice(Math.max(0, i - 9), i + 1)) : null)), pts = avg.map((a, i) => (a == null ? '' : `${X(i).toFixed(1)},${Y(a).toFixed(1)}`)).filter(Boolean), ticks = []; for (let k = 0; k <= hi; k += hi > 1500 ? 1000 : 500) ticks.push(k);
  return `<div class="plot" data-plot="trend"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Level of each game over time">${ticks.map(k => `<line x1="${l}" x2="${W - r}" y1="${Y(k)}" y2="${Y(k)}" stroke="var(--line)"/><text x="${l - 6}" y="${Y(k) + 6}" text-anchor="end">${k}</text>`).join('')}
    ${v.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x)}" r="4" fill="var(--series)" opacity=".38"/>`).join('')}<polyline points="${pts.join(' ')}" fill="none" stroke="var(--series)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    <text x="${l}" y="${H - 6}">${day(L[0].t)}</text><text x="${W - r}" y="${H - 6}" text-anchor="end">${day(L[L.length - 1].t)}</text><line class="x" y1="${t}" y2="${H - b}" stroke="var(--muted)" visibility="hidden"/></svg><div class="tip" hidden></div></div>
    <p class="small muted" style="margin:6px 0 0">Each dot is a game. The line is your average over 10 games.</p>`;
}
function bindTrend(L) {
  const p = $('[data-plot=trend]'); if (!p) return; const svg = p.querySelector('svg'), tip = p.querySelector('.tip'), x = p.querySelector('.x');
  const show = e => { const R = svg.getBoundingClientRect(), u = (e.clientX - R.left) / R.width * 600, i = Math.max(0, Math.min(L.length - 1, Math.round((u - 56) / 532 * (L.length - 1)))), g = L[i], px = L.length < 2 ? 322 : 56 + 532 * i / (L.length - 1);
    x.setAttribute('x1', px); x.setAttribute('x2', px); x.setAttribute('visibility', 'visible'); tip.hidden = false; tip.innerHTML = `<b>${myLv(g)}</b> · ${outcome(g)}<br><span class="muted">${esc(opp(g).n)}, ${day(g.t)}</span>`; tip.style.left = Math.min(R.width - tip.offsetWidth, Math.max(0, px / 600 * R.width - tip.offsetWidth / 2)) + 'px'; };
  svg.onpointermove = show; svg.onpointerdown = show; svg.onpointerleave = () => { tip.hidden = true; x.setAttribute('visibility', 'hidden'); };
}
function evalGraph(g, at) {
  const W = 600, H = 110, e = g.an.e, X = i => W * i / (e.length - 1), Y = i => H * (1 - winPct(e[i]) / 100), me = g.me === 'b' ? 1 : 0;
  return `<svg data-graph viewBox="0 0 ${W} ${H}" role="img" aria-label="Who was winning after each move" style="border-radius:8px;cursor:pointer"><rect width="${W}" height="${H}" fill="#403d39"/><path fill="#fff" d="M0 ${H}${e.map((_, i) => `L${X(i).toFixed(1)} ${Y(i).toFixed(1)}`).join('')}L${W} ${H}Z"/><line x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#8b8780"/>
    ${g.sum.moves.map((m, i) => (BAD.includes(m.k) && i % 2 === me ? `<circle cx="${X(i + 1)}" cy="${Math.max(6, Math.min(H - 6, Y(i + 1)))}" r="6" fill="${{ mistake: '#e0761b', miss: '#d9536e', blunder: '#d03b3b' }[m.k]}" stroke="#fff" stroke-width="2"/>` : '')).join('')}${at != null ? `<line x1="${X(at)}" x2="${X(at)}" y2="${H}" stroke="var(--series)" stroke-width="3"/>` : ''}</svg>`;
}

// ---------- Screens ----------
function row(g) {
  const v = myLv(g), r = outcome(g), acc = g.sum?.acc[g.me];
  return `<a class="game" href="#game/${encodeURIComponent(g.id)}"><div class="lv ${band(v)}">${v ?? '…'}</div><div class="g"><div><b>${g.me ? 'vs ' + esc(opp(g).n) : esc(g.white.n) + ' – ' + esc(g.black.n)}</b>${opp(g).r ? ` <span class="muted small">${opp(g).r}</span>` : ''}</div><div class="small muted">${[day(g.t), g.src, acc != null ? acc.toFixed(0) + '% accurate' : '', g.sum?.op.name].filter(Boolean).map(esc).join(' · ')}</div></div><span class="res ${r}">${{ win: 'Win', loss: 'Loss', draw: 'Draw' }[r] || '–'}</span></a>`;
}
function setup() {
  $app.innerHTML = `<h1><img class="logo" src="icons/logo.svg" alt="">Chess Coach</h1><div class="card"><h2>Whose games should I review?</h2><p class="muted">Enter your usernames and your games will be pulled in automatically, each time you open the app.</p><form id="who"><label for="cc">Chess.com username</label><input id="cc" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(S.user.cc)}"><label for="li">Lichess username</label><input id="li" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(S.user.li)}"><button class="btn full" style="margin-top:14px">Get my games</button></form></div>${uploadCard()}<div class="card"><h2>Have a backup file?</h2><p class="muted small">It brings back your games with their analysis already done.</p><button class="btn alt full" data-do="restore">Restore from backup</button></div>`;
}
const uploadCard = () => `<div class="card"><h2>Add PGN files</h2><p class="small muted">Choose one or more files, or paste a game. A file can hold many games.</p><button class="btn alt full" data-do="file">Choose PGN files</button><label for="paste">Or paste PGN</label><textarea id="paste" spellcheck="false"></textarea><button class="btn alt" data-do="paste" style="margin-top:8px">Add pasted game</button></div>`;
function vGames() {
  const L = list(); if (!L.length && !pulling) return setup();
  const D = L.filter(g => myLv(g) != null), a = D.slice(0, 10), b = D.slice(10, 20), now = a.length ? Math.round(mean(a.map(myLv)) / 10) * 10 : null, was = b.length >= 5 ? Math.round(mean(b.map(myLv)) / 10) * 10 : null;
  const recent = D.slice(0, 30), top = [...recent].sort((x, y) => myLv(y) - myLv(x)), hi = top[0], lo = top[top.length - 1];
  const F = { all: ['Newest', x => x], best: ['Best played', x => x.filter(g => myLv(g) != null).sort((p, q) => myLv(q) - myLv(p))], worst: ['Worst played', x => x.filter(g => myLv(g) != null).sort((p, q) => myLv(p) - myLv(q))], win: ['Wins', x => x.filter(g => outcome(g) === 'win')], loss: ['Losses', x => x.filter(g => outcome(g) === 'loss')] }, shown = F[UI.filter][1](L);
  $app.innerHTML = `<div class="row sp"><h1><img class="logo" src="icons/logo.svg" alt="">Your games</h1><button class="btn alt" data-do="pull" style="margin-bottom:8px" ${S.user.cc || S.user.li ? '' : 'hidden'}>Refresh</button></div><div id="status" style="margin-bottom:10px"></div>
  ${now != null ? `<div class="card"><div class="muted small">You’ve been playing like a</div><div class="row" style="align-items:baseline"><span class="big">${now}</span>${was != null ? `<span class="small" style="color:var(--${now >= was ? 'ok' : 'bad'})">${now >= was ? '▲' : '▼'} ${Math.abs(now - was)} vs the 10 games before</span>` : ''}</div><p class="small muted">Average of your last ${a.length} game${a.length > 1 ? 's' : ''}, on the Chess.com scale</p>
    ${D.length > 1 ? `<div class="tiles"><a class="tile" href="#game/${encodeURIComponent(hi.id)}"><span class="small muted">Best recent game</span><b>${myLv(hi)}</b><span class="small">vs ${esc(opp(hi).n)}</span></a><a class="tile" href="#game/${encodeURIComponent(lo.id)}"><span class="small muted">Weakest recent game</span><b>${myLv(lo)}</b><span class="small">vs ${esc(opp(lo).n)}</span></a></div>` : ''}</div>` : ''}
  <div class="chips" role="group" aria-label="Sort and filter">${Object.entries(F).map(([k, f]) => `<button class="chip${UI.filter === k ? ' on' : ''}" aria-pressed="${UI.filter === k}" data-f="${k}">${f[0]}</button>`).join('')}</div>
  <div class="card" style="padding:4px 12px">${shown.slice(0, UI.show).map(row).join('') || '<p class="muted pad">No games here yet.</p>'}</div>${shown.length > UI.show ? `<button class="btn alt full" data-do="more">Show more (${shown.length - UI.show} left)</button>` : ''}`;
  statusLine();
}
function vGame(id, ply) {
  const g = games.get(id); if (!g) { location.hash = '#games'; return; }
  if (!g.an) { urgent = id; $app.innerHTML = `<h1>${esc(g.white.n)} – ${esc(g.black.n)}</h1><div class="card"><p>${failed.has(id) ? 'This game could not be analysed.' : 'This game is next in line for analysis. It takes a few seconds to a minute.'}</p><div id="status"></div></div><a class="btn alt" href="#games">Back to games</a>`; statusLine(); work(); return; }
  if (ply != null) return walk(g, ply);
  const A = g.sum, m = moments(g), kinds = ['best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'], L = g.sans.split(' '), W = g.me === 'b' ? ['b', 'w'] : ['w', 'b'], P = { w: g.white, b: g.black }, num = i => `${(i >> 1) + 1}${i % 2 ? '…' : '.'} ${L[i]}`, go = i => `#game/${encodeURIComponent(id)}/${i + 1}`;
  $app.innerHTML = `<div class="row sp"><a href="#games">‹ Games</a>${g.url ? `<a class="small" href="${esc(g.url)}" target="_blank" rel="noopener">Open on ${esc(g.src === 'pgn' ? 'site' : g.src)}</a>` : ''}</div>
  <div class="card" style="margin-top:10px"><p style="font-size:17px">${esc(story(g))}</p>${evalGraph(g)}</div>
  <div class="card"><table><tr><th></th>${W.map(s => `<th class="n">${esc(P[s].n)}${P[s].r ? `<br>(${P[s].r})` : ''}</th>`).join('')}</tr>
    <tr class="head"><td>Played like</td>${W.map(s => `<td class="n"><span class="lv ${band(A.lvl[s])}" style="display:inline-block">${A.lvl[s] ?? '–'}</span></td>`).join('')}</tr>
    <tr class="head"><td>Accuracy${g.ref ? '<div class="small muted" style="font-weight:400">from Chess.com</div>' : ''}</td>${W.map(s => `<td class="n">${A.acc[s] ?? '–'}</td>`).join('')}</tr>
    ${kinds.map(k => `<tr><td><span class="row">${icon(k)}${KIND[k].n}</span></td>${W.map(s => `<td class="n">${A.counts[s][k] || 0}</td>`).join('')}</tr>`).join('')}</table>${L.length < 30 ? '<p class="small muted" style="margin:8px 0 0">A short game says less about your level, so take this number loosely.</p>' : ''}</div>
  <a class="btn full" href="${go(-1)}" style="margin-bottom:12px">Walk through the game</a>
  ${m.good.length ? `<div class="card"><h2>What went well</h2>${m.good.map(x => `<a class="game" href="${go(x.i)}">${icon(x.k)}<div class="g"><b>${esc(num(x.i))}</b><div class="small muted" style="white-space:normal">${esc(note(g, x.i).text)}</div></div></a>`).join('')}</div>` : ''}
  ${m.bad.length ? `<div class="card"><h2>What went wrong</h2>${m.bad.map(x => `<a class="game" href="${go(x.i)}">${icon(x.k)}<div class="g"><b>${esc(num(x.i))}</b><div class="small muted" style="white-space:normal">${esc(note(g, x.i).text)}</div></div></a>`).join('')}</div>` : '<div class="card"><h2>What went wrong</h2><p class="muted">No serious mistakes in this one.</p></div>'}
  <p class="small muted">${esc(A.op.name)}${A.op.eco ? ` (${A.op.eco})` : ''} · ${day(g.t)}</p>
  ${g.src === 'pgn' ? `<div class="row wrap"><button class="btn alt" data-do="side">I played ${g.me === 'b' ? 'White' : 'Black'}</button><button class="btn alt" data-do="del">Delete game</button></div>` : ''}`;
}
let kbd = null;
function walk(g, ply) {
  const L = g.sans.split(' '), N = L.length; ply = Math.max(0, Math.min(N, ply)); const flip = g.me === 'b', base = `#game/${encodeURIComponent(g.id)}`, nt = ply ? note(g, ply - 1) : null, e = g.an.e[ply];
  const keyAt = g.sum.moves.map((m, i) => ((BAD.includes(m.k) || m.pun) && (i % 2 ? 'b' : 'w') === (g.me || 'w') ? i + 1 : 0)).filter(Boolean), nextKey = keyAt.find(p => p > ply), jump = p => location.replace(p == null ? base : `${base}/${p}`);
  const w = winPct(e), retry = nt?.mine && BAD.includes(nt.o.k) && nt.best;
  $app.innerHTML = `<div class="row sp" style="margin-bottom:8px"><a href="${base}">‹ Summary</a><span class="small muted">${ply ? `Move ${(ply + 1) >> 1} of ${(N + 1) >> 1}` : 'Start'}</span></div>
  <div id="stage"><div class="card say">${nt ? `<div class="row sp"><span class="row">${icon(nt.o.k)}<b>${nt.mine ? 'You' : g.me ? 'They' : nt.side === 'w' ? 'White' : 'Black'} played ${esc(nt.m.san)}</b></span><span class="small muted">${KIND[nt.o.k].n}</span></div><p style="margin:6px 0 0">${esc(nt.text)}</p>${nt.replyLine || (nt.o.l >= 5 && nt.bestLine) ? `<details class="line"><summary>Show the moves</summary>${nt.bestLine ? `<div><b>Better:</b> ${esc(nt.bestLine)}</div>` : ''}${nt.replyLine ? `<div><b>What can happen now:</b> ${esc(nt.replyLine)}</div>` : ''}</details>` : ''}` : `<b>${esc(g.sum.op.name)}</b><p style="margin:6px 0 0">Step through with Next, or jump straight to the moments that mattered.</p>`}</div>
  <div class="evalbar" role="img" aria-label="Evaluation ${fmtScore(e)}"><i style="width:${w}%"></i><b>${isMate(e) && ply === N && L[N - 1].endsWith('#') ? g.result : fmtScore(e)}</b></div>
  ${board(nt ? nt.after : new Chess().fen(), { flip, last: nt ? [nt.m.from, nt.m.to] : [], badge: nt ? [nt.m.to, nt.o.k] : null, arrows: nt?.bad ? [[nt.best, GREEN], [nt.reply, RED]] : [] })}
  ${nt?.bad ? `<p class="small muted" style="margin-top:-4px"><span style="color:#2e9e5b">➜</span> better move${nt.reply ? ' &nbsp; <span style="color:#d03b3b">➜</span> the reply to watch for' : ''}</p>` : ''}
  ${retry ? '<button class="btn alt full" style="margin-bottom:10px" data-retry>Try to find the better move</button>' : ''}<div class="ctl dock"><button class="btn alt" data-p="${ply - 1}" ${ply ? '' : 'disabled'} aria-label="Previous move">‹</button><button class="btn alt" data-p="${ply + 1}" ${ply < N ? '' : 'disabled'} aria-label="Next move">›</button><button class="btn w2" data-p="${nextKey ?? 'end'}">${nextKey ? 'Next key moment' : 'Back to summary'}</button></div></div>${evalGraph(g, ply)}`;
  $app.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => jump(b.dataset.p === 'end' ? null : +b.dataset.p); });
  if (retry) $('[data-retry]').onclick = () => { kbd = null; scrollTo(0, 0); solver(g, ply - 1, $('#stage'), { done: () => draw() }); };
  $('[data-graph]').onclick = ev => { const R = ev.currentTarget.getBoundingClientRect(); jump(Math.round((ev.clientX - R.left) / R.width * N)); };
  kbd = ev => { if (ev.key === 'ArrowRight' && ply < N) jump(ply + 1); if (ev.key === 'ArrowLeft' && ply) jump(ply - 1); };
}
const meter = (a, b, f, max) => `<div class="meter"><span>You</span><span class="t"><i style="width:${Math.min(100, a / max * 100)}%"></i></span><span>${f(a)}</span></div><div class="meter"><span class="muted">Opponents</span><span class="t"><i class="o" style="width:${Math.min(100, b / max * 100)}%"></i></span><span class="muted">${f(b)}</span></div>`;
function vProgress() {
  const D = list().filter(g => myLv(g) != null), cut = UI.span ? D.slice(0, UI.span) : D, I = insights(cut), prev = UI.span ? insights(D.slice(UI.span, UI.span * 2)) : null;
  if (!I || I.n < 3) { $app.innerHTML = '<h1>Progress</h1><div class="card"><p>Once three of your games have been analysed, this page shows what you do well and what costs you the most.</p><div id="status"></div></div>'; statusLine(); return; }
  const pc = x => Math.round(x * 100) + '%', f1 = x => x.toFixed(1), was = k => prev && prev.n >= UI.span / 2 ? prev.themes.find(t => t.k === k) : null;
  const drift = t => { const p = was(t.k); if (!p || Math.abs(p.per - t.per) < 0.15) return ''; return p.per > t.per ? `<span style="color:var(--ok)">▼ Down from ${f1(p.per)}: improving</span>` : `<span style="color:var(--bad)">▲ Up from ${f1(p.per)}</span>`; };
  const good = I.strong.slice(0, 3).map(t => `<div class="rank"><h3>${THEME[t.k].good}</h3><p class="small muted">Slips per game</p>${meter(t.per, t.oper, f1, Math.max(t.per, t.oper))}</div>`);
  const facts = [];
  if (I.punish.n >= 8 && I.punish.me != null) facts.push([I.punish.me >= I.punish.opp + 0.03, 'Punishing their mistakes', `When they slip, you find the right reply ${pc(I.punish.me)} of the time. They do it ${pc(I.punish.opp)} of the time.`]);
  if (I.hold.ahead >= 4) facts.push([I.hold.held / I.hold.ahead >= 0.8, 'Finishing won games', `You had a winning position in ${I.hold.ahead} games and won ${I.hold.held} of them.`]);
  if (I.save.behind >= 4 && I.save.saved / I.save.behind >= 0.2) facts.push([true, 'Fighting back', `You were losing badly in ${I.save.behind} games and still got something from ${I.save.saved}.`]);
  if (I.quick.n >= 20 && I.quick.q > I.quick.s) facts.push([false, 'Moving too fast', `Moves you play in under 4 seconds go badly wrong ${pc(I.quick.q)} of the time, against ${pc(I.quick.s)} when you take longer.`]);
  if (I.flagged >= 2) facts.push([false, 'Running out of time', `${I.flagged} of these losses were on the clock.`]);
  const fact = x => `<div class="rank"><h3>${x[1]}</h3><p class="small" style="margin:0">${x[2]}</p></div>`, G = [...good, ...facts.filter(x => x[0]).map(fact)], B = facts.filter(x => !x[0]).map(fact);
  const mp = Math.max(...Object.values(I.phases).flatMap(p => [p.me, p.opp])), T = D.slice(0, 100).reverse();
  $app.innerHTML = `<h1>Progress</h1><div class="chips" role="group" aria-label="Period">${[[10, 'Last 10'], [30, 'Last 30'], [100, 'Last 100'], [0, 'All games']].map(([n, t]) => `<button class="chip${UI.span === n ? ' on' : ''}" aria-pressed="${UI.span === n}" data-span="${n}">${t}</button>`).join('')}</div><div id="status" style="margin-bottom:8px"></div>
  <div class="card"><h2>What to work on</h2><p class="small muted">Ordered by how much each one costs you, over ${I.n} games.</p>${I.weak.slice(0, 3).map((t, i) => `<div class="rank"><h3>${i + 1}. ${THEME[t.k].n}</h3><p class="small">${f1(t.per)} per game. ${drift(t)}</p><p class="small muted">${THEME[t.k].tip}</p><a class="btn alt" href="#practice/${t.k}">Practise these</a></div>`).join('') || '<p>Nothing stands out. Nice.</p>'}${B.join('')}</div>
  <div class="card"><h2>What you do well</h2><p class="small muted">Compared with the people you played.</p>${G.join('') || '<p class="small">Nothing clearly ahead of your opponents in this period yet.</p>'}</div>
  <div class="card"><h2>Level over your last ${T.length} games</h2>${trend(T)}</div>
  <div class="card"><h2>Where games are lost</h2><p class="small muted">Average winning chance given away per move. Lower is better.</p>${[['o', 'Opening'], ['m', 'Middlegame'], ['e', 'Endgame']].filter(([k]) => I.phases[k].n >= 10).map(([k, n]) => `<h3 class="small" style="margin:10px 0 2px">${n}</h3>${meter(I.phases[k].me, I.phases[k].opp, x => f1(x) + '%', mp)}`).join('')}</div>
  ${I.openings.length ? `<div class="card"><h2>Openings</h2><table><tr><th>Opening</th><th class="n">Games</th><th class="n">Score</th><th class="n">Level</th></tr>${I.openings.slice(0, 8).map(o => `<tr><td>${esc(o.name)} <span class="small muted">as ${o.side === 'w' ? 'White' : 'Black'}</span></td><td class="n">${o.n}</td><td class="n">${pc(o.pts / o.n)}</td><td class="n">${o.lv.length ? Math.round(mean(o.lv) / 10) * 10 : '–'}</td></tr>`).join('')}</table></div>` : ''}`;
  statusLine(); bindTrend(T);
}
let deck = null;
function vPractice(theme) {
  if (!deck || deck.theme !== theme || deck.i >= deck.L.length) deck = { theme, L: drills(theme).slice(0, 10), i: 0 };
  const total = deck.L.length, x = deck.L[deck.i];
  $app.innerHTML = `<div class="row sp"><h1>Practice</h1><span class="small muted">${x ? `${deck.i + 1} of ${total}` : ''}</span></div>${theme ? `<p class="small">${esc(THEME[theme]?.n || '')} · <a href="#practice">show everything</a></p>` : ''}<div id="stage"></div>`;
  if (!x) { $('#stage').innerHTML = '<div class="card"><p>Nothing to practise right now. Positions you miss come back the next day, and ones you solve come back later.</p><a class="btn alt" href="#games">Back to games</a></div>'; return; }
  $('#stage').insertAdjacentHTML('beforebegin', `<p class="small muted">From your game vs ${esc(opp(x.g).n)}, ${day(x.g.t)} · <a href="#game/${encodeURIComponent(x.g.id)}/${x.i + 1}">see it in the game</a></p>`);
  solver(x.g, x.i, $('#stage'), { done: () => { deck.i++; if (deck.i < deck.L.length) vPractice(theme); else { $('#stage').innerHTML = '<div class="card"><h2>Set finished</h2><p>The ones you missed come back tomorrow. The ones you solved come back later.</p><button class="btn" data-next>Another set</button></div>'; $('#stage').onclick = null; $('[data-next]').onclick = () => vPractice(theme); } } });
}
function vSettings() {
  const n = games.size, d = [...games.values()].filter(g => g.an).length, ios = /iPhone|iPad/.test(navigator.userAgent), app = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $app.innerHTML = `<h1>Settings</h1>${app ? '' : `<div class="card"><h2>Put it on your home screen</h2><p class="small" style="margin:0">${ios ? 'In Safari, tap Share, then “Add to Home Screen”.' : 'In your browser’s menu, choose “Install app” or “Add to Home screen”.'} Do this before you set up: the home screen app keeps its own data.</p></div>`}
  <div class="card"><h2>Your accounts</h2><form id="who"><label for="cc">Chess.com username</label><input id="cc" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(S.user.cc)}"><label for="li">Lichess username</label><input id="li" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(S.user.li)}"><button class="btn" style="margin-top:12px">Save and get games</button></form><p class="small muted" style="margin:10px 0 0">${n} games saved, ${d} analysed.</p></div>
  ${uploadCard()}
  <div class="card"><h2>Backup</h2><div class="row wrap"><button class="btn alt" data-do="backup">Save backup</button><button class="btn alt" data-do="restore">Restore backup</button></div></div>
  <div class="card"><h2>Sync between devices</h2>${sync.on() ? `<p class="small">${esc(sync.msg || 'On')}</p><div class="row wrap"><button class="btn alt" data-do="sync">Sync now</button><button class="btn alt" data-do="unsync">Turn off here</button></div>` : `<p class="small muted">Optional, and the same method as your French app: a GitHub token with only the “gist” permission. Your data goes in a secret gist on your account.</p><label for="tok">GitHub token</label><input id="tok" type="password" autocomplete="off"><button class="btn alt" data-do="token" style="margin-top:8px">Turn on sync</button>`}</div>
  <div class="card small muted"><h2 style="color:var(--ink)">About the numbers</h2><p>“Played like” estimates the Chess.com rapid rating that usually goes with play of that quality. A single game is noisy, so trust the 10-game average more than any one number. Lichess ratings run several hundred points higher than Chess.com ratings for the same strength, so both sites’ games are shown on the Chess.com scale here.</p><p style="margin:0">Analysis: Stockfish 19 Lite (GPL-3.0). Rules: chess.js (BSD). Pieces: Colin M.L. Burnett (GPL-2.0+). Opening names: lichess-org/chess-openings (CC0).</p></div>`;
}

// ---------- Actions ----------
async function addPgn(text) {
  const L = [], u = [S.user.cc, S.user.li].filter(Boolean).map(x => x.toLowerCase()); let bad = 0;
  for (const p of splitPgn(text)) try { const g = parseGame(p), b = u.includes(g.black.n.toLowerCase()); L.push({ ...g, id: 'pgn:' + hashId(g.sans + g.white.n + g.black.n + (g.t || '')), src: 'pgn', t: g.t || Date.now(), me: b ? 'b' : 'w' }); } catch (e) { bad++; }
  for (const g of L) delete S.del[g.id]; saveS(); const n = await addNew(L); return { n, dup: L.length - n, bad, first: L[0] };
}
const report = r => toast(r.n ? `${r.n} game${r.n > 1 ? 's' : ''} added${r.bad ? `, ${r.bad} could not be read` : ''}` : r.dup ? 'You already have that game' : 'No readable game found in that');
function pick(accept, multiple, fn) { const f = document.createElement('input'); f.type = 'file'; f.accept = accept; f.multiple = multiple; f.style.display = 'none'; f.onchange = async () => { try { await fn([...f.files]); } catch (e) { toast(e.message); } f.remove(); }; document.body.append(f); f.click(); }
const ACT = {
  pull: () => pull(true), more: () => { UI.show += 50; draw(); },
  // iOS greys out .pgn files unless every type is allowed, so check the contents instead.
  file: () => pick(/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? '' : '.pgn,.txt', true, async fs => { const t = { n: 0, dup: 0, bad: 0 }; for (const f of fs) { const r = await addPgn(await f.text()); t.n += r.n; t.dup += r.dup; t.bad += r.bad; } report(t); if (t.n) { location.hash = '#games'; draw(); work(); } }),
  paste: async () => { const r = await addPgn($('#paste').value); report(r); if (r.n) { location.hash = r.n === 1 ? `#game/${encodeURIComponent(r.first.id)}` : '#games'; draw(); work(); } },
  backup: async () => { const f = new File([JSON.stringify(dump(true))], `chess-coach-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' }); if (navigator.canShare?.({ files: [f] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) return navigator.share({ files: [f] }).catch(() => {}); const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
  restore: () => pick('.json,application/json', false, async ([f]) => { let d; try { d = JSON.parse(await f.text()); } catch (e) { throw new Error('That file is not a Chess Coach backup'); } toast('Restoring…'); const r = await merge(d); toast(`${r.added} games restored`); location.hash = '#games'; draw(); scrollTo(0, 0); pull(); work(); }),
  token: () => { const t = $('#tok').value.trim(); if (!t) return; setToken(t); draw(); syncSoon(0); }, unsync: () => { setToken(''); draw(); }, sync: () => syncSoon(0),
  side: async () => { const g = games.get(route().id); g.me = g.me === 'b' ? 'w' : 'b'; await put([g]); draw(); },
  del: async () => { if (confirm('Delete this game?')) { await remove(route().id); location.hash = '#games'; } },
};
$app.addEventListener('click', e => { const b = e.target.closest('[data-do],[data-f],[data-span]'); if (!b) return; if (b.dataset.do) return ACT[b.dataset.do](); if (b.dataset.f) { UI.filter = b.dataset.f; UI.show = 30; } else UI.span = +b.dataset.span; draw(); });
$app.addEventListener('submit', e => { e.preventDefault(); const cc = $('#cc').value.trim().replace(/^.*\//, ''), li = $('#li').value.trim().replace(/^.*\//, ''); if (!cc && !li) return toast('Enter at least one username'); if (cc !== S.user.cc) delete S.cur.cc; if (li !== S.user.li) delete S.cur.li; S.user = { cc, li, t: Date.now() }; saveS(); document.activeElement?.blur(); location.hash = '#games'; pull(true); draw(); });
document.addEventListener('keydown', e => { if (kbd && !/INPUT|TEXTAREA/.test(e.target.tagName)) kbd(e); });

function route() { const [v, id, p] = location.hash.slice(1).split('/'); return { v: v || 'games', id: id && decodeURIComponent(id), p: p === undefined ? null : +p }; }
let lastKey = '';
function draw() {
  const r = route(), key = r.v + (r.id || '') + (r.p == null ? '' : 'w'); kbd = null; $app.onclick = null; if (r.v !== 'practice') deck = null;
  if (r.v === 'game') vGame(r.id, r.p); else if (r.v === 'progress') vProgress(); else if (r.v === 'practice') vPractice(r.id); else if (r.v === 'settings') vSettings(); else vGames();
  document.querySelectorAll('#nav a').forEach(a => { const on = a.hash === '#' + (r.v === 'game' ? 'games' : r.v); a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (key !== lastKey) scrollTo(0, 0); lastKey = key;
}
addEventListener('hashchange', draw);
let seen = Date.now(); document.addEventListener('visibilitychange', () => { if (document.hidden) seen = Date.now(); else if (Date.now() - seen > 3e5) { pull(); syncSoon(3000); } });
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
(async () => {
  try { await open(makeBook(await (await fetch('openings.json')).json()), (i, n) => { $app.innerHTML = `<p class="muted pad">Updating your games… ${i} of ${n}</p>`; }); } catch (e) { $app.innerHTML = `<div class="card"><h2>Chess Coach could not start</h2><p>${esc(e.message)}</p><p class="small muted">Private browsing blocks saving games. Try a normal window.</p></div>`; return; }
  draw(); syncSoon(500); pull(); work();
})();
