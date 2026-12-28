//! The Hub protocol (version 2), as Scan speaks it.
//!
//! The search runs on a thread of its own, so that `stop` and `quit` are heard
//! while it thinks. Scores are in men, wins near 100.

use crate::board::{Board, FRISIAN_SIDE, MAN, MIXED, NAME, VARIANT};
use crate::nnue::Network;
use crate::search::{Engine, Info, Limits, Options, Params, WIN, is_decisive};
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Splits `command name=value name="a b" word`.
fn parse(line: &str) -> (String, Vec<(String, String)>) {
    let (mut words, mut word, mut quoted) = (vec![], String::new(), false);
    for c in line.trim().chars() {
        match c {
            '"' => quoted = !quoted,
            c if c.is_whitespace() && !quoted => {
                if !word.is_empty() {
                    words.push(std::mem::take(&mut word));
                }
            }
            c => word.push(c),
        }
    }
    if !word.is_empty() {
        words.push(word);
    }
    let mut words = words.into_iter();
    let command = words.next().unwrap_or_default();
    let pair = |w: String| w.split_once('=').map(|(a, b)| (a.to_string(), b.to_string())).unwrap_or((w, String::new()));
    (command, words.map(pair).collect())
}

fn say(line: &str) {
    let mut out = std::io::stdout().lock();
    // A program that has gone away needs no answer.
    let _ = writeln!(out, "{line}").and_then(|_| out.flush());
}

fn score(points: i32) -> f64 {
    if is_decisive(points) {
        points.signum() as f64 * (10_000 - (WIN - points.abs())) as f64 / 100.0
    } else {
        (points as f64 / MAN).clamp(-75.0, 75.0)
    }
}

fn info_line(i: &Info, ranks: bool) -> String {
    let seconds = i.time.as_secs_f64();
    let mut line = format!("info depth={} score={:.2} nodes={} time={seconds:.3}", i.depth, score(i.score), i.nodes);
    if seconds > 0.001 {
        line += &format!(" nps={:.1}", i.nodes as f64 / seconds / 1e6);
    }
    let pv: Vec<String> = i.pv.iter().map(|m| m.to_string()).collect();
    line += &format!(" pv=\"{}\"", pv.join(" "));
    if ranks {
        line += &format!(" multi-pv={}", i.rank);
    }
    line
}

struct Settings {
    threads: usize,
    hash: usize,
    lines: usize,
    network: Option<Arc<Network>>,
}

fn engine(s: &Settings) -> Engine {
    Engine::new(&Options { threads: s.threads, hash_mb: s.hash, network: s.network.clone(), params: Params::default() })
}

pub fn run(network: Option<Arc<Network>>) {
    let mut s = Settings { threads: 1, hash: 128, lines: 1, network };
    let shared: Arc<Mutex<Option<Engine>>> = Arc::new(Mutex::new(None));
    let mut thinking: Option<(std::thread::JoinHandle<()>, Arc<AtomicBool>)> = None;
    let mut limits = Limits::default();
    let mut infinite = false;
    // Several `level` lines before one `go` count together, as with Scan.
    let mut used = false;
    let halt = |thinking: &mut Option<(std::thread::JoinHandle<()>, Arc<AtomicBool>)>| {
        if let Some((job, stop)) = thinking.take() {
            stop.store(true, Relaxed);
            let _ = job.join();
        }
    };
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let (command, args) = parse(&line);
        let get = |name: &str| args.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str());
        match command.as_str() {
            "" => {}
            "hub" => {
                say(&format!("id name=\"{NAME} NN\" version=0.1 author=\"after shashki by grok-rs\""));
                let values = if MIXED { "versusw versusb" } else { VARIANT };
                say(&format!("param name=variant value={VARIANT} type=enum values=\"{values}\""));
                say(&format!("param name=threads value={} type=int min=1 max=64", s.threads));
                say(&format!("param name=hash value={} type=int min=1 max=16384", s.hash));
                say("param name=multi-pv value=1 type=int min=1 max=10");
                say("param name=net value=\"\" type=string");
                say("wait");
            }
            "set-param" => {
                halt(&mut thinking);
                let (name, value) = (get("name").unwrap_or(""), get("value").unwrap_or(""));
                let number = value.parse::<usize>();
                match (name, number) {
                    ("threads", Ok(n)) => s.threads = n.clamp(1, 64),
                    ("hash", Ok(n)) => s.hash = n.clamp(1, 16384),
                    ("multi-pv", Ok(n)) => s.lines = n.clamp(1, 10),
                    ("net", _) if value.is_empty() => {}
                    ("net", _) => match Network::load(value) {
                        Ok(n) => s.network = Some(Arc::new(n)),
                        Err(e) => say(&format!("error message=\"{e}\"")),
                    },
                    ("variant", _) if MIXED && (value == "versusw" || value == "versusb") => FRISIAN_SIDE.store((value == "versusb") as u8, Relaxed),
                    ("variant", _) if value != VARIANT => say(&format!("error message=\"only {NAME}\"")),
                    _ => {}
                }
                // The number of lines changes nothing in the engine, the rest does.
                if name != "multi-pv" && name != "variant" {
                    let mut e = shared.lock().unwrap();
                    if let Some(old) = e.take() {
                        let mut new = engine(&s);
                        (new.game, new.clock) = (old.game, old.clock);
                        *e = Some(new);
                    }
                }
            }
            "init" => {
                *shared.lock().unwrap() = Some(engine(&s));
                say("ready");
            }
            "ping" => say("pong"),
            "new-game" => {
                halt(&mut thinking);
                shared.lock().unwrap().get_or_insert_with(|| engine(&s)).new_game();
            }
            "pos" => {
                halt(&mut thinking);
                let start = match get("pos") {
                    Some(p) => Board::from_hub(p, get("wolf").unwrap_or("")),
                    None => Some(Board::start()),
                };
                let Some(start) = start else {
                    say("error message=\"bad position\"");
                    continue;
                };
                let mut e = shared.lock().unwrap();
                let e = e.get_or_insert_with(|| engine(&s));
                e.set(start);
                for word in get("moves").unwrap_or("").split_whitespace() {
                    let Some(m) = e.board().find(word) else {
                        say(&format!("error message=\"illegal move {word}\""));
                        break;
                    };
                    e.play(m);
                }
            }
            "level" => {
                let number = |name: &str| get(name).and_then(|v| v.parse::<f64>().ok()).filter(|v| *v >= 0.0);
                let time = |t: f64| Duration::from_secs_f64(t.min(1e8));
                if std::mem::take(&mut used) {
                    (limits, infinite) = (Limits::default(), false);
                }
                infinite |= args.iter().any(|(n, _)| n == "infinite");
                limits.depth = number("depth").map(|d| d as u32).or(limits.depth);
                limits.nodes = number("nodes").map(|n| n as u64).or(limits.nodes);
                limits.hard = number("move-time").map(time).or(limits.hard);
                if let Some(left) = number("time") {
                    let share = left / number("moves").unwrap_or(30.0).clamp(1.0, 30.0) + number("inc").unwrap_or(0.0) * 0.75;
                    limits.soft = Some(time((share * 0.6).min(left * 0.5)));
                    limits.hard = Some(time((share * 3.0).min(left * 0.5)));
                }
            }
            "go" => {
                halt(&mut thinking);
                used = true;
                let stop = Arc::new(AtomicBool::new(false));
                let analyze = args.iter().any(|(n, _)| n == "analyze");
                let mut limits = Limits { stop: Some(stop.clone()), lines: s.lines, ..limits.clone() };
                if limits.depth.is_none() && limits.nodes.is_none() && limits.hard.is_none() && !infinite {
                    limits.hard = Some(Duration::from_secs(1));
                }
                let (shared, flag, ranks, wait) = (shared.clone(), stop.clone(), s.lines > 1, infinite && analyze);
                let job = std::thread::spawn(move || {
                    let mut e = shared.lock().unwrap();
                    let Some(e) = e.as_mut() else { return say("error message=\"init comes first\"") };
                    let best = e.go(&limits, |i| say(&info_line(&i, ranks)));
                    // Without a limit there is no answer before `stop`.
                    while wait && !flag.load(Relaxed) {
                        std::thread::sleep(Duration::from_millis(5));
                    }
                    let Some(best) = best else { return say("done") };
                    let mut line = format!("done move={}", best.pv[0]);
                    if let Some(answer) = best.pv.get(1) {
                        line += &format!(" ponder={answer}");
                    }
                    say(&line);
                });
                thinking = Some((job, stop));
            }
            "stop" => halt(&mut thinking),
            "quit" => break,
            "ponder-hit" => {}
            _ => say(&format!("error message=\"unknown command {command}\"")),
        }
    }
    halt(&mut thinking);
}
