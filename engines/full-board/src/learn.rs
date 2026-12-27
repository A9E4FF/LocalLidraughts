//! `learn FOLDER START FILE`: training in rounds for a given time.
//!
//! Every round plays games with the best network, trains a new one from the
//! last `window` rounds and lets the two play. The new one takes over if it
//! scores more than half. A folder can be used again after a stop: finished
//! files are kept, and `before*.dat` in it are used as if they were rounds before. A file called `stop` in the folder ends it.
//! With `continue=1` a round goes on from the best network instead of from zero.
//! `after` is how many minutes were used before a stop; they count.

use crate::{arena, selfplay, train};
use std::collections::HashMap;
use std::path::Path;
use std::time::Instant;

pub fn run(folder: &str, first: &str, starts: &str, given: &HashMap<String, u64>) {
    let get = |name: &str, d: u64| given.get(name).copied().unwrap_or(d);
    let (minutes, positions, nodes, threads) = (get("minutes", 220), get("positions", 8_000_000), get("nodes", 4000), get("threads", 10));
    let (window, millions, pairs) = (get("window", 6), get("millions", 400), get("pairs", 400));
    std::fs::create_dir_all(folder).unwrap();
    let file = |name: String| Path::new(folder).join(name).to_string_lossy().into_owned();
    let exists = |name: &str| Path::new(name).exists();
    let begun = Instant::now();
    let used = || 60 * get("after", 0) + begun.elapsed().as_secs();
    let stopped = || exists(&file("stop".into()));
    let best = file("best.bin".into());
    if !exists(&best) {
        std::fs::copy(first, &best).unwrap();
    }
    // Games from an earlier training, `before*.dat` by name, count as rounds before the first.
    let mut before: Vec<String> = std::fs::read_dir(folder).unwrap().filter_map(|e| e.ok()?.file_name().into_string().ok()).filter(|n| n.starts_with("before") && n.ends_with(".dat")).map(file).collect();
    before.sort();
    let options = |list: &[(&str, u64)]| list.iter().map(|(k, v)| (k.to_string(), *v)).collect::<HashMap<_, _>>();
    let mut longest = 0;
    for round in 1.. {
        let (data, net) = (file(format!("round{round}.dat")), file(format!("net{round}.bin")));
        if exists(&net) {
            continue;
        }
        let at = used();
        // No round that would not end in time.
        if stopped() || at + longest > 60 * minutes {
            break;
        }
        println!("== round {round}, after {} minutes", at / 60);
        if !exists(&data) {
            let part = file("part".into());
            selfplay::run(&part, Some(&best), &options(&[("positions", positions), ("nodes", nodes), ("threads", threads), ("seed", 1000 + round)]), &stopped);
            if stopped() {
                break;
            }
            std::fs::rename(&part, &data).unwrap();
        }
        let mut files = before.clone();
        files.extend((1..=round).map(|r| file(format!("round{r}.dat"))).filter(|f| exists(f)));
        files.drain(..files.len().saturating_sub(window as usize));
        // In the beginning there is less to learn from.
        let samples = millions.min(files.len() as u64 * positions * get("times", 14) / 1_000_000).max(1);
        let new = file("new.bin".into());
        let from = (get("continue", 0) > 0).then_some(best.as_str());
        train::run(&new, &files, from, &options(&[("millions", samples), ("threads", threads), ("seed", round), ("rate", get("rate", 1500))]));
        let play = |net: &str| format!("nodes=5000,net={net}");
        let score = arena::run(&play(&new), &play(&best), starts, &options(&[("pairs", pairs), ("threads", threads), ("skip", round * pairs)]));
        std::fs::rename(&new, &net).unwrap();
        if score > 0.5 {
            std::fs::copy(&net, &best).unwrap();
        }
        println!("== round {round}: {:.1}% against the best so far, {}", 100.0 * score, if score > 0.5 { "taken" } else { "not taken" });
        longest = longest.max(used() - at);
    }
    println!("== the end after {} minutes", used() / 60);
}
