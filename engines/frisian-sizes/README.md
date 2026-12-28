# Frisian draughts on 8x8, 12x12 and 14x14

Three engines from one source, one program a board. The design is that of [shashki](https://github.com/grok-rs/draughts)
(MIT) by way of Fryske, our engine for 10x10: principal variation search, a small network updated move by move, and
learning from its own games. The networks started from random numbers and have never seen a game or a score of another
program or of a person.

## Use

Without a word a program speaks the Hub protocol (version 2); its variant is `frisian8`, `frisian12` or `frisian14`. The
network is inside. Parameters: `threads`, `hash` (MB), `multi-pv`, `net` (another network file).

## Rules

Those of 10x10: capture in eight directions, the capture worth most is compulsory (a king counts a little less than two
men, a king captures before a man at equal value), three moves in a row with one king while there are men, a draw after
7 moves each with two kings against one and 2 each with one against one. No authoritative source for the other boards was
found. Our choice: two empty rows at the start, so 12, 30 and 42 men a side.

A king among very many scattered pieces can have more ways to capture than can be counted. After `WAYS` steps
(`src/board.rs`) the search for ways stops; what it has not seen by then is left out.

Checks: built without a feature, the program plays 10x10 and gives the same moves as Fryske (perft 1 to 7, 20,000 random
positions at depth 3 with each of three seeds). `tools/rules.ts` compares the three boards with core/rules.ts of the
desktop app, 6,000 random positions each at depth 2: no difference on 8x8, 2 on 12x12 and 18 on 14x14. The 14 of these
that were looked into all came from the limits on the ways of a king and were gone with higher limits.

    perft   1    2     3      4       5        6
    8x8     7   49   302   1318    5682    22534
    12x12  11  121  1222   9246   64093   372511
    14x14  13  169  2042  19066  163057  1145877

## Frisian against International

Built with the feature `mixed` (program `versus`): 10x10, one side under the Frisian rules and the other under the
international ones. The `variant` parameter says which: `versusw` (White is Frisian) or `versusb`. The Frisian side starts
without the men of `REMOVED` in `src/board.rs`; the network has its own inputs for a view that is Frisian and one that is
not. A draw after 50 half-moves of kings without a capture. `tools/rules.ts` compares it with core/rules.ts as well
(a fifth field in `positions` names the Frisian side). Start files for `match` and `learn` begin with `w:` or `b:`, the
Frisian side.

## Build

`build.sh` makes the programs for this computer in bin/, `build-windows.sh` those for Windows in windows/ (from Linux with
mingw-w64). The networks in nets/ go inside. The features are b8, b12 and b14.

## Training

`tr/go.sh SIZE THREADS POSITIONS MINUTES` does it all: games with the hand-made evaluation, a first network, start
positions, then rounds of games, a new network and a match. A new network only takes over if it wins its match; `best.bin`
is the newest that did. A file called `stop` in the folder ends it. Started again, it goes on from the files that are there.

- `selfplay OUT positions=N nodes=N seed=N [net=FILE]`
- `train OUT DATA... millions=N`
- `starts OUT net=FILE count=N nodes=N`
- `learn FOLDER START.bin STARTS minutes=N positions=N nodes=N threads=N`
- `match A B STARTS pairs=N`: see `src/arena.rs`
- `tools/man.py`: what a man is worth with a network. Put it into `MAN` in `src/board.rs` for a new network, and MAN / 100
  into `winK` in core/judge.ts of the app.

The network of Frisian against International (nets/versus.bin) comes from 45 minutes of `learn` on 4 cores (9 rounds, 28 December 2026).

## State of 25 December 2026

`MAN` in the source is that of the networks trained on the PC (22 minutes, stopped on request), which are in the programs
installed there (best.bin). The files in nets/ here
are the OLDER first networks (330, 80 and 55): copy best.bin over them before building.
