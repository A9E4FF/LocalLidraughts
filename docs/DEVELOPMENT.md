# Lidraughts Desktop: source

`resources\app` in the program folder is built from this repository.

    npm install          once (needs Node.js)
    npm run build        writes dist/app
    npm test             rules and PDN tests
    node test/e2e.cjs    tests in the real app (see the top of that file)
    node test/look.cjs    the same for the Appearance panel
    node test/brazilian.cjs    the same for the Brazilian engines
    node test/russian.cjs      Russian draughts with shashki
    node test/fryske.cjs       Frisian draughts with Fryske
    node test/full.cjs         Dameo and Altai draughts (no engine needed)
    node test/frisian_sizes.cjs Frisian on 8x8, 12x12 and 14x14 (engines optional: ENGINES=folder)
    node test/turkish_artamonov.cjs    Turkish draughts and Artamonov's checkers (no engine needed)
    node test/full_engines.cjs    these four games with their own engines
    node test/engines_window.cjs    the Engines window (no engine needed)
    node test/tactics.cjs    the tactics finder (SCAN=path to Scan, optional: what the box says about the engine)
    node test/live.cjs     Live Engine (SCAN=, optional SOBERANA= and BIG=path to the Frisian 14x14 engine)
    node test/many.cjs    a study with hundreds of chapters (GAMES=a PDN file with many games; no engine needed)
    node test/play.cjs    the same for playing against an engine

Dameo (rules as on PlayStrategy) and Altai draughts (shatra): board, moves, studies and files. Rules in core/dameo.ts and core/altai.ts, boards with pieces on every square in ui/draughtsground/src/full.ts, tests in test/dameo.ts, test/altai.ts and test/full.cjs.

Frisian draughts on 8x8, 12x12 and 14x14 (frisian8, frisian12, frisian14 in core/rules.ts): the rules of 10x10 on another board. Our choices, as no authoritative source was found for these sizes: two empty rows at the start (12, 30 and 42 men a side), and the same draw rules for kings. PDN: Variant "Frisian 12x12" with GameType "40,W,12,12,N2,0"; 10x10 stays "40". A king that captures among very many scattered pieces has more ways than can be counted: core/rules.ts and the engines stop looking after a fixed number of steps (WAYS), which in random positions with many kings can leave out a longer capture. Their source and networks are in engines/frisian-sizes.

PlayStrategy's .pgn files are read too (core/pdn.ts, test/playstrategy.ts): P1 and P2 become White and Black, clock times and engine scores are dropped, a capture written jump by jump ("8x28" "28x26") is joined, Frysk! gets its starting position and Dameo's "a3a5,a5c5" is read as one capture. Its antidraughts, breakthrough, Portuguese, pool and English games are refused, and "From Position" games lack their starting position in the file.

Turkish draughts (rules of the Turkish federation TUDAF): core/turkish.ts, test/turkish.ts; squares are always called a1 to h8, PDN game type 30. Our choice: a draw after 50 moves by each side without a capture or a man going forward.

Artamonov's checkers (rules as on checkers.fandom.com, "Odnocvetnie Shashki"): core/artamonov.ts, test/artamonov.ts. All pieces are white and belong to both sides, so `Variant.shared` replaces every comparison of colours. The FEN ends with `:Tw,b,last,late`: pieces taken by White and Black, the piece that may not be moved, half-moves made with 4 pieces or less. Our choices: White begins, the piece moved last may not capture either, the third repetition ends a game in Play and the pieces taken decide.

Engines: app/engines.js lists the engines of the release, in the folder `engines` beside the program, with paths from the program folder; new ones are also found in a folder `engines` next to the program's folder. The list as changed in the Engines window is `engines\engines.json`; without that folder it is in the app data folder.

Install a build: copy the contents of `dist/app` over `resources\app`.

| Folder | Content |
| --- | --- |
| app | Electron main process: window, files, engines, explorer data |
| src | desktop glue: start, toolbar, local study server, explorer, lidraughts import |
| src/live.ts, core/live.ts | Live Engine, see below |
| core | rules, game tree, PDN, study files, engine helper, game report (report.ts) |
| src/look*.ts | theme, boards, pieces, coordinates: look.ts holds the lists, look_start.ts runs before the page is drawn, lookui.ts is the Appearance panel |
| core/play.ts, src/roundsrv.ts, src/playui.ts | playing against an engine: play.ts has the clocks, draw rules and thinking time, roundsrv.ts stands in for the lidraughts server, playui.ts is the window for a new game. A finished game can be added to the study in use (addGameToStudy in src/desktop.ts). src/book.ts draws a random start position from static/js/book_frisian.js, which book_build/analyse.cjs makes with Scan; the thresholds for "favourable" and "equal" are in src/book.ts. The game screen itself is lidraughts' ui/round |
| ui | the lidraughts web interface, with the desktop changes |
| static | page, styles, fonts, images |
| explorer_build | Brazilian: crawl.py, to_pdn.py, `npm run build-brazilian`. International: run.py with build_intl.cjs |

Live Engine: the button next to Play. Up to eight games between engines at the same time, side by side or one of them large. core/live.ts has the openings (four random half-moves that lose no material, or equal book positions; each played twice with colours changed), the draws that keep a game from going on for ever (third repetition, 400 half-moves, 600 on 12x12 and 14x14: our choices) and the scores, with the Elo difference of each pair of engines and its 95% confidence interval (normal approximation from wins, draws and losses; a match is one variant, pair of engines, time and depth, and lasts until Clear); src/live.ts is the screen. "Save as study" writes the finished games and those still running to a .lstudy file, one chapter each, with the scores as the study's description. Every board has engine processes of its own (live:* in app/engines.js) with one thread each, tables of at most 2^22 entries and endgame bases of at most 5 pieces. The games are kept (localStorage ld.live) and go on when the screen is opened again; while another screen is shown they wait.

Fryske (engines/fryske) is our own engine for Frisian, with a network trained on its own games. It speaks Hub itself. Its source and README are in engines/fryske.

Tactics finder (Frisian): the button with the lightning or the key t. It follows offers that the opponent has to take until the captures stop, in about 10 ms and without an engine. With "Exchanges" on it also shows ordinary exchanges, and the engine chosen for Frisian scores and sorts all lines (depth 14), as the finder's own rough score orders exchanges little better than chance. The finder is Rust: tactics/src/shots.rs and board.rs are copies from the project frisian-gpu, unchanged but for the last line of shots.rs, which adds our each.rs (every move instead of the best one) (MIT, tactics/LICENSE.txt). core/tactics.ts calls it and leaves out what is not worth showing, src/tactics.ts is the box on the board. After a change in tactics/: `cargo build --release --target wasm32-unknown-unknown` there, then copy target/wasm32-unknown-unknown/release/tactics.wasm to core/tactics.wasm.

UCI engines (Soberana) run through app/ucibridge.js, which translates to the Hub protocol. Soberana is in engines\soberana (GPL-3.0, source: github.com/JefteHub/soberana).

The `.dark.css` style sheets are lidraughts' own dark theme (github.com/RoepStoep/lidraughts: analyse.free, analyse.study, site, nag-circle, compiled with sass 1.32). `round.css` and `round.dark.css` are compiled the same way from ui/round/css/build; that needs breakpoint-sass 2.7 in lidraughts/node_modules and a link `common` to ui/common beside ui. Six piece sets and most two-colour boards come from Soberana.

The older interface (`--old`) is only kept as built files in the installed app. License: AGPL, like lidraughts.

Phone app (Android 7 and newer): `android/` is a viewer for .lstudy files. android/web has its pages, which use core, src/look.ts, src/treejson.ts and the board of this app; android/java opens and keeps the files. `android/build.sh <key folder> <apk>` builds it without Google's SDK (Ubuntu packages, see the file). Tests: `node android/test/web.cjs` (pages) and `android/test/phone.sh <apk>` (Android side). Updates must be signed with the same key, which is not in this repository.

Our own engines: `engines/` (Rust, one Cargo project a folder).

## Lidraughts Frisian

`npm run build -- --frisian` (or `node build.mjs --frisian`) writes dist/frisian, the program with the Frisian boards only and a start page (core/edition.ts, src/home.ts). Test: test/frisian_edition.cjs.

node test/solve.cjs    the Solve button with a real solver (SOLVER=a solver.json, see the file)
Endgame databases (Frisian 8x8 and 10x10, up to 5 pieces) in the explorer box of the analysis board: core/egdb.ts, read in the main process (core/egdb_main.ts, built to egdb.js) from the folder "endgames" beside the program or next to its folder. frisian8/*.feg and frisian10/*.feg are ours (engines/endgame makes them: `cargo run --release --features b8 -- 5 frisian8`, without the feature for 10x10: `-- 4 frisian10`). 8x8 with 5 pieces is 1,362,477,004 positions and takes about half an hour on 4 cores with 15 GB (a run that was broken off goes on from the .all files); frisian/2 to 5 are Scan's bitbases (bb_frisian.zip from the Scan page, GPL-3, results only). Tests: test/egdb.ts (EGDB=that folder) and test/egdb.cjs.

Board editor (Lidraughts Frisian only, src/editor.ts, test/frisian_edition.cjs): looks like lidraughts.org/editor (bar of spare pieces, list of actions, FEN below); analyse, play or add the position to the study. It has a small board of its own.

Solve (Lidraughts Frisian only): the button "Solve" on the analysis board takes a 10x10 position with at most 4 pieces a side and says White wins, Black wins, draw or too hard, with an arrow for the first move. It asks the program solve10 "can White win?" and "can Black win?" (core/solve.ts, src/solve.ts, app/solve.js). solve10 and its 5-piece databases are built from Rein Halbersma's egdb-draughts (Boost Software License); the programs and the databases are not part of this repository. Where they are stands in `solver\solver.json` beside the program or next to its folder: `{ "exe": "...\\solve10-bigcheck.exe", "db": "...\\db", "memoryMB": 512, "threads": 11, "seconds": 60, "roomBits": 23, "walkBits": 23 }`. The solver in use is solve10-fixed.exe (solve10 with a lost answer put right and a line "BEST move FEN"); the first one works too. A win or a "cannot win" is shown only after the solver's own check; anything else is "too hard". For a win the shortest winning line follows (engines/solve/shortest.cpp; `"shortest"` and `"line"` in solver.json, by default shortest.exe and solve10-line.exe beside it, `"shortestMB"` 4000). If it is not found in time, a line of the proof is shown and marked "not proven shortest". The time limit is set in the box (1 minute to 1 hour, 5 minutes to start with). The solver is not told how many moves a king has made in a row. Test: test/solve.cjs.

## Versions

This folder is one Git repository. A version is a commit (`git log`), so there is no need for dated copies of the source. `git show <commit>:<file>` shows an old file; `git tag` names the releases.
