// Gets games from Chess.com and Lichess. Both have free public APIs that a web page may call directly: no login or server.
import { parseGame } from './core.js';
async function get(url, what, headers) {
  let r; try { r = await fetch(url, { headers }); } catch (e) { throw new Error(`${what} can’t be reached. You may be offline, or it may be refusing requests right now. Try again later, or add a PGN file.`); }
  if (r.status === 404) throw new Error(`${what}: no player with that name`);
  if (r.status === 429) throw new Error(`${what} is asking us to slow down. Try again in a minute.`);
  if (!r.ok) throw new Error(`${what} answered with an error (${r.status}). Try again later.`);
  return r;
}
const same = (x, y) => (x || '').toLowerCase() === (y || '').toLowerCase();
// Each source returns {games, cursor}. Pass the cursor back next time to get only what is new.
export async function chesscom(user, cursor, onGames) {
  const u = encodeURIComponent(user.toLowerCase());
  const { archives } = await (await get(`https://api.chess.com/pub/player/${u}/games/archives`, 'Chess.com')).json();
  const month = x => x.split('/').slice(-2).join('/'), todo = archives.filter(x => !cursor || month(x) >= cursor).reverse();
  for (const url of todo) {
    const { games } = await (await get(url, 'Chess.com')).json(), out = [];
    for (const x of games) {
      if (x.rules !== 'chess' || !x.pgn) continue;
      try { out.push({ ...parseGame(x.pgn), id: 'cc:' + x.url.split('/').pop(), src: 'chess.com', url: x.url, t: x.end_time * 1000, me: same(x.white.username, user) ? 'w' : 'b',
        ...(x.accuracies ? { ref: { w: Math.round(x.accuracies.white * 10) / 10, b: Math.round(x.accuracies.black * 10) / 10 } } : {}) }); } catch (e) { /* no moves, or not a standard start */ }
    }
    await onGames(out);
  }
  return archives.length ? month(archives[archives.length - 1]) : cursor;
}
export async function lichess(user, cursor, onGames) {
  const q = new URLSearchParams({ pgnInJson: 'true', clocks: 'true', opening: 'false', perfType: 'ultraBullet,bullet,blitz,rapid,classical,correspondence' }); if (cursor) q.set('since', cursor);
  const txt = await (await get(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?${q}`, 'Lichess', { Accept: 'application/x-ndjson' })).text(), out = [];
  for (const line of txt.split('\n')) {
    if (!line.trim()) continue; const x = JSON.parse(line); if (x.variant !== 'standard' || !x.moves) continue;
    try { out.push({ ...parseGame(x.pgn), id: 'li:' + x.id, src: 'lichess', url: 'https://lichess.org/' + x.id, t: x.lastMoveAt, me: same(x.players.white.user?.name, user) ? 'w' : 'b' }); } catch (e) { /* skip */ }
    cursor = Math.max(cursor || 0, x.createdAt + 1);
  }
  await onGames(out); return cursor;
}
