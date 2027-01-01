# Programs behind the "Solve" button

`shortest.cpp` finds the shortest forced win of a 4 against 4 Frisian position: a proof-number search with a limit on
the half-moves, which is raised by two until there is a win. `solve10-line.cpp` is solve10-fix.cpp (the solver with
the lost answer put right, from the Frysk! proof project) with a function that prints a whole line of its proof, used
when the shortest one is not found in time. Both include `tbgen/tbgen.cpp` of Rein Halbersma's egdb-draughts (commit
c3a7be4, Boost Software License) and need its databases up to 5 pieces; put these files into `tbgen/`.

Also needed: ludi-dctl, ludi-geom, ludi-tree, xstd-bits, xstd-ints, xstd-misc (all as of 2026-12-31 noon), Boost 1.92
headers and zstd. In tbgen.cpp replace the two `append_range` calls by `insert(end, ...)` and, for Windows, add
`#undef FAR`, `#undef near`, `#undef far`, `#undef small` above `#include <atomic>`.

    g++ -std=c++23 -O3 -march=haswell -Wno-changes-meaning -DEGDB_VARIANT=frisian -DEGDB_WIDTH=10 -DEGDB_HEIGHT=10 ...

Windows: built on Linux with conda-forge `gxx_impl_win-64=14`, linked with `-static -Wl,--stack,67108864 -pthread`.
