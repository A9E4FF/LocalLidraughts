#!/bin/sh
# Builds the programs for Windows into windows/, from Linux with mingw-w64.
set -e
cd "$(dirname "$0")"
export RUSTFLAGS="-C target-cpu=x86-64-v3" CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc
one() {
    cargo build --release -q --target x86_64-pc-windows-gnu --target-dir target/$1 $2
    mkdir -p windows/$1; cp target/$1/x86_64-pc-windows-gnu/release/fullboard.exe windows/$1/$1.exe; cp LICENSE.txt windows/$1/
}
one dameo; one altai "--features altai"; one turkish "--features turkish"; one artamonov "--features artamonov"
