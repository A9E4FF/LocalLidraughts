# Our own engines

The sources of the engines this app ships and that we wrote ourselves. Scan, rún, Soberana and shashki are other
people's programs and are not here.

| Folder | Engines |
|---|---|
| `fryske` | Frisian NN (10x10) |
| `frisian-sizes` | Frisian on 8x8, 12x12 and 14x14 |
| `full-board` | Dameo NN, Altai NN, Turkish NN, Artamonov NN |
| `endgame` | makes the Frisian endgame databases (not an engine) |
| `solve` | the searches behind the Solve button of Lidraughts Frisian |

Each folder has its own README. The network in `nets/` is the one inside the installed program. Training data is not
kept in Git.
