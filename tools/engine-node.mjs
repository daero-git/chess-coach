// Runs the app's own engine file under Node: used by the tests and by analyse.mjs.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { NODES, uciReader } from '../core.js';
export function startEngine() {
  const p = spawn(process.execPath, [fileURLToPath(new URL('../engine/stockfish-19-lite-single.js', import.meta.url))], { stdio: ['pipe', 'pipe', 'ignore'] });
  let done = null; const read = uciReader();
  createInterface({ input: p.stdout }).on('line', l => { const r = read(l); if (r && done) { const f = done; done = null; f(r); } });
  p.stdin.write('uci\n');
  return { newGame: () => p.stdin.write('ucinewgame\n'), quit: () => p.kill(),
    evaluate: fen => new Promise(ok => { done = ok; p.stdin.write(`position fen ${fen}\ngo nodes ${NODES}\n`); }) };
}
