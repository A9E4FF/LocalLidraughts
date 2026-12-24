# Development notes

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
    node test/engines_window.cjs    the Engines window (no engine needed)
    node test/many.cjs    a study with hundreds of chapters (GAMES=a PDN file with many games; no engine needed)
    node test/play.cjs    the same for playing against an engine

Dameo (rules as on PlayStrategy) and Altai draughts (shatra): board, moves, studies and files. Rules in core/dameo.ts and core/altai.ts, boards with pieces on every square in ui/draughtsground/src/full.ts, tests in test/dameo.ts, test/altai.ts and test/full.cjs.

Engines: app/engines.js lists the engines of the release, in the folder `engines` beside the program, with paths from the program folder. The list as changed in the Engines window is `engines\engines.json`; without that folder it is in the app data folder.

Install a build: copy the contents of `dist/app` over `resources\app` in the program folder.

| Folder | Content |
| --- | --- |
| app | Electron main process: window, files, engines, explorer data |
| src | desktop glue: start, toolbar, local study server, explorer, lidraughts import |
| core | rules, game tree, PDN, study files, engine helper, game report (report.ts) |
| src/look*.ts | theme, boards, pieces, coordinates: look.ts holds the lists, look_start.ts runs before the page is drawn, lookui.ts is the Appearance panel |
| core/play.ts, src/roundsrv.ts, src/playui.ts | playing against an engine: play.ts has the clocks, draw rules and thinking time, roundsrv.ts stands in for the lidraughts server, playui.ts is the window for a new game. A finished game can be added to the study in use (addGameToStudy in src/desktop.ts). src/book.ts draws a random start position from static/js/book_frisian.js, which book_build/analyse.cjs makes with Scan; the thresholds for "favourable" and "equal" are in src/book.ts. The game screen itself is lidraughts' ui/round |
| ui | the lidraughts web interface, with the desktop changes |
| static | page, styles, fonts, images |
| explorer_build | Brazilian: crawl.py, to_pdn.py, `npm run build-brazilian`. International: run.py with build_intl.cjs |

Fryske (shown as Frisian NN, `engines\fryske` in the release) is our own engine for Frisian, with a network trained on its own games. It speaks Hub itself. Its source is not in this repository.

UCI engines (Soberana) run through app/ucibridge.js, which translates to the Hub protocol. Soberana is in `engines\soberana` in the release (GPL-3.0, source: github.com/JefteHub/soberana).

The `.dark.css` style sheets are lidraughts' own dark theme (github.com/RoepStoep/lidraughts: analyse.free, analyse.study, site, nag-circle, compiled with sass 1.32). `round.css` and `round.dark.css` are compiled the same way from ui/round/css/build; that needs breakpoint-sass 2.7 in lidraughts/node_modules and a link `common` to ui/common beside ui. Six piece sets and most two-colour boards come from Soberana.

The older interface (`--old`) is only kept as built files in the installed app. License: AGPL, like lidraughts.
