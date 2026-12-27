#!/bin/sh
# Builds the programs into bin/.
set -e
cd "$(dirname "$0")"; mkdir -p bin
for n in 8 12 14; do cargo build --release -q --features b$n --target-dir target/$n && cp target/$n/release/frisian-sizes bin/frisian$n; done
