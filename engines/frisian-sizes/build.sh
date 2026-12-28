#!/bin/sh
# Builds the programs into bin/.
set -e
cd "$(dirname "$0")"; mkdir -p bin
for n in 8 12 14; do cargo build --release -q --features b$n --target-dir target/$n && cp target/$n/release/frisian-sizes bin/frisian$n; done
# Frisian against International, one program for both colours
cargo build --release -q --features mixed --target-dir target/versus && cp target/versus/release/frisian-sizes bin/versus
