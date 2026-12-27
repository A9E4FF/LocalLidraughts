//! Principal variation search, after shashki's.
//!
//! A position in which a capture is compulsory is never evaluated. At the end of
//! the depth a position in which the *opponent* could capture is not evaluated
//! either, but searched a ply further, once in each line (`threats`: good in Frisian, bad here, so off). In Altai a
//! biy that can be taken always asks for an answer, up to `checks` more times.

use crate::board::{Board, Captures, Move, Moves};
use crate::eval::{EVAL_LIMIT, Eval};
use crate::nnue::{Network, SLOTS};
use crate::tt::{EXACT, Entry, LOWER, NO_MOVE, Table, UPPER};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::time::{Duration, Instant};

pub const WIN: i32 = 30_000;
const INFINITE: i32 = 32_000;
const MAX_PLY: usize = SLOTS - 10;

/// A repetition in which one side has taken more (Artamonov's checkers): good, but the
/// other side may still leave the circle, so it is not a proven win.
const STOPPED: i32 = 600;

/// The score of a position without a move.
#[inline(always)]
fn ended(b: &Board, ply: usize) -> i32 {
    match b.over() {
        0 => 0,
        // One less than the longest, which `search` allows at this ply.
        1 => WIN - ply as i32 - 1,
        _ => ply as i32 - WIN,
    }
}

pub fn is_decisive(score: i32) -> bool {
    score.abs() > EVAL_LIMIT
}

macro_rules! params {
    ($($name:ident: $default:literal;)*) => {
        #[derive(Clone, Debug)]
        pub struct Params { $(pub $name: i32,)* }
        impl Default for Params { fn default() -> Params { Params { $($name: $default,)* } } }
        impl Params {
            pub fn set(&mut self, name: &str, value: i32) -> bool {
                match name { $(stringify!($name) => self.$name = value,)* _ => return false }
                true
            }
        }
    };
}

// shashki's values, but for `threats`.
params! {
    aspiration: 10;
    iir_depth: 4;
    rfp_margin: 35;
    rfp_depth: 3;
    futility_base: 40;
    futility_slope: 60;
    probcut_depth: 8;
    probcut_base: 12;
    probcut_slope: 4;
    singular_depth: 6;
    singular_margin: 16;
    lmr_base: 614;
    lmr_slope: 465;
    lmr_pv: 1024;
    lmr_history: 256;
    threats: 0;
    checks: 2;
    check_extension: 1;
}

#[derive(Clone)]
pub struct Options {
    pub threads: usize,
    pub hash_mb: usize,
    pub network: Option<Arc<Network>>,
    pub params: Params,
}

#[derive(Clone, Default)]
pub struct Limits {
    pub depth: Option<u32>,
    pub nodes: Option<u64>,
    /// No new depth is begun after this.
    pub soft: Option<Duration>,
    pub hard: Option<Duration>,
    pub stop: Option<Arc<AtomicBool>>,
    /// How many best moves to report.
    pub lines: usize,
}

#[derive(Clone, Debug, Default)]
pub struct Info {
    pub depth: u32,
    /// 1 for the best move.
    pub rank: usize,
    pub score: i32,
    pub nodes: u64,
    pub time: Duration,
    pub pv: Vec<Move>,
}

struct Shared<'a> {
    table: &'a Table,
    stop: AtomicBool,
    nodes: AtomicU64,
    limits: &'a Limits,
    start: Instant,
}

/// What one thread keeps from move to move.
struct Memory {
    eval: Eval,
    history: Box<[[i16; 4096]; 2]>,
    killers: [[Move; 2]; SLOTS],
    lists: Vec<Moves>,
    pv: Vec<Vec<Move>>,
    reductions: Box<[[i16; 64]; 64]>,
    /// The boards of the game and of the line being searched.
    path: Vec<Board>,
    params: Params,
}

impl Memory {
    fn new(o: &Options) -> Memory {
        let mut reductions = Box::new([[0; 64]; 64]);
        for d in 1..64 {
            for i in 1..64 {
                let growth = (d as f64).ln() * (i as f64).ln();
                reductions[d][i] = (o.params.lmr_base as f64 + o.params.lmr_slope as f64 * growth) as i16;
            }
        }
        Memory {
            eval: Eval::new(&o.network),
            history: Box::new([[0; 4096]; 2]),
            killers: [[Move::NONE; 2]; SLOTS],
            lists: vec![Vec::with_capacity(64); 2 * SLOTS],
            pv: vec![Vec::new(); SLOTS + 1],
            reductions,
            path: Vec::with_capacity(1024),
            params: o.params.clone(),
        }
    }
}

struct Searcher<'a> {
    /// The depth being searched.
    depth: usize,
    shared: &'a Shared<'a>,
    m: &'a mut Memory,
    main: bool,
    nodes: u64,
    flushed: u64,
    next_check: u64,
    stopped: bool,
}

impl Searcher<'_> {
    #[inline(always)]
    fn count_node(&mut self) -> bool {
        self.nodes += 1;
        self.nodes >= self.next_check && self.check()
    }

    #[cold]
    fn check(&mut self) -> bool {
        if self.stopped {
            return true;
        }
        let total = self.shared.nodes.fetch_add(self.nodes - self.flushed, Relaxed) + self.nodes - self.flushed;
        self.flushed = self.nodes;
        let l = self.shared.limits;
        let mut next = 1024;
        if self.main {
            let nodes = l.nodes.unwrap_or(u64::MAX);
            if total >= nodes
                || l.stop.as_ref().is_some_and(|s| s.load(Relaxed))
                || l.hard.is_some_and(|t| self.shared.start.elapsed() >= t)
            {
                self.shared.stop.store(true, Relaxed);
            }
            next = nodes.saturating_sub(total).clamp(1, 1024);
        }
        self.stopped = self.shared.stop.load(Relaxed);
        self.next_check = if self.stopped { 0 } else { self.nodes + next };
        self.stopped
    }

    /// Drawn by the rules, or a repetition. `path` ends with `b`, and `clock`
    /// is the number of plies since a capture or a move by a man.
    #[inline(always)]
    fn is_draw(&self, b: &Board, clock: u32) -> bool {
        let limit = b.limit();
        if clock < 4 {
            return limit == 0;
        }
        let end = self.m.path.len() - 1;
        clock >= limit || (4..=clock.min(end as u32) as usize).step_by(2).any(|i| self.m.path[end - i] == *b)
    }

    fn key(b: &Board, clock: u32) -> u64 {
        // Close to the limit the same board is worth less.
        if clock + 14 < b.limit() { b.hash() } else { b.hash() ^ (clock as u64 + 1).wrapping_mul(0x9E6C_63D0_876A_3F6B) }
    }

    fn child(&mut self, b: &Board, m: Move, clock: u32, depth: i32, ply: usize, alpha: i32, beta: i32, pv: bool) -> i32 {
        let c = b.make(m);
        let clock = Board::clock_after(m, clock);
        self.m.path.push(c);
        let score = -self.search(&c, clock, depth, ply + 1, -beta, -alpha, pv, NO_MOVE);
        self.m.path.pop();
        score
    }

    fn search(&mut self, b: &Board, clock: u32, mut depth: i32, ply: usize, mut alpha: i32, mut beta: i32, pv: bool, excluded: usize) -> i32 {
        if pv {
            self.m.pv[ply].clear();
        }
        if depth <= 0 {
            return self.quiesce(b, clock, ply, alpha, beta, self.m.params.threats);
        }
        if self.count_node() {
            return 0;
        }
        if self.is_draw(b, clock) {
            return b.stopped() * STOPPED;
        }
        alpha = alpha.max(ply as i32 - WIN);
        beta = beta.min(WIN - ply as i32 - 1);
        if alpha >= beta {
            return alpha;
        }
        if ply >= MAX_PLY {
            return self.m.eval.evaluate(b, ply);
        }
        let key = Self::key(b, clock);
        let found = self.shared.table.probe(key).map(|mut e| {
            if is_decisive(e.score) {
                e.score -= e.score.signum() * ply as i32;
            }
            e
        });
        if let Some(e) = found
            && !pv
            && excluded == NO_MOVE
            && e.depth >= depth
            && (e.bound == EXACT || e.bound == LOWER && e.score >= beta || e.bound == UPPER && e.score <= alpha)
        {
            return e.score;
        }
        // Two searches can be at one ply: this one and the one without a move.
        let slot = 2 * ply + (excluded != NO_MOVE) as usize;
        let mut list = std::mem::take(&mut self.m.lists[slot]);
        let score = self.node(b, clock, &mut list, key, found, &mut depth, ply, alpha, beta, pv, excluded);
        self.m.lists[slot] = list;
        score
    }

    #[allow(clippy::too_many_arguments)]
    fn node(&mut self, b: &Board, clock: u32, list: &mut Moves, key: u64, found: Option<Entry>, depth: &mut i32, ply: usize, mut alpha: i32, beta: i32, pv: bool, excluded: usize) -> i32 {
        let mut depth = *depth;
        let stm = b.stm as usize;
        let kind = b.captures(list);
        // Nothing but captures is legal.
        let capturing = kind == Captures::Forced;
        if kind == Captures::None && !b.has_quiet() {
            return ended(b, ply);
        }
        let check = b.in_check();
        // Two biys side by side are both in check for ever, so not without an end.
        if check && ply < 2 * self.depth && ply < MAX_PLY / 2 {
            depth += self.m.params.check_extension;
        }
        let table_move = found.map_or(NO_MOVE, |e| e.best);
        if table_move == NO_MOVE && depth >= self.m.params.iir_depth && !(capturing && list.len() == 1) {
            depth -= 1;
        }
        let shallow = depth <= 3;
        let mut estimate = 0;
        if !capturing && !pv && (depth <= self.m.params.rfp_depth || shallow || depth >= self.m.params.probcut_depth) {
            estimate = self.m.eval.evaluate(b, ply);
            if let Some(e) = found
                && !is_decisive(e.score)
                && (e.bound == EXACT || e.bound == LOWER && e.score > estimate || e.bound == UPPER && e.score < estimate)
            {
                estimate = e.score;
            }
            let prune = excluded == NO_MOVE && !is_decisive(beta);
            let p = &self.m.params;
            if depth <= p.rfp_depth {
                if prune && estimate - p.rfp_margin * depth >= beta && !b.can_capture(stm ^ 1) {
                    return estimate;
                }
            } else if prune && depth >= p.probcut_depth && estimate >= beta {
                let raised = beta + p.probcut_base + p.probcut_slope * depth;
                // Its own list, as this one holds nothing yet.
                let score = self.search(b, clock, depth / 2 - 1, ply, raised - 1, raised, false, NO_MOVE);
                if self.stopped {
                    return 0;
                }
                if score >= raised {
                    return if is_decisive(score) { beta } else { score };
                }
            }
        }
        if !capturing {
            b.quiets(list);
            // The table has room for 255 moves.
            list.truncate(NO_MOVE);
        }
        let new_depth = if list.len() == 1 { depth } else { depth - 1 };
        let mut extension = 0;
        if let Some(e) = found
            && depth >= self.m.params.singular_depth
            && excluded == NO_MOVE
            && list.len() > 1
            && table_move < list.len()
            && e.depth >= depth - 3
            && e.bound != UPPER
            && !is_decisive(e.score)
            && ply < MAX_PLY / 2
        {
            let target = e.score - self.m.params.singular_margin * depth / 16;
            let score = self.search(b, clock, (depth - 1) / 2, ply, target - 1, target, false, table_move);
            if self.stopped {
                return 0;
            }
            if score < target {
                extension = 1;
            } else if target >= beta && !pv {
                return target;
            }
        }

        let killers = self.m.killers[ply];
        // Filled only as far as there are moves: clearing them took a tenth of the time.
        let mut keys = [std::mem::MaybeUninit::<i32>::uninit(); 256];
        let n = list.len().min(256);
        for (i, m) in list[..n].iter().enumerate() {
            keys[i].write(if i == table_move {
                1 << 28
            } else if m.is_capture() {
                1 << 22 | b.capture_order(*m)
            } else if *m == killers[0] {
                1 << 20
            } else if *m == killers[1] {
                1 << 19
            } else {
                self.m.history[stm][m.from_to()] as i32
            });
        }
        // SAFETY: the loop above wrote the first `n`.
        let keys = unsafe { keys[..n].assume_init_mut() };
        const DONE: i32 = i32::MIN;
        if excluded < n {
            keys[excluded] = DONE;
        }
        let old_alpha = alpha;
        let (mut best, mut best_index) = (-INFINITE, NO_MOVE);
        let mut tried = [std::mem::MaybeUninit::<u8>::uninit(); 256];
        let mut searched = 0;
        loop {
            let (mut index, mut order) = (0, keys[0]);
            for (i, &k) in keys.iter().enumerate().skip(1) {
                if k > order {
                    (index, order) = (i, k);
                }
            }
            if order == DONE {
                break;
            }
            keys[index] = DONE;
            let m = list[index];
            let mut reduction = 0;
            if searched > 0 && !capturing && best > -EVAL_LIMIT {
                let p = &self.m.params;
                if !pv && shallow && !m.is_capture() && !check && estimate + p.futility_base + p.futility_slope * depth <= alpha && !b.can_capture(stm ^ 1) {
                    break;
                }
                if depth >= 2 && !m.is_capture() {
                    reduction = self.m.reductions[depth.min(63) as usize][searched.min(63)] as i32;
                    if pv {
                        reduction -= p.lmr_pv;
                    }
                    reduction -= (self.m.history[stm][m.from_to()] as i32 * p.lmr_history) >> 10;
                    reduction = (reduction >> 10).clamp(0, (new_depth - 1).max(0));
                }
            }
            tried[searched].write(index as u8);
            let mut score;
            if searched == 0 {
                score = self.child(b, m, clock, new_depth + extension, ply, alpha, beta, pv);
            } else {
                score = self.child(b, m, clock, new_depth - reduction, ply, alpha, alpha + 1, false);
                if score > alpha && reduction > 0 {
                    score = self.child(b, m, clock, new_depth, ply, alpha, alpha + 1, false);
                }
                if pv && score > alpha && score < beta {
                    score = self.child(b, m, clock, new_depth, ply, alpha, beta, true);
                }
            }
            if self.stopped {
                return 0;
            }
            searched += 1;
            best = best.max(score);
            if score > alpha {
                (alpha, best_index) = (score, index);
                if pv {
                    let [line, next] = &mut self.m.pv[ply..ply + 2] else { unreachable!() };
                    line.clear();
                    line.push(m);
                    line.extend_from_slice(next);
                }
                if score >= beta {
                    if !m.is_capture() {
                        // SAFETY: each of the `searched` rounds wrote one.
                        let tried = unsafe { tried[..searched].assume_init_ref() };
                        self.reward(list, tried, depth, ply, stm);
                    }
                    break;
                }
            }
        }
        if excluded != NO_MOVE {
            return best;
        }
        let bound = if best >= beta { LOWER } else if best > old_alpha { EXACT } else { UPPER };
        let score = if is_decisive(best) { best + best.signum() * ply as i32 } else { best };
        self.shared.table.store(key, Entry { score, depth, bound, best: best_index });
        best
    }

    fn reward(&mut self, list: &Moves, tried: &[u8], depth: i32, ply: usize, stm: usize) {
        let (&good, failed) = tried.split_last().expect("a move made the cut-off");
        let m = list[good as usize];
        let k = &mut self.m.killers[ply];
        if k[0] != m {
            *k = [m, k[0]];
        }
        let bonus = (depth * depth * 8).min(1200);
        let mut update = |m: Move, bonus: i32| {
            let h = &mut self.m.history[stm][m.from_to()];
            *h += (bonus - *h as i32 * bonus.abs() / 8192) as i16;
        };
        update(m, bonus);
        failed.iter().map(|&i| list[i as usize]).filter(|m| !m.is_capture()).for_each(|m| update(m, -bonus));
    }

    /// Resolves captures, and with `threats` those the opponent threatens.
    fn quiesce(&mut self, b: &Board, clock: u32, ply: usize, mut alpha: i32, beta: i32, threats: i32) -> i32 {
        if self.count_node() {
            return 0;
        }
        if self.is_draw(b, clock) {
            return b.stopped() * STOPPED;
        }
        let slot = 2 * ply.min(SLOTS - 1);
        let mut list = std::mem::take(&mut self.m.lists[slot]);
        let kind = b.captures(&mut list);
        let capturing = kind == Captures::Forced;
        let mut best;
        // Whether all moves are looked at, or none but captures.
        let all = capturing || threats > 0 && b.can_capture(b.stm as usize ^ 1) || threats > -self.m.params.checks && b.in_check();
        if kind == Captures::None && !b.has_quiet() {
            best = ended(b, ply);
        } else if ply >= MAX_PLY {
            best = self.m.eval.evaluate(b, ply);
        } else if kind == Captures::None && !all {
            best = self.m.eval.evaluate(b, ply);
        } else {
            best = -INFINITE;
            if !all {
                // A capture that may be declined.
                best = self.m.eval.evaluate(b, ply);
                alpha = alpha.max(best);
            } else if !capturing {
                b.quiets(&mut list);
            }
            if kind != Captures::None {
                list.sort_unstable_by_key(|m| if m.is_capture() { -1 - b.capture_order(*m) } else { 0 });
            }
            let left = if capturing || !all { threats } else { threats - 1 };
            for &m in &list {
                if alpha >= beta {
                    break;
                }
                let c = b.make(m);
                self.m.path.push(c);
                let score = -self.quiesce(&c, Board::clock_after(m, clock), ply + 1, -beta, -alpha, left);
                self.m.path.pop();
                if self.stopped {
                    break;
                }
                best = best.max(score);
                alpha = alpha.max(score);
            }
        }
        self.m.lists[slot] = list;
        best
    }

    /// Searches the root moves `from..`, those before it being better already.
    fn root(&mut self, b: &Board, clock: u32, list: &mut [(Move, i32, Vec<Move>)], from: usize, depth: i32, mut alpha: i32, beta: i32) -> i32 {
        let mut best = -INFINITE;
        let new_depth = if list.len() == 1 { depth } else { depth - 1 };
        for i in from..list.len() {
            let m = list[i].0;
            let mut score = -INFINITE;
            if i > from {
                score = self.child(b, m, clock, new_depth, 0, alpha, alpha + 1, false);
            }
            if i == from || score > alpha && !self.stopped {
                score = self.child(b, m, clock, new_depth, 0, alpha, beta, true);
            }
            if self.stopped {
                return best;
            }
            if score > best {
                best = score;
                if i == from || score > alpha {
                    list[i].1 = score;
                    list[i].2 = std::iter::once(m).chain(self.m.pv[1].iter().copied()).collect();
                    list[from..=i].rotate_right(1);
                }
                alpha = alpha.max(score);
                if alpha >= beta {
                    break;
                }
            }
        }
        best
    }

    fn run(&mut self, b: &Board, clock: u32, first_depth: u32, mut report: impl FnMut(Info)) -> Option<Info> {
        let mut list: Vec<(Move, i32, Vec<Move>)> = b.moves().into_iter().map(|m| (m, 0, vec![m])).collect();
        let limits = self.shared.limits;
        let mut result: Option<Info> = None;
        if list.is_empty() {
            return None;
        }
        let lines = if self.main { limits.lines.clamp(1, list.len()) } else { 1 };
        let last = if self.main { limits.depth.unwrap_or(u32::MAX) } else { u32::MAX }.clamp(1, 100);
        for depth in first_depth..=last {
            self.depth = depth as usize;
            for rank in 0..lines {
                let previous = list[rank].1;
                let mut width = if depth >= 5 && !is_decisive(previous) { self.m.params.aspiration } else { INFINITE };
                let (mut alpha, mut beta) = ((previous - width).max(-INFINITE), (previous + width).min(INFINITE));
                loop {
                    let score = self.root(b, clock, &mut list, rank, depth as i32, alpha, beta);
                    if self.stopped || alpha < score && score < beta || width >= INFINITE {
                        break;
                    }
                    width *= 4;
                    if width > 400 {
                        width = INFINITE;
                    }
                    if score <= alpha { alpha = (score - width).max(-INFINITE) } else { beta = (score + width).min(INFINITE) }
                }
                if self.stopped {
                    break;
                }
                let info = Info {
                    depth,
                    rank: rank + 1,
                    score: list[rank].1,
                    nodes: self.shared.nodes.load(Relaxed) + self.nodes - self.flushed,
                    time: self.shared.start.elapsed(),
                    pv: list[rank].2.clone(),
                };
                if rank == 0 {
                    result = Some(info.clone());
                }
                report(info);
            }
            let soft = limits.soft.is_some_and(|t| list.len() == 1 || self.shared.start.elapsed() >= t);
            if self.stopped || self.main && soft {
                break;
            }
        }
        let mut info = result.unwrap_or_default();
        // An unfinished depth may have found something better.
        if info.pv.first() != Some(&list[0].0) {
            (info.pv, info.score) = (list[0].2.clone(), list[0].1);
        }
        info.nodes = self.shared.nodes.load(Relaxed) + self.nodes - self.flushed;
        info.time = self.shared.start.elapsed();
        Some(info)
    }
}

pub struct Engine {
    table: Table,
    threads: Vec<Memory>,
    /// The game so far; the last board is the one to search.
    pub game: Vec<Board>,
    pub clock: u32,
}

impl Engine {
    pub fn new(o: &Options) -> Engine {
        let threads = (0..o.threads.max(1)).map(|_| Memory::new(o)).collect();
        Engine { table: Table::new(o.hash_mb), threads, game: vec![Board::start()], clock: 0 }
    }

    pub fn new_game(&mut self) {
        self.table.clear();
        for t in &mut self.threads {
            t.history.iter_mut().for_each(|h| h.fill(0));
        }
    }

    pub fn set(&mut self, start: Board) {
        self.game = vec![start];
        self.clock = 0;
    }
    pub fn play(&mut self, m: Move) {
        self.clock = Board::clock_after(m, self.clock);
        self.game.push(self.board().make(m));
    }
    pub fn board(&self) -> Board {
        *self.game.last().expect("there is always a board")
    }
    /// Drawn by the rules, or the same board for the `times`th time.
    pub fn is_drawn(&self, times: usize) -> bool {
        let b = self.board();
        self.clock >= b.limit() || self.game.iter().rev().take(self.clock as usize + 1).filter(|p| **p == b).count() >= times
    }

    /// `None` without a legal move.
    pub fn go(&mut self, limits: &Limits, report: impl FnMut(Info)) -> Option<Info> {
        self.table.next_age();
        let shared = Shared { table: &self.table, stop: AtomicBool::new(false), nodes: AtomicU64::new(0), limits, start: Instant::now() };
        let (b, clock) = (*self.game.last().unwrap(), self.clock);
        for t in &mut self.threads {
            t.path.clear();
            t.path.extend_from_slice(&self.game);
            t.killers = [[Move::NONE; 2]; SLOTS];
        }
        let searcher = |m, main| Searcher { depth: 0, shared: &shared, m, main, nodes: 0, flushed: 0, next_check: 1, stopped: false };
        let (first, helpers) = self.threads.split_first_mut().unwrap();
        std::thread::scope(|scope| {
            for (i, m) in helpers.iter_mut().enumerate() {
                let mut s = searcher(m, false);
                scope.spawn(move || s.run(&b, clock, 1 + (i as u32 + 1) % 2, |_| {}));
            }
            let info = searcher(first, true).run(&b, clock, 1, report);
            shared.stop.store(true, Relaxed);
            info
        })
    }
}
