// Stockfish in a background worker. Requests queue up; `first` puts one ahead of the background analysis.
import { NODES, uciReader } from './core.js';
let w = null, cur = null; const q = [], read = uciReader();
function start() {
  w = new Worker('engine/stockfish-19-lite-single.js');
  w.onmessage = e => { const r = read(String(e.data)); if (r && cur) { const c = cur; cur = null; c.ok(r); next(); } };
  w.onerror = () => { const all = [cur, ...q.splice(0)].filter(Boolean); cur = null; w.terminate(); w = null; all.forEach(x => x.no(new Error('The chess engine could not start'))); };
  w.postMessage('uci');
}
function next() { if (cur || !q.length) return; if (!w) start(); cur = q.shift(); if (cur.fresh) w.postMessage('ucinewgame'); w.postMessage('position fen ' + cur.fen); w.postMessage('go nodes ' + NODES); }
export const evaluate = (fen, { first = false, fresh = false } = {}) => new Promise((ok, no) => { q[first ? 'unshift' : 'push']({ fen, ok, no, fresh }); next(); });
