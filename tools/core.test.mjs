// node --test tools/core.test.mjs   (uses the real engine; public-domain games only)
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { analyse, hashId, makeBook, parseGame, setLevels, splitPgn, summarise, uciReader, winPct } from '../core.js';
import { insights, note, outcome, story } from '../coach.js';
import { startEngine } from './engine-node.mjs';
const book = makeBook(JSON.parse(fs.readFileSync(new URL('../openings.json', import.meta.url))));
const OPERA = `[Event "Opera"]\n[White "Morphy"]\n[Black "Duke"]\n[Date "1858.11.02"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;
const run = async (pgn, me = 'w') => { const g = { id: 'x', ...parseGame(pgn), me }, E = startEngine(); E.newGame(); g.an = await analyse(g.sans, E.evaluate); E.quit(); g.sum = summarise(g, book); setLevels([g]); return g; };

test('splits files with several games, clocks, comments and variations', () => {
  const two = `${OPERA}\r\n\r\n[Event "B"]\n[Result "0-1"]\n\n1. f3 {[%clk 0:09:58.1]} 1... e5 {[%clk 0:10:00]} 2. g4 {[%clk 0:09:50]} (2. e4 Nc6) 2... Qh4# {[%clk 0:09:55]} 0-1\n`;
  const L = splitPgn(two).map(parseGame); assert.equal(L.length, 2); assert.equal(L[1].sans, 'f3 e5 g4 Qh4#'); assert.deepEqual(L[1].clk, [598.1, 600, 590, 595]);
  assert.throws(() => parseGame('1. e5 e4')); assert.deepEqual(splitPgn(' '), []); assert.notEqual(hashId('a'), hashId('b'));
});
test('reads engine lines: ignores bounds without cutting numbers short', () => {
  const r = uciReader(); r('info depth 9 score cp 55 nodes 1 pv e2e4 e7e5'); r('info depth 10 score cp 1076 lowerbound nodes 2 pv d2d4');
  assert.deepEqual(r('bestmove e2e4'), { cp: 55, pv: ['e2e4', 'e7e5'] });
  r('info depth 10 score mate -3 nodes 2 pv d2d4'); assert.deepEqual(r('bestmove d2d4'), { mate: -3, pv: ['d2d4'] });
});
test('win chances are symmetric', () => { assert.equal(winPct(0), 50); assert.ok(Math.abs(winPct(200) + winPct(-200) - 100) < 1e-9); assert.equal(winPct(99999), 100); });
test('a brilliant game: winner scores far higher, story and opening are right', async () => {
  const g = await run(OPERA); assert.equal(g.an.e.length, 34); assert.match(g.sum.op.name, /Philidor/); assert.ok(g.sum.acc.w > g.sum.acc.b + 10); assert.ok(g.sum.lvl.w > g.sum.lvl.b + 300);
  assert.equal(outcome(g), 'win'); assert.match(story(g), /early|well/); for (let i = 0; i < 33; i++) assert.ok(note(g, i).text.length > 5); assert.equal(g.sum.moves[32].k, 'best');
});
test('fool’s mate: names the move that allowed it; seen from Black, the loser is the opponent', async () => {
  const g = await run('[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1', 'w'), n = note(g, 2); assert.equal(g.sum.moves[2].th, 'allowedMate'); assert.match(n.text, /lets them force checkmate, starting with Qh4#/);
  g.me = 'b'; assert.match(note(g, 2).text, /lets you force checkmate/);
});
test('hanging a queen and missing it are both explained', async () => {
  const g = await run('[Result "*"]\n\n1. e4 e5 2. Qh5 Nc6 3. Qxh7 a6 4. Nf3 *'); assert.match(note(g, 4).text, /queen can simply be taken on h7/); assert.equal(g.sum.moves[5].th, 'missedCapture'); assert.match(note(g, 5).text, /queen on h7/);
  const I = insights([g]); assert.equal(I.themes.find(t => t.k === 'hung').me, 1); assert.equal(I.themes.find(t => t.k === 'missedCapture').opp, 1);
});
test('levels: judged against the player’s own rating, one scale for both sites', () => {
  const mk = (src, t, me, w, b, aw, ab) => ({ src, t, me, tc: '600', white: { r: w }, black: { r: b }, sum: { acc: { w: aw, b: ab }, moves: Array(60) } });
  const G = [mk('chess.com', 1, 'w', 361, 343, 79.9, 56.4), mk('lichess', 1.4, 'b', 1530, 1480, 63, 63), mk('chess.com', 3, 'w', 1500, 1500, 72, 90)]; setLevels(G);
  assert.ok(Math.abs(G[0].sum.lvl.w - 1050) <= 100, 'close to the 1050 Chess.com gave: ' + G[0].sum.lvl.w); assert.ok(G[0].sum.lvl.b <= 150);
  assert.ok(G[1].sum.lvl.b < 500, 'uses the Chess.com rating, not 1480'); assert.ok(Math.abs(G[2].sum.lvl.w - 1500) <= 60); assert.ok(G[2].sum.lvl.b > 1900);
});
