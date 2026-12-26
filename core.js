// Chess analysis with no UI and no network: parsing, scoring, classifying and explaining moves.
// The app, the tests and tools/analyse.mjs all use this file, so they always agree with each other.
import { Chess } from './lib/chess.js';

export const NODES = 50000;     // engine effort per position. A fixed node count gives the same answer on every device.
export const SUM_V = 1;         // raise when summarise() changes: stored summaries are then rebuilt from the saved engine output
const MATE = 100000;            // a score of ±(MATE - n) means "mate in n"
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const other = c => (c === 'w' ? 'b' : 'w');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

// ---------- Reading games ----------
export function splitPgn(text) {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!t) return [];
  // A new game starts at a header line that follows a line which is not a header.
  const out = []; let cur = [], inHead = true;
  for (const line of t.split('\n')) {
    const head = /^\s*\[\w+\s+"/.test(line);
    if (head && !inHead) { out.push(cur.join('\n')); cur = []; }
    if (head) inHead = true; else if (line.trim()) inHead = false;
    cur.push(line);
  }
  out.push(cur.join('\n'));
  return out.filter(x => x.trim());
}
const clkSec = s => s.split(':').reduce((a, x) => a * 60 + parseFloat(x), 0);

// One PGN -> game record. Throws if the moves are not legal chess.
export function parseGame(pgn) {
  const c = new Chess(); c.loadPgn(pgn);
  const h = c.getHeaders(), sans = c.history();
  if (!sans.length) throw new Error('no moves');
  if (h.SetUp === '1' || h.FEN || (h.Variant && !/^(standard|chess)$/i.test(h.Variant))) throw new Error('only standard chess games are supported');
  const clk = [...pgn.matchAll(/\[%clk\s+([\d:.]+)\]/g)].map(m => clkSec(m[1]));
  const date = (h.UTCDate || h.Date || '').replace(/\./g, '-'), time = h.UTCTime || '12:00:00';
  const t = Date.parse(`${date}T${time}Z`);
  const num = x => (/^\d+$/.test(x || '') ? +x : null);
  const name = (x, d) => (x && x !== '?' ? x : d), url = h.Link || (/^https?:/.test(h.Site || '') ? h.Site : '');
  return {
    white: { n: name(h.White, 'White'), r: num(h.WhiteElo) }, black: { n: name(h.Black, 'Black'), r: num(h.BlackElo) },
    result: h.Result && h.Result !== '?' ? h.Result : '*', t: isNaN(t) ? null : t, tc: h.TimeControl || '', url,
    term: h.Termination || '', sans: sans.join(' '), clk: clk.length === sans.length ? clk : null,
  };
}
// Stable id for an uploaded PGN, so uploading the same file twice adds nothing.
export function hashId(s) { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }

// ---------- Engine output -> numbers ----------
export const isMate = s => Math.abs(s) > MATE - 1000;
export const mateIn = s => MATE - Math.abs(s);
export function winPct(s) { if (isMate(s)) return s > 0 ? 100 : 0; return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(s, -1500, 1500))) - 1); }
export function fmtScore(s) { if (isMate(s)) return (s < 0 ? '-' : '') + 'M' + mateIn(s); const v = s / 100; return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 1 : 2); }

// Run the engine over a whole game. evaluate(fen) -> {cp|mate (side to move's view), pv:[uci]}.
// Result: e = score of every position (White's view), pv = the engine's best line from it.
export async function analyse(sans, evaluate, onStep) {
  const c = new Chess(), list = sans.split(' '), e = [], pv = [];
  for (let i = 0; i <= list.length; i++) {
    if (c.isCheckmate()) { e.push(c.turn() === 'w' ? -MATE : MATE); pv.push(''); }
    else if (c.isStalemate() || c.isInsufficientMaterial()) { e.push(0); pv.push(''); }
    else {
      const r = await evaluate(c.fen()), s = c.turn() === 'w' ? 1 : -1;
      e.push(r.mate != null ? s * Math.sign(r.mate) * (MATE - Math.abs(r.mate)) : clamp(s * r.cp, -9999, 9999)); pv.push(r.pv.slice(0, 8).join(' '));
    }
    if (onStep) onStep(i + 1, list.length + 1);
    if (i < list.length) c.move(list[i]);
  }
  return { e, pv: trimLines(e, pv) };
}
// Keep the full line only around moves worth explaining; elsewhere the best move is enough. Makes backups and sync ~3x smaller.
function trimLines(e, pv) {
  const w = e.map(winPct), keep = i => i >= 0 && i < e.length - 1 && (Math.abs(w[i] - w[i + 1]) >= 4 || isMate(e[i]) !== isMate(e[i + 1]));
  return pv.map((l, i) => (keep(i) || keep(i - 1) ? l : l.split(' ')[0]));
}

// Reads UCI "info" and "bestmove" lines; returns the result once the search is over.
export function uciReader() {
  let last = null;
  return line => {
    const m = /^info .*?\bscore (cp|mate) (-?\d+)\b(?! (?:lower|upper)bound).*? pv (.+)$/.exec(line);
    if (m) last = { [m[1]]: +m[2], pv: m[3].trim().split(' ') };
    if (line.startsWith('bestmove')) { const r = last || { cp: 0, pv: [line.split(' ')[1]] }; last = null; return r; }
    return null;
  };
}

// ---------- Accuracy ----------
// Each move is scored by the winning chance it gave away (Lichess's published curve). The average is then put on Chess.com's
// scale, fitted to 150 accuracy scores that Chess.com itself reported (cross-validated: r = 0.87, typically within 6 points).
const moveAcc = loss => clamp(103.1668 * Math.exp(-0.04354 * loss) - 2.1669, 0, 100);
function accuracy(moves, odd) {
  const a = moves.filter((m, i) => i % 2 === odd).map(m => moveAcc(m.l)); if (!a.length) return null;
  return Math.round(clamp(100 - 4.6 * (100 - mean(a)) ** 0.75, 0, 100) * 10) / 10;
}

// ---------- Openings ----------
// book: array of [eco, name, "e4 e5 Nf3 ..."]
export function makeBook(rows) {
  const names = new Map(), pre = new Set();
  for (const [eco, name, line] of rows) { names.set(line, { eco, name }); let p = ''; for (const m of line.split(' ')) { p = p ? p + ' ' + m : m; pre.add(p); } }
  return sans => { let p = '', ply = 0, hit = null; for (const m of sans.split(' ')) { p = p ? p + ' ' + m : m; if (!pre.has(p)) break; ply++; if (names.has(p)) hit = names.get(p); } return { ply, ...(hit || { eco: '', name: 'Unusual opening' }) }; };
}

// ---------- Position facts ----------
export const uci = m => m.from + m.to + (m.promotion || '');
const tryMove = (c, u) => { try { return c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { return null; } };
function balance(c, side) { let b = 0; for (const row of c.board()) for (const p of row) if (p) b += (p.color === side ? 1 : -1) * VAL[p.type]; return b; }
export function phaseOf(c, ply) { let n = 0; for (const row of c.board()) for (const p of row) if (p && p.type !== 'p' && p.type !== 'k') n++; return n <= 6 ? 'endgame' : ply < 20 ? 'opening' : 'middlegame'; }
// Follow a line until the captures stop, and report how the material changed for `side`.
export function follow(fen, line, side) {
  const c = new Chess(fen), start = balance(c, side), mv = []; let net = 0;
  for (const u of line) { const m = tryMove(c, u); if (!m) break; mv.push(m); }
  const d = new Chess(fen);
  for (let i = 0; i < mv.length; i++) {
    d.move(mv[i].san); net = balance(d, side) - start;
    const loud = m => m && (m.captured || m.promotion || /[+#]/.test(m.san));
    if (i >= 1 && !loud(mv[i]) && !loud(mv[i + 1])) break;
  }
  return { net, moves: mv };
}
// Enemy pieces that the piece on `sq` attacks and that are worth taking (more valuable, or undefended).
export function targets(c, sq) {
  const me = c.get(sq); if (!me) return []; const out = [];
  for (const row of c.board()) for (const p of row) if (p && p.color !== me.color && c.attackers(p.square, me.color).includes(sq)) {
    if (p.type === 'k' || VAL[p.type] > VAL[me.type] || (p.type !== 'p' && !c.isAttacked(p.square, p.color))) out.push(p);
  }
  return out;
}

// Why was this move bad? Returns {theme, ...facts}. Themes drive both the coach's words and the progress page.
export function diagnose(fen, m, i, an, side, phase) {
  const s = side === 'w' ? 1 : -1, before = s * an.e[i], after = s * an.e[i + 1];
  const best = an.pv[i].split(' ').filter(Boolean), reply = an.pv[i + 1].split(' ').filter(Boolean);
  if (isMate(before) && before > 0 && !(isMate(after) && after > 0)) return { theme: 'missedMate', n: mateIn(before) };
  if (isMate(after) && after < 0 && !(isMate(before) && before < 0)) return { theme: 'allowedMate', n: mateIn(after) };
  const played = follow(fen, [uci(m), ...reply], side), ideal = follow(fen, best, side), r = played.moves[1], b = ideal.moves[0];
  if (b && b.captured && ideal.net >= 3 && ideal.net > -played.net) return { theme: 'missedCapture', piece: b.captured, sq: b.to, net: ideal.net };
  if (r && played.net <= -2 && played.net < ideal.net - 1) {
    if (r.captured && VAL[r.captured] >= 3) {
      const sq = r.to, c = new Chess(fen);
      if (sq === m.to) return { theme: 'hung', how: 'moved', piece: r.captured, sq, net: played.net };
      const already = c.get(r.from) && c.attackers(sq, other(side)).includes(r.from);
      return { theme: already ? 'ignored' : 'hung', how: 'left', piece: r.captured, sq, net: played.net };
    }
    const c = new Chess(fen); c.move(m.san); c.move(r.san);
    const t = targets(c, r.to).sort((a, b) => (b.type === 'k' ? 99 : VAL[b.type]) - (a.type === 'k' ? 99 : VAL[a.type]));
    return { theme: 'allowedTactic', fork: t.length >= 2 ? t.slice(0, 2).map(p => p.type) : null, net: played.net };
  }
  if (b && ideal.net >= 1 && ideal.net - played.net >= 1) {
    if (b.captured) return { theme: 'missedCapture', piece: b.captured, sq: b.to, net: ideal.net };
    if (ideal.net >= 2) return { theme: 'missedTactic', net: ideal.net };
  }
  if (r && r.captured && played.net <= -1 && played.net < ideal.net) return { theme: 'lostPawn', piece: r.captured, sq: r.to, net: played.net };
  return { theme: phase === 'opening' ? 'openingPlay' : phase === 'endgame' ? 'endgamePlay' : 'positional' };
}

// ---------- Whole-game summary ----------
export const BAD = ['mistake', 'miss', 'blunder'];
export function summarise(g, book) {
  const c = new Chess(), sans = g.sans.split(' '), an = g.an, wins = an.e.map(winPct), op = book(g.sans), moves = [];
  const inc = /\+(\d+)$/.exec(g.tc || ''), incS = inc ? +inc[1] : 0, base = parseInt(g.tc, 10) || 0;
  for (let i = 0; i < sans.length; i++) {
    const side = c.turn(), s = side === 'w' ? 1 : -1, phase = phaseOf(c, i), fen = c.fen(), m = c.move(sans[i]);
    const before = s * an.e[i], after = s * an.e[i + 1], isBest = an.pv[i].split(' ')[0] === uci(m);
    const loss = isBest ? 0 : Math.max(0, s * (wins[i] - wins[i + 1])), prev = moves[i - 1];
    let k = isBest || m.san.endsWith('#') ? 'best' : loss < 2 ? 'excellent' : loss < 5 ? 'good' : loss < 10 ? 'inaccuracy' : loss < 20 ? 'mistake' : 'blunder';
    if (i < op.ply && loss < 10) k = 'book';
    const gift = prev && prev.l >= 10;                       // the opponent has just gone wrong
    const hadMate = isMate(before) && before > 0 && !(isMate(after) && after > 0);
    if (!isBest && ((hadMate && mateIn(before) <= 5) || (gift && loss >= 10)) && (s > 0 ? wins[i + 1] : 100 - wins[i + 1]) >= 45) k = 'miss';
    const o = { k, l: Math.round(loss * 10) / 10, ph: phase[0] };
    if (BAD.includes(k)) o.th = diagnose(fen, m, i, an, side, phase).theme;
    if (gift && (k === 'best' || k === 'excellent')) o.pun = 1;   // punished it
    if (g.clk && base && base < 86400) {
      const p = i > 1 ? g.clk[i - 2] : base; o.sp = Math.max(0, Math.round((p - g.clk[i] + incS) * 10) / 10);
      if (g.clk[i] < Math.max(20, base * 0.1)) o.low = 1;
    }
    moves.push(o);
  }
  const acc = g.ref ? { w: g.ref.w, b: g.ref.b } : { w: accuracy(moves, 0), b: accuracy(moves, 1) }, counts = { w: {}, b: {} };
  moves.forEach((m, i) => { const q = counts[i % 2 ? 'b' : 'w']; q[m.k] = (q[m.k] || 0) + 1; });
  return { v: SUM_V, acc, counts, moves, op, lvl: {}, end: c.isCheckmate() ? 'mate' : c.isStalemate() ? 'stalemate' : '' };
}
// ---------- "Played like" level, on the Chess.com rapid scale ----------
// Accuracy alone says little about rating: strong and weak players overlap a lot from game to game. So a game is judged against
// what is typical at the player's own rating, and each point of accuracy above or below that moves the level by STEP.
const TYPICAL = [[100, 61.5], [300, 63.5], [1500, 73.5], [2500, 81]]; // measured with this engine on public rapid games at each rating
const STEP = 40;
export function typicalAcc(r) { let k = 1; while (k < TYPICAL.length - 1 && r > TYPICAL[k][0]) k++; const [a, x] = TYPICAL[k - 1], [b, y] = TYPICAL[k]; return x + (y - x) * (r - a) / (b - a); }
export function level(acc, base, n) { return acc == null || n < 3 ? null : Math.round(clamp(base + STEP * (acc - typicalAcc(base)) * Math.min(1, n / 15), 100, 2900) / 10) * 10; }
// Lichess ratings run higher than Chess.com ratings; this is the usual rough conversion.
const fromLichess = r => clamp(1.25 * r - 750, 100, 2800), isLi = g => g.src === 'lichess' || /lichess\.org/.test(g.url || '');
// Fills g.sum.lvl for every game. The user's own strength always comes from the nearest Chess.com game if there is one,
// so games from both sites are measured with the same ruler.
export function setLevels(all) {
  const own = all.filter(g => g.src === 'chess.com' && g.me && !/\//.test(g.tc) && (g.me === 'w' ? g.white : g.black).r).map(g => [g.t, (g.me === 'w' ? g.white : g.black).r]).sort((a, b) => a[0] - b[0]);
  const near = t => { let lo = 0, hi = own.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (own[m][0] < t) lo = m + 1; else hi = m; } return lo && t - own[lo - 1][0] < own[lo][0] - t ? own[lo - 1][1] : own[lo][1]; };
  for (const g of all) if (g.sum) {
    const li = isLi(g), P = { w: g.white.r, b: g.black.r }, base = {}, moves = g.sum.moves.length;
    for (const c of ['w', 'b']) base[c] = P[c] ? (li ? fromLichess(P[c]) : P[c]) : null;
    if (own.length && g.me && (li || !P[g.me])) { const o = other(g.me); base[g.me] = near(g.t); base[o] = clamp(P[o] && P[g.me] ? base[g.me] + P[o] - P[g.me] : base[o] ?? base[g.me], 100, 2800); }
    g.sum.lvl = { w: level(g.sum.acc.w, base.w ?? base.b ?? 800, (moves + 1) >> 1), b: level(g.sum.acc.b, base.b ?? base.w ?? 800, moves >> 1) };
  }
}
