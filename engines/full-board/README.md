# Dameo NN, Altai NN, Turkish NN and Artamonov NN

Four engines from one source, on the design of Fryske (Frisian) and [shashki](https://github.com/grok-rs/draughts) (MIT):
principal variation search, a small network updated move by move, and learning from its own games. The networks started
from random numbers.

- `./build.sh`: all programs for this computer into `bin/`; `./build-windows.sh`: for Windows, from Linux with mingw-w64.
  The network inside is `nets/<game>.bin`.
- `src/dameo.rs`, `altai.rs`, `turkish.rs`, `artamonov.rs`: board and rules. They are the rules of the desktop app; to compare:
  `bin/altai positions 40000 1 2 | node rules.cjs altai` (`tools/rules.ts` says how to build it).
- Without a word the program speaks the Hub protocol (version 2): `variant`, `threads`, `hash` (MB), `multi-pv`, `net`.
  Positions and moves as `from_hub` in these files describes them.

## Training

    dameo selfplay before0.dat positions=2500000 nodes=1200      without net=: a hand-made evaluation plays
    dameo train n0.bin before0.dat millions=40
    dameo starts starts.txt net=n0.bin count=2000                even positions for matches
    dameo learn FOLDER n0.bin starts.txt minutes=60 positions=2000000 nodes=1500 threads=2 window=5 millions=100 pairs=200

`dameo match net=a.bin,ms=20 net=b.bin,ms=20 starts.txt pairs=200` plays two networks or settings against each other.
