//! Engines for Dameo, Altai and Turkish draughts and Artamonov's checkers, on the design of Fryske and shashki
//! (github.com/grok-rs/draughts, MIT). A feature (`altai`, `turkish`, `artamonov`) chooses the game.
//!
//! Without a word it speaks the Hub protocol. See README.md for the others.

#![allow(clippy::too_many_arguments)]

#[cfg(feature = "altai")]
mod altai;
mod arena;
mod board;
mod common;
#[cfg(feature = "artamonov")]
mod artamonov;
#[cfg(not(any(feature = "altai", feature = "turkish", feature = "artamonov")))]
mod dameo;
mod eval;
mod hub;
mod learn;
mod nnue;
mod random;
mod search;
mod selfplay;
mod train;
mod tt;
#[cfg(feature = "turkish")]
mod turkish;
use search::*;
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let n = |i: usize, d: u64| a.get(i).and_then(|s| s.parse().ok()).unwrap_or(d);
    // NAME=NUMBER words.
    let options: std::collections::HashMap<String, u64> =
        a.iter().filter_map(|w| w.split_once('=')).filter_map(|(k, v)| Some((k.to_string(), v.parse().ok()?))).collect();
    match a.first().map(String::as_str) {
        Some("positions") => board::positions(n(1, 1000) as usize, n(2, 1), n(3, 2) as u32),
        Some("match") => {
            arena::run(&a[1], &a[2], &a[3], &options);
        }
        Some("learn") => learn::run(&a[1], &a[2], &a[3], &options),
        Some("starts") => selfplay::starts(&a[1], a.iter().find_map(|w| w.strip_prefix("net=")), &options),
        Some("selfplay") => selfplay::run(&a[1], a.iter().find_map(|w| w.strip_prefix("net=")).map(String::from).as_ref(), &options, &|| false),
        Some("train") => {
            let files: Vec<String> = a[2..].iter().filter(|w| !w.contains('=')).cloned().collect();
            train::run(&a[1], &files, a.iter().find_map(|w| w.strip_prefix("from=")), &options)
        }
        // Nodes and speed over some positions: `bench DEPTH FILE [net=X]`.
        Some("bench") => {
            let net = a.iter().find_map(|w| w.strip_prefix("net=")).map(|n| std::sync::Arc::new(nnue::Network::load(n).unwrap()));
            let mut e = Engine::new(&Options { threads: 1, hash_mb: 16, network: net, params: Params::default() });
            let (mut nodes, mut time) = (0, 0.0);
            for start in arena::starts(&a[2]).iter().step_by(97).take(40) {
                e.new_game();
                e.set(*start);
                let mut depth = n(1, 12) as u32;
                for _ in 0..12 {
                    let Some(info) = e.go(&Limits { depth: Some(depth), ..Limits::default() }, |_| {}) else { break };
                    nodes += info.nodes;
                    time += info.time.as_secs_f64();
                    for m in info.pv.iter().take(5) {
                        e.play(*m);
                    }
                    depth += (e.board().pieces() < 16) as u32;
                }
            }
            println!("{nodes} nodes, {:.2} million a second", nodes as f64 / time / 1e6);
        }
        Some("perft") => for d in 1..=n(1, 5) as u32 { println!("{d} {}", board::Board::start().perft(d)); },
        // Engines are often started without a word or with "hub".
        _ => hub::run(nnue::Network::from_bytes(nnue::INSIDE).map(std::sync::Arc::new)),
    }
}
