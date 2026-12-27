# Fryske

An engine for Frisian draughts. The design is that of [shashki](https://github.com/grok-rs/draughts) (MIT) for Russian
draughts: principal variation search, a small network updated move by move, and learning from its own games. The code is
new, because shashki's is made for 32 squares. The network started from random numbers. It has never seen a game or a
score of Scan or of a person.

## Use

Without a word, `fryske` speaks the Hub protocol (version 2). The network is inside the program.
Parameters: `threads`, `hash` (MB), `multi-pv`, `net` (another network file).

## Rules

As on lidraughts: capture in eight directions, the capture worth most is compulsory (a king counts a little less than
two men, a king captures before a man at equal value), three moves in a row with one king while there are men, a draw
after 7 moves each with two kings against one and 2 each with one against one. `fryske positions N SEED` prints random
positions with their number of moves; `ref.cpp`, linked with the sources of Scan 3.1, prints Scan's numbers for them.

## Training

`loop.sh FIRST LAST POSITIONS NODES` repeats: games of the last network against itself, a new network from the last four
rounds, a match against the last one and one against Scan.

- `fryske selfplay OUT positions=N nodes=N seed=N [net=FILE]`
- `fryske train OUT DATA... millions=N`: on the processor, about 2 million positions a second on 4 cores
- `fryske match A B FILE pairs=N`: see `src/arena.rs`; FILE has a FEN, a tab and a score in men on each line
- `fryske bench DEPTH FILE net=X`: the number of nodes changes only if the search does

## Build

`cargo build --release` for this computer. For Windows, from Linux with mingw-w64:

    RUSTFLAGS="-C target-cpu=x86-64-v3" CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc \
      cargo build --release --target x86_64-pc-windows-gnu

`fryske learn FOLDER START.bin FILE minutes=N positions=N nodes=N threads=N` does what `loop.sh` does in one program, for
a given time. A new network only takes over if it wins its match. A file called `stop` in the folder ends it.
The network has 512 sums a side; `FRYSKE_WIDTH=256` when building makes a program for the smaller, older networks (the
network inside then is not used).

## The network inside

From 23 December 2026: 15 rounds of 8 million positions each (4,000 nodes a move) by networks of width 256, then this one
of width 512 from the last 8 rounds, 800 million samples. Against Scan 3.1, one thread each, 0.05 s a move: 76.7% in 568
games (+207 Elo, +184 to +231). Against the same training at width 256: 51.6% in 1,804 games. Longer times were not tried.
A score of 1.00 is about one man of Scan's scale (`MAN` in `src/hub.rs`; to be measured again for another network).
