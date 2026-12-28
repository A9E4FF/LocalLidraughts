#!/bin/sh
# Builds the programs for Windows into windows/, from Linux with mingw-w64.
set -e
cd "$(dirname "$0")"
export RUSTFLAGS="-C target-cpu=x86-64-v3" CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc
for n in 8 12 14; do
    cargo build --release -q --features b$n --target x86_64-pc-windows-gnu --target-dir target/$n
    mkdir -p windows/frisian$n; cp target/$n/x86_64-pc-windows-gnu/release/frisian-sizes.exe windows/frisian$n/frisian$n.exe; cp LICENSE.txt windows/frisian$n/
done
cargo build --release -q --features mixed --target x86_64-pc-windows-gnu --target-dir target/versus
mkdir -p windows/versus; cp target/versus/x86_64-pc-windows-gnu/release/frisian-sizes.exe windows/versus/versus.exe; cp LICENSE.txt windows/versus/
