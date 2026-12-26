// Turns the numbers into words: what a move did, why it was wrong, and what to work on.
import { Chess } from './lib/chess.js';
import { PIECE, BAD, diagnose, follow, uci, phaseOf, targets, isMate, mateIn, winPct, mean } from './core.js';

export const KIND = {
  best: { i: '★', n: 'Best' }, excellent: { i: '✓', n: 'Excellent' }, good: { i: '✓', n: 'Good' }, book: { i: '📖', n: 'Book' },
  inaccuracy: { i: '?!', n: 'Inaccuracy' }, mistake: { i: '?', n: 'Mistake' }, miss: { i: '✕', n: 'Miss' }, blunder: { i: '??', n: 'Blunder' },
};
export const THEME = {
  hung: { n: 'Leaving pieces undefended', good: 'Keeping your pieces protected', tip: 'Before you let go of the piece, ask: “After this move, what can they capture for free?” Check the square you are moving to and everything the piece was guarding.' },
  ignored: { n: 'Missing the opponent’s threat', good: 'Spotting threats', tip: 'After every opponent move, first ask: “What does that attack?” Only then look for your own idea.' },
  allowedTactic: { n: 'Walking into forks and tactics', good: 'Avoiding forks and tactics', tip: 'Look at their checks and knight jumps before you move. Loose pieces and an exposed king are what forks hit.' },
  allowedMate: { n: 'Allowing checkmate', good: 'Keeping your king safe', tip: 'Castle early, and when their queen comes near your king, look at every check they have before doing anything else.' },
  missedCapture: { n: 'Not taking free material', good: 'Taking free material', tip: 'Scan the board for undefended enemy pieces on every move. Count attackers against defenders.' },
  missedTactic: { n: 'Missing a winning combination', good: 'Finding combinations', tip: 'Look at checks, then captures, then threats, and follow each one two moves deep.' },
  missedMate: { n: 'Missing checkmate', good: 'Finding checkmate', tip: 'When their king is exposed, check every single check you have. Mate-in-1 and mate-in-2 puzzles build this quickly.' },
  lostPawn: { n: 'Giving away pawns', good: 'Holding on to pawns', tip: 'Count attackers and defenders on each pawn before you move a piece that guards it.' },
  openingPlay: { n: 'Opening development', good: 'Opening development', tip: 'Centre pawn, knights, bishops, castle. Avoid moving one piece twice or bringing the queen out early.' },
  endgamePlay: { n: 'Endgame technique', good: 'Endgame technique', tip: 'Bring your king into the game, push passed pawns, and put rooks behind them.' },
  positional: { n: 'Drifting without a plan', good: 'Middlegame planning', tip: 'When nothing is hanging, improve your worst-placed piece instead of making a random pawn move.' },
};
const a = t => 'a ' + PIECE[t], worth = net => { const n = Math.abs(net); return n >= 8 ? 'about a queen' : n >= 5 ? 'about a rook' : n >= 3 ? 'about a piece' : n >= 2 ? 'about two pawns' : 'a pawn'; };
const cap = s => s[0].toUpperCase() + s.slice(1);

// Position before move i, plus the move itself.
export function at(g, i) { const c = new Chess(), L = g.sans.split(' '); for (let k = 0; k < i; k++) c.move(L[k]); const fen = c.fen(), m = L[i] ? c.move(L[i]) : null; return { fen, m, after: c.fen() }; }
export function sanLine(fen, line, max = 6) {
  const c = new Chess(fen); let out = [], n = +fen.split(' ')[5];
  for (const u of line.slice(0, max)) { const w = c.turn() === 'w'; let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { break; } out.push((w ? n + '. ' : out.length ? '' : n + '… ') + m.san); if (!w) n++; }
  return out.join(' ');
}
// What a sound move achieves, in a few words.
function idea(fen, u) {
  const c = new Chess(fen); let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { return ''; }
  if (m.san.includes('#')) return 'is checkmate';
  if (m.promotion) return `promotes to ${a(m.promotion)}`;
  if (/^O-O/.test(m.san)) return 'gets your king to safety and brings a rook into play';
  const t = targets(c, m.to).sort((x, y) => 'pnbrqk'.indexOf(y.type) - 'pnbrqk'.indexOf(x.type));
  if (m.captured) return `takes the ${PIECE[m.captured]} on ${m.to}`;
  if (t.length >= 2) return `attacks the ${PIECE[t[0].type]} and the ${PIECE[t[1].type]} at the same time`;
  if (/\+/.test(m.san)) return 'gives check';
  if (t.length) return `attacks the ${PIECE[t[0].type]} on ${t[0].square}`;
  const home = m.color === 'w' ? '1' : '8';
  if ('nb'.includes(m.piece) && m.from[1] === home) return `develops your ${PIECE[m.piece]}`;
  if (m.piece === 'p' && 'de'.includes(m.to[0]) && '45'.includes(m.to[1])) return 'fights for the centre';
  return '';
}

// Everything the walkthrough shows for move i. `me` is 'w', 'b' or null.
export function note(g, i) {
  const { fen, m, after } = at(g, i), side = i % 2 ? 'b' : 'w', s = side === 'w' ? 1 : -1, an = g.an, o = g.sum.moves[i], mine = g.me === side;
  const best = an.pv[i].split(' ').filter(Boolean), reply = an.pv[i + 1].split(' ').filter(Boolean);
  const bestSan = best[0] ? sanLine(fen, best, 1).replace(/^\d+(\.|…) /, '') : '', repSan = reply[0] ? sanLine(after, reply, 1).replace(/^\d+(\.|…) /, '') : '';
  const you = mine ? 'you' : 'your opponent', You = cap(you), your = mine ? 'your' : 'their', they = mine ? 'they' : 'you';
  const w0 = s > 0 ? winPct(an.e[i]) : 100 - winPct(an.e[i]), w1 = s > 0 ? winPct(an.e[i + 1]) : 100 - winPct(an.e[i + 1]);
  let text = '', threat = false;
  if (o.l >= 5 || BAD.includes(o.k)) {
    const d = diagnose(fen, m, i, an, side, phaseOf(new Chess(fen), i)); threat = ['hung', 'ignored', 'allowedTactic', 'allowedMate', 'lostPawn'].includes(d.theme);
    text = {
      missedMate: () => `${You} had checkmate ${d.n === 1 ? 'on the spot' : `in ${d.n}`} with ${bestSan}.`,
      allowedMate: () => `This lets ${mine ? 'them' : 'you'} force checkmate${d.n > 1 ? ` in ${d.n}` : ''}, starting with ${repSan}.`,
      hung: () => d.how === 'moved' ? `The ${PIECE[d.piece]} can simply be taken on ${d.sq}: ${repSan} costs ${you} ${worth(d.net)}.` : `This leaves ${your} ${PIECE[d.piece]} on ${d.sq} unprotected: ${repSan} costs ${you} ${worth(d.net)}.`,
      ignored: () => `${cap(your)} ${PIECE[d.piece]} on ${d.sq} was already under attack, and this move doesn’t deal with it. ${repSan} costs ${you} ${worth(d.net)}.`,
      allowedTactic: () => d.fork ? `This allows ${repSan}, which hits ${your} ${PIECE[d.fork[0]]} and ${PIECE[d.fork[1]]} at once.` : `This allows ${repSan}, and ${you} will lose ${worth(d.net)} in the next few moves.`,
      missedCapture: () => `${You} could have taken the ${PIECE[d.piece]} on ${d.sq} with ${bestSan} and come out ahead.`,
      missedTactic: () => `${You} had a combination: ${bestSan} wins ${worth(d.net)} by force.`,
      lostPawn: () => d.piece === 'p' ? `This lets ${mine ? 'them' : 'you'} take a pawn with ${repSan}.` : `After ${repSan}, the exchanges leave ${you} a pawn or so behind.`,
    }[d.theme]?.() || (w0 >= 75 && w1 >= 40 ? `This lets ${mine ? 'a winning position' : 'their winning position'} slip away; it’s now close to level.` : w0 >= 60 && w1 < 40 ? `This turns ${mine ? 'a good position' : 'their good position'} into a worse one.` : w1 <= 25 ? `No piece falls right away, but the position is now very difficult for ${you}.` : `No piece falls right away, but it gives up a good part of ${your} position.`);
    const why = bestSan && !['missedMate', 'missedCapture', 'missedTactic'].includes(d.theme) ? idea(fen, best[0]) : '';
    if (bestSan && !['missedMate', 'missedCapture', 'missedTactic'].includes(d.theme)) text += ` Better was ${bestSan}${why ? `, which ${mine ? why : why.replace(/\byour\b/g, 'their')}` : ''}.`;
    if (mine && o.sp != null && o.sp < 4) text += ` You played it in ${Math.max(1, Math.round(o.sp))} second${o.sp >= 1.5 ? 's' : ''}; this was a moment to slow down.`;
  } else if (m.san.endsWith('#')) text = mine ? 'Checkmate. Well finished!' : 'Checkmate.';
  else if (o.k === 'book') text = `A known opening move${g.sum.op.name !== 'Unusual opening' ? ` (${g.sum.op.name})` : ''}.`;
  else {
    const w = idea(fen, uci(m)), txt = w && !mine ? w.replace(/\byour\b/g, 'their') : w;
    text = o.pun ? `${mine ? 'Your opponent had just slipped, and you' : 'You had just slipped, and they'} made the most of it.` : o.k === 'best' ? 'The engine’s first choice.' : 'A sound move.';
    if (txt) text += ` It ${txt}.`;
    if (o.k !== 'best' && bestSan && o.l >= 2) text += ` ${bestSan} was a little stronger.`;
  }
  const isBad = o.l >= 5 || BAD.includes(o.k);
  return { fen, after, m, o, side, mine, text, best: best[0], bestSan, bad: isBad, reply: threat ? reply[0] : null, bestLine: best.length > 1 ? sanLine(fen, best) : '', replyLine: isBad && reply.length > 1 ? sanLine(after, reply) : '' };
}

// The one-line story of the game, from the user's side.
export function story(g) {
  const me = g.me || 'w', s = me === 'w' ? 1 : -1, w = g.an.e.map(e => (s > 0 ? winPct(e) : 100 - winPct(e)));
  const res = outcome(g), hi = Math.max(...w), lo = Math.min(...w);
  if (res === 'win') return lo < 15 ? 'You were losing badly and turned it around.' : w.slice(8).every(x => x >= 45) ? 'You took the lead early and never gave it back.' : 'A back-and-forth game that you finished well.';
  if (res === 'loss') return hi > 85 ? 'You were winning this one. The key is where it slipped.' : w.slice(8).every(x => x <= 55) ? 'You were on the back foot from early on. Look at the first big mistake.' : 'It was close for a while. One or two moments decided it.';
  return hi > 85 ? 'You had a winning position and it ended in a draw.' : lo < 15 ? 'You saved half a point from a losing position.' : 'A balanced game.';
}
export const outcome = g => (!/^(1-0|0-1|1\/2-1\/2)$/.test(g.result) ? '' : g.result === '1/2-1/2' ? 'draw' : (g.result === '1-0') === ((g.me || 'w') === 'w') ? 'win' : 'loss');
// Two highlights and two lowlights for the summary screen: move indexes.
export function moments(g) {
  const me = g.me === 'b' ? 1 : 0, L = g.sum.moves.map((m, i) => ({ ...m, i })).filter(m => m.i % 2 === me);
  return { bad: L.filter(m => BAD.includes(m.k)).sort((x, y) => y.l - x.l).slice(0, 3).sort((x, y) => x.i - y.i), good: L.filter(m => m.pun).slice(0, 3) };
}

// ---------- Progress: compares the user with the opponents they actually faced ----------
export function insights(games) {
  const G = games.filter(g => g.sum && g.me), n = G.length; if (!n) return null;
  const T = {}; for (const k in THEME) T[k] = { k, me: 0, opp: 0, cost: 0, games: [] };
  const ph = { o: [[], []], m: [[], []], e: [[], []] }, pun = [[0, 0], [0, 0]], quick = [0, 0], slow = [0, 0], op = new Map();
  let ahead = 0, held = 0, behind = 0, saved = 0, flagged = 0, moves = [0, 0];
  for (const g of G) {
    const me = g.me === 'w' ? 0 : 1, M = g.sum.moves, res = outcome(g), w = g.an.e.map(e => (me ? 100 - winPct(e) : winPct(e)));
    M.forEach((m, i) => {
      const opp = i % 2 === me ? 0 : 1; moves[opp]++;
      ph[m.ph][opp].push(m.l);
      if (m.th) { const t = T[m.th]; if (opp) t.opp++; else { t.me++; t.cost += m.l; t.games.push([g.id, i]); } }
      if (i && M[i - 1].l >= 10) { pun[opp][1]++; if (m.pun) pun[opp][0]++; }
      if (!opp && m.sp != null && m.k !== 'book') { const q = m.sp < 4 ? quick : slow; q[1]++; if (m.l >= 10) q[0]++; }
    });
    if (w.some(x => x >= 85)) { ahead++; if (res === 'win') held++; }
    if (w.some(x => x <= 15)) { behind++; if (res && res !== 'loss') saved++; }
    if (res === 'loss' && /time/i.test(g.term)) flagged++;
    const fam = g.sum.op.name.split(':')[0], key = (me ? 'b' : 'w') + fam, q = op.get(key) || { side: me ? 'b' : 'w', name: fam, n: 0, pts: 0, lv: [] };
    q.n++; q.pts += res === 'win' ? 1 : res === 'draw' ? 0.5 : 0; const lv = g.sum.lvl[g.me]; if (lv) q.lv.push(lv); op.set(key, q);
  }
  const themes = Object.values(T).map(t => ({ ...t, per: t.me / n, oper: t.opp / n, costPer: t.cost / n }));
  const rate = p => (p[1] ? p[0] / p[1] : null);
  // Weak: costs the most per game. Strong: clearly rarer than for opponents (with enough of them to mean something).
  const weak = themes.filter(t => t.me >= 2).sort((x, y) => y.costPer - x.costPer);
  const strong = themes.filter(t => t.me + t.opp >= Math.max(5, n / 5) && t.me < t.opp * 0.85).sort((x, y) => x.me / x.opp - y.me / y.opp);
  return { n, themes, weak, strong, phases: Object.fromEntries(Object.entries(ph).map(([k, v]) => [k, { me: mean(v[0]), opp: mean(v[1]), n: v[0].length }])),
    punish: { me: rate(pun[0]), opp: rate(pun[1]), n: pun[0][1] }, quick: { q: rate(quick), s: rate(slow), n: quick[1] }, hold: { ahead, held }, save: { behind, saved }, flagged,
    openings: [...op.values()].filter(o => o.n >= 3).sort((x, y) => y.n - x.n) };
}
