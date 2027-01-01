# Lidraughts Desktop

An analysis board for draughts that runs on Windows without internet. It is built from the analysis board and the studies of [lidraughts.org](https://lidraughts.org), with local engines instead of a server. It is not an official lidraughts project.

![The board and the Appearance panel](docs/screenshot.png)

## Features

- **Variants:** International, Frisian (on 8x8, 10x10, 12x12 and 14x14), Brazilian, Russian and Turkish draughts, Dameo, Altai draughts and Artamonov's checkers
- **Engines:** thirteen engines are included, and you can add any engine that speaks the Hub protocol. Two engines can run side by side, with up to five lines and a depth you set.
- **Game report:** accuracy, a graph, and symbols for good, brilliant and bad moves
- **Studies:** chapters, comments, symbols, arrows and variations, saved as files on your PC
- **Play against an engine:** with a clock, a chosen depth, and random opening positions for Frisian
- **Live Engine:** up to eight engine games at the same time, with Elo differences
- **Tactics finder:** forced lines in Frisian draughts
- **Opening explorer:** Brazilian games from lidraughts.org
- **Import:** PDN and FEN, PlayStrategy .pgn files, and games and public studies by their lidraughts.org address

## Install

1. Download `LidraughtsDesktop-1.1.0-win64.zip` from the [releases page](https://github.com/A9E4FF/LocalLidraughts/releases).
2. Unzip the whole folder anywhere you may write to, but not into "Program Files".
3. Start `Lidraughts Desktop.exe`.

Windows may warn about an unknown publisher, because the program is not signed. Choose "More info", then "Run anyway".

You need 64-bit Windows. Most of the engines also need a processor with AVX2 and BMI2 (Intel from 2013, AMD from 2017).

`README.txt` in the ZIP covers the example study, the engine folders and the settings.

## Engines in the release

| Variant | Engine | Licence |
| --- | --- | --- |
| International, Frisian | Scan 3.1, by Fabien Letouzey | GPL-3.0 |
| Frisian | rún_gen2, based on Scan 3.1 | GPL-3.0 |
| Frisian | Frisian NN | MIT |
| Brazilian | rún_brazilian, based on Scan 3.1 | GPL-3.0 |
| Brazilian | [Soberana](https://github.com/JefteHub/soberana) | GPL-3.0 |
| Russian | [shashki](https://github.com/grok-rs/draughts), by grok-rs | MIT |
| Dameo | Dameo NN | MIT |
| Altai draughts | Altai NN | MIT |
| Frisian on 8x8, 12x12, 14x14 | Frisian 8x8, 12x12 and 14x14 NN | MIT |
| Turkish | Turkish NN | MIT |
| Artamonov | Artamonov NN | MIT |

The source and networks of the "NN" engines are in [engines](engines). The other engines are not in this repository. The ZIP has each engine's licence, and the source code of Scan and both rún engines.

## On Android

`LidraughtsStudies-1.0.apk` on the releases page is a viewer for the study files (.lstudy) on a phone with Android 7 or newer. Its source is in [android](android).

## Lidraughts Frisian

A second program from the same source, for Frisian draughts only (8x8, 10x10, 12x12 and 14x14), with a start page, a board editor, an endgame database and a Solve button for positions of at most four pieces a side. Build it with `node build.mjs --frisian`; see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Build from source

You need [Node.js](https://nodejs.org).

    npm install
    npm run build
    npm test

The build is written to `dist/app`. Copy its contents over `resources\app` in the unzipped program folder. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for the source layout and the tests in the real app.

The International opening explorer is empty, because no free game collection is included. `explorer_build` has the scripts that make one from a PDN file.

## Licence

[AGPL-3.0](LICENSE), like [lidraughts](https://github.com/RoepStoep/lidraughts), which the interface comes from. Six piece sets and most of the two-colour boards come from [Soberana](https://github.com/JefteHub/soberana) (GPL-3.0).
