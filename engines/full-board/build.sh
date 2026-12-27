#!/bin/sh
# Builds the programs into bin/.
set -e
cd "$(dirname "$0")"; mkdir -p bin
cargo build --release -q --target-dir target/dameo && cp target/dameo/release/fullboard bin/dameo
cargo build --release -q --features altai --target-dir target/altai && cp target/altai/release/fullboard bin/altai
for g in turkish artamonov; do cargo build --release -q --features $g --target-dir target/$g && cp target/$g/release/fullboard bin/$g; done
