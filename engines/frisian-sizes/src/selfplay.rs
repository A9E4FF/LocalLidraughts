//! `selfplay OUT`: training positions from games of the engine against itself.
//!
//! As in shashki the network learns from the result of the game and the score of
//! the search. Some positions are not from games but a random move away from
//! them, with a search of their own and no result: a network is mostly asked
//! about what follows bad moves.

use crate::board::{Board, LONGEST, SPAN};
use crate::nnue::Network;
use crate::random::Random;
use crate::search::{Engine, Limits, Options, Params, is_decisive};
use std::collections::HashMap;
use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::Instant;

/// White is to move: white, black, kings, score, result (0 to 2 for White, 3 unknown).
pub const SETS: usize = 3 * SPAN / 8;
pub const SAMPLE: usize = SETS + 4;
const CAP: i32 = 3000;

fn sample(b: &Board, score: i32, result: u8) -> [u8; SAMPLE] {
    let b = if b.stm == 0 { *b } else { b.flipped() };
    let mut s = [0; SAMPLE];
    for (at, set) in [b.side[0], b.side[1], b.kings].iter().enumerate() {
        s[at * SPAN / 8..(at + 1) * SPAN / 8].copy_from_slice(&set.to_le_bytes());
    }
    s[SETS..SETS + 2].copy_from_slice(&(score.clamp(-CAP, CAP) as i16).to_le_bytes());
    s[SETS + 2] = result;
    s[SETS + 3] = b.frisian;
    s
}

fn quiet(b: &Board) -> bool {
    !b.can_capture(b.stm as usize) && b.has_quiet()
}

fn play(e: &mut Engine, judge: &mut Engine, nodes: u64, r: &mut Random, out: &mut Vec<u8>) {
    let limits = Limits { nodes: Some(nodes), ..Limits::default() };
    let half = Limits { nodes: Some(nodes / 2), ..Limits::default() };
    // An opening that is not decided yet.
    // The same number of games with either side as the Frisian one.
    let side = r.below(2) as u8;
    let start = loop {
        let mut b = Board::start_for(side);
        for _ in 0..6 + r.below(12) {
            let list = b.moves();
            b = b.make(list[r.below(list.len())]);
            if b.moves().is_empty() {
                break;
            }
        }
        if b.moves().is_empty() {
            continue;
        }
        e.set(b);
        if e.go(&half, |_| {}).is_some_and(|i| i.score.abs() < if crate::board::MIXED { 600 } else { 300 }) {
            break b;
        }
    };
    e.new_game();
    e.set(start);
    let mut line: Vec<(Board, i32)> = vec![];
    let mut sure = 0i32;
    let result = loop {
        let b = e.board();
        let list = b.moves();
        if list.is_empty() {
            break if b.stm == 0 { 0 } else { 2 };
        }
        if e.is_drawn(3) || e.game.len() > LONGEST {
            break 1;
        }
        if list.len() == 1 {
            e.play(list[0]);
            continue;
        }
        let info = e.go(&limits, |_| {}).expect("there are moves");
        let white = if b.stm == 0 { info.score } else { -info.score };
        if quiet(&b) {
            line.push((b, info.score));
            if r.below(4) == 0 {
                let mut c = b;
                for _ in 0..1 + r.below(3) {
                    let list = c.moves();
                    if list.is_empty() {
                        break;
                    }
                    c = c.make(list[r.below(list.len())]);
                }
                // Captures are played out first.
                while let list = c.moves() && !list.is_empty() && list[0].is_capture() {
                    c = c.make(list[r.below(list.len())]);
                }
                if quiet(&c) {
                    judge.set(c);
                    let score = judge.go(&half, |_| {}).expect("it has a move").score;
                    out.extend(sample(&c, score, 3));
                }
            }
        }
        // Both sides have seen for a while that it is over.
        sure = if white > 1500 { sure.max(0) + 1 } else if white < -1500 { sure.min(0) - 1 } else { 0 };
        if is_decisive(white) || sure.abs() >= 8 {
            break if white > 0 { 2 } else { 0 };
        }
        e.play(info.pv[0]);
    };
    for (b, score) in line {
        out.extend(sample(&b, score, if b.stm == 0 { result } else { 2 - result }));
    }
}

pub fn run(out: &str, net: Option<&String>, options: &HashMap<String, u64>, stop: &(dyn Fn() -> bool + Sync)) {
    let get = |name: &str, d: u64| options.get(name).copied().unwrap_or(d);
    let (positions, nodes, threads, seed) = (get("positions", 100_000), get("nodes", 3000), get("threads", 4), get("seed", 1));
    let network = net.map(|n| Arc::new(Network::load(n).unwrap()));
    let o = Options { threads: 1, hash_mb: 1, network, params: Params::default() };
    let file = Mutex::new(std::fs::File::create(out).unwrap());
    let (written, games, results) = (AtomicU64::new(0), AtomicU64::new(0), [const { AtomicU64::new(0) }; 3]);
    let start = Instant::now();
    std::thread::scope(|scope| {
        for t in 0..threads {
            let (o, file, written, games, results) = (&o, &file, &written, &games, &results);
            scope.spawn(move || {
                let mut r = Random(Random(seed << 8 | t).next());
                let (mut e, mut judge) = (Engine::new(o), Engine::new(o));
                while written.load(Relaxed) < positions && !stop() {
                    let mut bytes = vec![];
                    play(&mut e, &mut judge, nodes, &mut r, &mut bytes);
                    if let Some(last) = bytes.chunks(SAMPLE).last().filter(|s| s[SETS + 2] < 3) {
                        results[last[SETS + 2] as usize].fetch_add(1, Relaxed);
                    }
                    file.lock().unwrap().write_all(&bytes).unwrap();
                    written.fetch_add((bytes.len() / SAMPLE) as u64, Relaxed);
                    games.fetch_add(1, Relaxed);
                }
            });
        }
    });
    let n = written.into_inner();
    println!("{} games, {n} positions, {:.0} a second, draws {}", games.into_inner(), n as f64 / start.elapsed().as_secs_f64(), results[1].load(Relaxed));
}

/// A start position as a line of a file; in the mixed game the Frisian side comes first.
fn line_of(b: &Board) -> String {
    if crate::board::MIXED { format!("{}{}", ["w:", "b:"][b.frisian as usize], b.to_hub()) } else { b.to_hub() }
}

/// `starts OUT pairs=N`: positions a few random moves from the start that a short search calls even.
pub fn starts(out: &str, net: Option<&str>, options: &HashMap<String, u64>) {
    let get = |name: &str, d: u64| options.get(name).copied().unwrap_or(d);
    let network = net.map(|n| Arc::new(Network::load(n).unwrap()));
    let mut e = Engine::new(&Options { threads: 1, hash_mb: 16, network, params: Params::default() });
    let limits = Limits { nodes: Some(get("nodes", 50_000)), ..Limits::default() };
    let mut r = Random(get("seed", 7));
    let mut list: Vec<String> = vec![];
    while list.len() < get("count", 1000) as usize {
        let mut b = Board::start_for((list.len() % 2) as u8);
        for _ in 0..4 + r.below(7) {
            let moves = b.moves();
            if moves.is_empty() {
                break;
            }
            b = b.make(moves[r.below(moves.len())]);
        }
        e.new_game();
        e.set(b);
        if e.go(&limits, |_| {}).is_some_and(|i| i.score.abs() < get("even", 40) as i32) && !list.contains(&line_of(&b)) {
            list.push(line_of(&b));
        }
    }
    std::fs::write(out, list.join("\n") + "\n").unwrap();
}
