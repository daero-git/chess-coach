# Chess Coach

A phone app that reviews my chess games: what went well, what went wrong, what level each game was played at, and what to work on.
Plain HTML and JavaScript with no build step and no server, like the French app. All analysis runs on the device.

## Put it on the phone

1. Serve this folder over HTTPS (GitHub Pages: Settings, Pages, deploy from `main`, folder `/`).
2. Open it in Safari, tap Share, then **Add to Home Screen**. Do this first: on iPhone the home screen app has its own storage.
3. Open the app and enter the Chess.com and Lichess usernames, or restore a backup from Settings.

New games are fetched each time the app opens. Analysis only runs while the app is open.

## Files

| File | What it does |
| --- | --- |
| `core.js` | Reads PGN, scores and classifies moves, accuracy, "played like" level |
| `coach.js` | Explanations, and the strengths and weaknesses on the Progress page |
| `sources.js` | Chess.com and Lichess download |
| `store.js` | Saved games, backup, optional gist sync |
| `engine.js` | Runs Stockfish in the background |
| `app.js` | Screens |
| `sw.js` | Offline support. Add any new file to its list |

## How the numbers work

- **Accuracy**: Chess.com's own figure if the game was reviewed there. Otherwise calculated, on a scale fitted to 150 of Chess.com's figures.
- **Played like**: the player's own rating, moved up or down by how far the game's accuracy was from what is typical at that rating.
  It is an estimate of Chess.com's "Game Rating", which Chess.com does not publish or document.
- If `summarise()` in `core.js` changes, raise `SUM_V` so saved games are recalculated. The engine does not need to run again.

## Test

`npm test` (needs Node 20 or later, nothing to install)

## Licences

Stockfish 19 Lite by nmrugg is GPL-3.0 (`engine/stockfish.COPYING.txt`, source: https://github.com/nmrugg/stockfish.js).
Pieces by Colin M.L. Burnett, GPL-2.0+ (the logo's knight is based on his). chess.js is BSD-2-Clause. Opening names from lichess-org/chess-openings, CC0.
