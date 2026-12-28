//! `match A B FILE`: games between two players, in pairs from the same start
//! with the colours swapped.
//!
//! A player is `ms=50,net=x.bin,threats=0` for this engine (also `nodes=`,
//! `depth=`, `threads=`, `hash=` and any number of the search), or
//! `hub=PROGRAM,ms=50` for another one that speaks the Hub protocol, started in
//! its own folder. `variant=` is what that program calls Frisian.

use crate::board::{Board, LONGEST, Move};
use crate::nnue::Network;
use crate::search::{Engine, Limits, Options, Params};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::Duration;

struct Hub {
    child: Child,
    to: ChildStdin,
    from: BufReader<ChildStdout>,
    level: String,
}

impl Hub {
    fn wait(&mut self, word: &str) -> String {
        loop {
            let mut line = String::new();
            assert!(self.from.read_line(&mut line).expect("the program can be read") > 0, "the program ended");
            if line.split_whitespace().next() == Some(word) {
                return line;
            }
            assert!(!line.starts_with("error"), "{line}");
        }
    }
    fn say(&mut self, line: &str) {
        writeln!(self.to, "{line}").and_then(|_| self.to.flush()).expect("the program listens");
    }
}

impl Drop for Hub {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

enum Player {
    Own(Box<Engine>, Limits),
    Other(Hub),
}

#[derive(Clone)]
struct Spec {
    options: Options,
    limits: Limits,
    hub: Option<(String, String, String)>,
}

impl Spec {
    fn new(text: &str) -> Spec {
        let mut o = Options { threads: 1, hash_mb: 16, network: None, params: Params::default() };
        let mut l = Limits::default();
        let (mut hub, mut level, mut variant) = (None, vec![], crate::board::VARIANT.to_string());
        for word in text.split(',') {
            let (name, value) = word.split_once('=').expect("NAME=VALUE");
            let n = || value.parse::<u64>().expect("a number");
            match name {
                "ms" => {
                    l.hard = Some(Duration::from_millis(n()));
                    level.push(format!("move-time={}", n() as f64 / 1000.0));
                }
                "nodes" => {
                    l.nodes = Some(n());
                    level.push(format!("nodes={}", n()));
                }
                "depth" => {
                    l.depth = Some(n() as u32);
                    level.push(format!("depth={}", n()));
                }
                "net" => o.network = Some(Arc::new(Network::load(value).unwrap())),
                "hash" => o.hash_mb = n() as usize,
                "threads" => o.threads = n() as usize,
                "hub" => hub = Some(value.to_string()),
                "variant" => variant = value.to_string(),
                _ => assert!(o.params.set(name, value.parse().unwrap()), "{name}"),
            }
        }
        Spec { options: o, limits: l, hub: hub.map(|h| (h, level.join(" "), variant)) }
    }

    fn player(&self) -> Player {
        let Some((program, level, variant)) = &self.hub else {
            return Player::Own(Box::new(Engine::new(&self.options)), self.limits.clone());
        };
        let folder = std::path::Path::new(program).parent().unwrap();
        let mut child = Command::new(program)
            .arg("hub")
            .current_dir(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("the program starts");
        let (to, from) = (child.stdin.take().unwrap(), BufReader::new(child.stdout.take().unwrap()));
        let mut h = Hub { child, to, from, level: level.clone() };
        h.say("hub");
        h.wait("wait");
        for p in [&format!("variant value={variant}"), "book value=false", "threads value=1", "tt-size value=20", "bb-size value=0"] {
            h.say(&format!("set-param name={p}"));
        }
        h.say("init");
        h.wait("ready");
        Player::Other(h)
    }
}

impl Player {
    fn choose(&mut self, start: &Board, moves: &[Move], b: &Board, stats: &mut Stats) -> Move {
        match self {
            Player::Own(e, limits) => {
                if moves.len() < 2 {
                    e.new_game();
                }
                e.set(*start);
                moves.iter().for_each(|&m| e.play(m));
                let clock = std::time::Instant::now();
                let info = e.go(limits, |_| {}).expect("there is a move");
                stats.0 += info.depth as u64;
                stats.1 += info.nodes;
                stats.2 += 1;
                stats.3 += clock.elapsed().as_micros() as u64;
                info.pv[0]
            }
            Player::Other(h) => {
                if moves.len() < 2 {
                    h.say("new-game");
                }
                let moves: Vec<String> = moves.iter().map(|m| m.to_string()).collect();
                h.say(&format!("pos pos={} wolf=\"\" moves=\"{}\"", start.to_hub(), moves.join(" ")));
                h.say(&format!("level {}", h.level));
                h.say("go think");
                let clock = std::time::Instant::now();
                let (mut depth, mut nodes) = (0, 0);
                let done = loop {
                    let mut line = String::new();
                    assert!(h.from.read_line(&mut line).expect("the program can be read") > 0, "the program ended");
                    assert!(!line.starts_with("error"), "{line}");
                    if line.starts_with("done") {
                        break line;
                    }
                    for w in line.split_whitespace() {
                        if let Some(v) = w.strip_prefix("depth=") {
                            depth = v.parse().unwrap_or(depth);
                        }
                        if let Some(v) = w.strip_prefix("nodes=") {
                            nodes = v.parse().unwrap_or(nodes);
                        }
                    }
                };
                stats.0 += depth;
                stats.1 += nodes;
                stats.2 += 1;
                stats.3 += clock.elapsed().as_micros() as u64;
                let text = done.split_whitespace().find_map(|w| w.strip_prefix("move=")).expect("a move");
                b.find(text).unwrap_or_else(|| panic!("{text} in {}", b.to_hub()))
            }
        }
    }
}

/// Depths, nodes, moves and microseconds.
#[derive(Default)]
struct Stats(u64, u64, u64, u64);

/// The result for White: 2, 1 or 0.
fn game(start: &Board, players: [&mut Player; 2], stats: [&mut Stats; 2], names: [&str; 2]) -> usize {
    let mut moves = vec![];
    let result = play(start, players, stats, &mut moves);
    // With SAVE=FILE every game is a line: White, Black, White's result (2, 1, 0), start, moves.
    if let Ok(file) = std::env::var("SAVE") {
        let list: Vec<String> = moves.iter().map(Move::to_string).collect();
        let line = format!("{}|{}|{result}|{}|{}\n", names[0], names[1], start.to_hub(), list.join(" "));
        std::fs::OpenOptions::new().append(true).create(true).open(file).and_then(|mut f| f.write_all(line.as_bytes())).expect("the games can be saved");
    }
    result
}

fn play(start: &Board, players: [&mut Player; 2], stats: [&mut Stats; 2], moves: &mut Vec<Move>) -> usize {
    let mut referee = Engine::new(&Options { threads: 1, hash_mb: 1, network: None, params: Params::default() });
    referee.set(*start);
    let ([white, black], [ws, bs]) = (players, stats);
    for _ in 0..LONGEST {
        let b = referee.board();
        let list = b.moves();
        if list.is_empty() {
            return if b.stm == 0 { 0 } else { 2 };
        }
        if referee.is_drawn(3) {
            return 1;
        }
        let m = if list.len() == 1 {
            list[0]
        } else if b.stm == 0 {
            white.choose(start, moves, &b, ws)
        } else {
            black.choose(start, moves, &b, bs)
        };
        moves.push(m);
        referee.play(m);
    }
    1
}

/// The starts of a file made by `starts`, a position on each line.
pub fn starts(file: &str) -> Vec<Board> {
    let text = std::fs::read_to_string(file).expect("the file of starts");
    text.lines()
        .map(|l| {
            // In the mixed game the Frisian side comes first.
            let (side, l) = match l.split_once(':') {
                Some((s, rest)) => (Some((s == "b") as u8), rest),
                None => (None, l),
            };
            let mut b = Board::from_hub(l, "").expect("a position");
            b.frisian = side.unwrap_or(b.frisian);
            b
        })
        .collect()
}

/// Returns the share of points of the first player.
pub fn run(a: &str, b: &str, file: &str, options: &HashMap<String, u64>) -> f64 {
    let get = |name: &str, d: u64| options.get(name).copied().unwrap_or(d) as usize;
    let (pairs, threads) = (get("pairs", 200), get("threads", 4));
    let starts = starts(file);
    let specs = [Spec::new(a), Spec::new(b)];
    // With minutes=N no pair is begun after that time.
    let (begun, minutes) = (std::time::Instant::now(), get("minutes", 100_000) as u64);
    let next = AtomicUsize::new(get("skip", 0));
    let last = next.load(Relaxed) + pairs;
    // How many pairs gave the first player 0 to 4 half points, and its wins, draws and losses.
    let total = Mutex::new(([0usize; 5], [0usize; 3], [Stats::default(), Stats::default()]));
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| {
                let [mut one, mut two] = specs.each_ref().map(Spec::player);
                loop {
                    let i = next.fetch_add(1, Relaxed);
                    if i >= last || begun.elapsed().as_secs() >= 60 * minutes {
                        break;
                    }
                    let start = &starts[i % starts.len()];
                    let (mut s1, mut s2) = (Stats::default(), Stats::default());
                    let first = game(start, [&mut one, &mut two], [&mut s1, &mut s2], ["A", "B"]);
                    let second = 2 - game(start, [&mut two, &mut one], [&mut s2, &mut s1], ["B", "A"]);
                    let mut t = total.lock().unwrap();
                    t.0[first + second] += 1;
                    t.1[2 - first] += 1;
                    t.1[2 - second] += 1;
                    for (sum, s) in t.2.iter_mut().zip([s1, s2]) {
                        *sum = Stats(sum.0 + s.0, sum.1 + s.1, sum.2 + s.2, sum.3 + s.3);
                    }
                }
            });
        }
    });
    let (five, [w, d, l], stats) = total.into_inner().unwrap();
    let n = five.iter().sum::<usize>() as f64;
    let mean = five.iter().enumerate().map(|(i, &c)| i as f64 / 4.0 * c as f64).sum::<f64>() / n;
    let var = five.iter().enumerate().map(|(i, &c)| (i as f64 / 4.0 - mean).powi(2) * c as f64).sum::<f64>() / n;
    let elo = |p: f64| -400.0 * (1.0 / p.clamp(1e-4, 1.0 - 1e-4) - 1.0).log10();
    let margin = 1.96 * (var / n).sqrt();
    println!("{a}  against  {b}\n  +{w} ={d} -{l}  {:.1}%  Elo {:+.0} ({:+.0} to {:+.0})", 100.0 * mean, elo(mean), elo(mean - margin), elo(mean + margin));
    println!("  pairs with 0, 1/2, 1, 1 1/2 and 2 points: {five:?}");
    for (name, s) in ["first", "second"].iter().zip(stats) {
        if s.2 > 0 {
            println!("  {name}: depth {:.1}, {} nodes and {:.1} ms a move", s.0 as f64 / s.2 as f64, s.1 / s.2, s.3 as f64 / s.2 as f64 / 1000.0);
        }
    }
    mean
}
