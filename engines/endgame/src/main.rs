//! Makes the endgame databases of Frisian draughts: for every position with up to
//! `N` pieces the result and the number of half moves to the end of the game.
//!
//!     frisian-egdb <N> <folder>
//!
//! A position is kept from the view of the side to move, as White (a position with
//! Black to move is turned round). One byte each: 0 is a draw, `d + 1` means the
//! game ends in `d` half moves; an odd `d` is a win, an even one a loss. With only
//! two or three kings the draw rules count: then `d` counts to the next capture,
//! and a win that takes longer than the rule allows is a draw. Positions with a
//! capture are not kept (the reader plays the captures), so that the files are small.
//! core/egdb.ts reads the files and numbers the positions in the same way.

#[path = "../../frisian-sizes/src/board.rs"]
#[allow(dead_code)]
mod board;

use board::{Bits, Board, Moves, BIT, COUNT, DENSE, HALF};
use std::io::Write;
use std::sync::atomic::{AtomicU64, AtomicU8, AtomicUsize, Ordering::Relaxed};

/// White men, white kings, black men, black kings.
type Class = [usize; 4];

fn binomial() -> Vec<[u64; 8]> {
    let mut t = vec![[0u64; 8]; COUNT + 1];
    for n in 0..=COUNT {
        t[n][0] = 1;
        for k in 1..8 {
            t[n][k] = if n == 0 { 0 } else { t[n - 1][k] + t[n - 1][k - 1] };
        }
    }
    t
}

struct Index {
    class: Class,
    c: Vec<[u64; 8]>,
    /// Numbers of ways for: white men, black men, white kings, black kings, white wolf, black wolf.
    radix: [u64; 6],
}

impl Index {
    fn new(class: Class) -> Index {
        let c = binomial();
        let [wm, wk, bm, bk] = class;
        let free = COUNT - wm - bm;
        let wolf = |men: usize, kings: usize| if men > 0 { 1 + 3 * kings as u64 } else { 1 };
        let radix = [c[COUNT - HALF][wm], c[COUNT - HALF][bm], c[free][wk], c[free - wk][bk], wolf(wm, wk), wolf(bm, bk)];
        Index { class, c, radix }
    }
    fn size(&self) -> usize {
        self.radix.iter().product::<u64>() as usize
    }

    /// The number of a position with White to move; squares are counted from 0.
    fn of(&self, b: &Board) -> usize {
        let squares = |set| Bits(set).map(|bit| DENSE[bit] as usize).fold(0u64, |s, i| s | 1 << i);
        let (white, black, kings) = (squares(b.side[0]), squares(b.side[1]), squares(b.kings));
        let (wm, bm, wk, bk) = (white & !kings, black & !kings, white & kings, black & kings);
        let rank = |set: u64, from: &dyn Fn(usize) -> usize| {
            let (mut rest, mut sum, mut k) = (set, 0, 1);
            while rest != 0 {
                let i = rest.trailing_zeros() as usize;
                sum += self.c[from(i)][k];
                rest &= rest - 1;
                k += 1;
            }
            sum
        };
        let men = wm | bm;
        let below = |set: u64, i: usize| (set & ((1u64 << i) - 1)).count_ones() as usize;
        let parts = [
            rank(wm, &|i| i - HALF),
            rank(bm, &|i| i),
            rank(wk, &|i| i - below(men, i)),
            rank(bk, &|i| i - below(men | wk, i)),
            self.wolf(b.wolf[0], wm, wk),
            self.wolf(b.wolf[1], bm, bk),
        ];
        parts.iter().zip(self.radix).fold(0, |n, (&p, r)| n * r + p) as usize
    }
    fn wolf(&self, w: u16, men: u64, kings: u64) -> u64 {
        if w == 0 || men == 0 {
            return 0;
        }
        let i = DENSE[(w >> 2) as usize];
        1 + 3 * (kings & ((1u64 << i) - 1)).count_ones() as u64 + (w & 3) as u64 - 1
    }

    /// The position of a number; none where two men would share a square.
    fn board(&self, n: usize) -> Option<Board> {
        let mut n = n as u64;
        let mut parts = [0; 6];
        for i in (0..6).rev() {
            parts[i] = n % self.radix[i];
            n /= self.radix[i];
        }
        let [wm, wk, bm, bk] = self.class;
        let unrank = |mut r: u64, k: usize, out: &mut [usize; 8]| {
            let mut top = COUNT;
            for j in (1..=k).rev() {
                let mut p = top - 1;
                while self.c[p][j] > r {
                    p -= 1;
                }
                r -= self.c[p][j];
                out[j - 1] = p;
                top = p;
            }
        };
        let mut p = [0; 8];
        let mut men = [0u64; 2];
        unrank(parts[0], wm, &mut p);
        men[0] = p[..wm].iter().fold(0, |s, &i| s | 1 << (i + HALF));
        unrank(parts[1], bm, &mut p);
        men[1] = p[..bm].iter().fold(0, |s, &i| s | 1u64 << i);
        if men[0] & men[1] != 0 {
            return None;
        }
        let mut taken = men[0] | men[1];
        let mut kings = [0u64; 2];
        for (side, count, part) in [(0, wk, parts[2]), (1, bk, parts[3])] {
            unrank(part, count, &mut p);
            let empty: Vec<usize> = (0..COUNT).filter(|i| taken >> i & 1 == 0).collect();
            kings[side] = p[..count].iter().fold(0, |s, &i| s | 1u64 << empty[i]);
            taken |= kings[side];
        }
        let bits = |set: u64| Bits(set as _).fold(0, |s, i| s | 1 << BIT[i]);
        let mut b = Board { side: [bits(men[0] | kings[0]), bits(men[1] | kings[1])], kings: bits(kings[0] | kings[1]), ..Board::default() };
        for side in 0..2 {
            let w = parts[4 + side];
            if w != 0 {
                let mut rest = kings[side];
                for _ in 0..(w - 1) / 3 {
                    rest &= rest - 1;
                }
                b.wolf[side] = (BIT[rest.trailing_zeros() as usize] as u16) << 2 | ((w - 1) % 3 + 1) as u16;
            }
        }
        Some(b)
    }
}

fn class_of(b: &Board) -> Class {
    let n = |s: usize, king: bool| (b.side[s] & if king { b.kings } else { !b.kings }).count_ones() as usize;
    [n(0, false), n(0, true), n(1, false), n(1, true)]
}
fn mirror(c: Class) -> Class {
    [c[2], c[3], c[0], c[1]]
}
/// Half moves without a capture after which the game is drawn.
fn limit(c: Class) -> u32 {
    if c[0] + c[2] > 0 {
        return u32::MAX;
    }
    match c[1] + c[3] {
        2 => 4,
        3 => 14,
        _ => u32::MAX,
    }
}
fn name(c: Class) -> String {
    c.iter().map(|n| n.to_string()).collect()
}

/// The solved classes: every position, also those with a capture.
type Solved = std::collections::HashMap<Class, (Index, Vec<u8>)>;

const NONE: u8 = 255;
/// Flags of a position while it is solved.
const SKIP: u8 = 1; // not a position
const NO_LOSS: u8 = 2; // a move leaves the class for a position the other side does not lose
const CAPTURE: u8 = 4;

struct Info {
    flags: u8,
    /// Half moves of the quickest win by a move that leaves the class.
    out_win: u8,
    /// Half moves of the slowest loss by such a move.
    out_loss: u8,
}

fn parallel<T: Send>(size: usize, work: impl Fn(std::ops::Range<usize>) -> T + Sync) -> Vec<T> {
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get());
    let step = size.div_ceil(threads).max(1);
    std::thread::scope(|s| {
        let work = &work;
        let handles: Vec<_> = (0..size).step_by(step).map(|from| s.spawn(move || work(from..(from + step).min(size)))).collect();
        handles.into_iter().map(|h| h.join().unwrap()).collect()
    })
}

/// Pairs with more positions than this do not keep the list of their moves: it would not fit in memory.
const LISTED: usize = 120_000_000;

/// Calls `found` for every position from which a quiet move may have led to `b` (and some more, which does no harm:
/// they are only looked at again). `b` is seen from its side to move, and so are the positions found.
fn predecessors(b: &Board, mut found: impl FnMut(&Board)) {
    // the board as it was after the move, before it was turned round: White has just moved
    let q = b.flipped();
    let empty = board::SQUARES & !q.occupied();
    let men = q.side[0] & !q.kings != 0;
    let (left, right) = (HALF as u32 + 1, HALF as u32 + 2);
    for to in Bits(q.side[0]) {
        let at = (1 as board::Set) << to;
        let king = q.kings & at != 0;
        let count = if q.wolf[0] != 0 && (q.wolf[0] >> 2) as usize == to { q.wolf[0] & 3 } else { 0 };
        if king && men && count == 0 || (!king || !men) && q.wolf[0] != 0 {
            continue;
        }
        let mut from_square = |from: board::Set| {
            let mut p = q;
            p.stm = 0;
            p.side[0] = p.side[0] & !at | from;
            if king {
                p.kings = p.kings & !at | from;
            }
            let square = from.trailing_zeros() as u16;
            if king && count > 1 {
                p.wolf[0] = square << 2 | (count - 1);
                found(&p);
                return;
            }
            p.wolf[0] = 0;
            found(&p);
            // any other king may have had moves to its name, which this move ended
            if p.side[0] & !p.kings != 0 {
                for other in Bits(p.side[0] & p.kings) {
                    if !(king && other == square as usize) {
                        for made in 1..=board::KING_MOVES as u16 {
                            p.wolf[0] = (other as u16) << 2 | made;
                            found(&p);
                        }
                    }
                }
            }
        };
        if king {
            // a king goes along the diagonals, in either direction
            for (step, up) in [(left, true), (right, true), (left, false), (right, false)] {
                let mut from = if up { at << step } else { at >> step } & empty;
                while from != 0 {
                    from_square(from);
                    from = if up { from << step } else { from >> step } & empty;
                }
            }
        } else {
            for from in [at << left & empty, at << right & empty] {
                if from != 0 {
                    from_square(from);
                }
            }
        }
    }
}

/// Solves a class together with its mirror image, which its quiet moves lead to.
fn solve(classes: &[Class], solved: &Solved) -> Vec<(Index, Vec<u8>, Vec<u8>)> {
    let indexes: Vec<Index> = classes.iter().map(|&c| Index::new(c)).collect();
    let base: Vec<usize> = indexes.iter().scan(0, |sum, i| { let b = *sum; *sum += i.size(); Some(b) }).collect();
    let total: usize = indexes.iter().map(Index::size).sum();
    assert!(total < u32::MAX as usize);
    let limited = limit(classes[0]) != u32::MAX;
    let listed = total <= LISTED;

    // the moves of every position: those inside the pair are listed, those that leave it are summed up
    let parts = parallel(total, |range| {
        let (mut infos, mut counts, mut children) = (Vec::new(), Vec::new(), Vec::<u32>::new());
        let mut list = Moves::new();
        for n in range {
            let k = if n >= *base.last().unwrap() { base.len() - 1 } else { 0 };
            let mut info = Info { flags: 0, out_win: NONE, out_loss: 0 };
            let before = children.len();
            if let Some(b) = indexes[k].board(n - base[k]) {
                if !b.captures(&mut list) {
                    b.quiets(&mut list);
                } else {
                    info.flags |= CAPTURE;
                }
                for &m in &list {
                    let child = b.make(m).flipped();
                    let class = class_of(&child);
                    if !m.is_capture() {
                        if let Some(j) = classes.iter().position(|&c| c == class) {
                            if listed {
                                children.push((base[j] + indexes[j].of(&child)) as u32);
                            }
                            continue;
                        }
                    }
                    // the value of the position reached, for the side to move there
                    let v = if child.side[0] == 0 {
                        1
                    } else {
                        let (index, values) = &solved[&class];
                        values[index.of(&child)]
                    };
                    if v == 0 {
                        info.flags |= NO_LOSS;
                    } else {
                        // with the draw rule a capture starts the count again
                        let d = if limited { 1 } else { v };
                        if (v - 1) % 2 == 0 {
                            info.flags |= NO_LOSS;
                            info.out_win = info.out_win.min(d);
                        } else {
                            info.out_loss = info.out_loss.max(d);
                        }
                    }
                }
            } else {
                info.flags = SKIP;
            }
            infos.push(info);
            if listed {
                counts.push((children.len() - before) as u16);
            }
        }
        (infos, counts, children)
    });
    let mut infos = Vec::with_capacity(total);
    let mut start = Vec::with_capacity(total + 1);
    let mut chunks = Vec::new();
    let mut at = 0u64;
    let mut owner = Vec::new(); // first position of each chunk and its first child
    let mut first = 0;
    for (i, counts, children) in parts {
        owner.push((first, at));
        first += i.len();
        for c in counts {
            start.push(at);
            at += c as u64;
        }
        infos.extend(i);
        chunks.push(children);
    }
    start.push(at);
    // the positions that the quiet moves of position `n` inside the pair lead to
    let children_of = |n: usize, list: &mut Moves, out: &mut Vec<u32>| {
        out.clear();
        if listed {
            let c = match owner.binary_search_by_key(&n, |o| o.0) { Ok(c) => c, Err(c) => c - 1 };
            out.extend_from_slice(&chunks[c][(start[n] - owner[c].1) as usize..(start[n + 1] - owner[c].1) as usize]);
            return;
        }
        let k = if n >= *base.last().unwrap() { base.len() - 1 } else { 0 };
        let b = indexes[k].board(n - base[k]).unwrap();
        if infos[n].flags & CAPTURE != 0 {
            return; // its moves leave the pair
        }
        list.clear();
        b.quiets(list);
        for &m in list.iter() {
            let child = b.make(m).flipped();
            if let Some(j) = classes.iter().position(|&c| c == class_of(&child)) {
                out.push((base[j] + indexes[j].of(&child)) as u32);
            }
        }
    };

    let values: Vec<AtomicU8> = (0..total).map(|_| AtomicU8::new(0)).collect();
    let deepest_out = infos.iter().map(|i| (if i.out_win == NONE { 0 } else { i.out_win }).max(i.out_loss)).max().unwrap_or(0) as u32;
    let last = classes.iter().map(|&c| limit(c)).min().unwrap();
    let mut quiet_rounds = 0;
    // without the lists a round is slow, so only positions that may have changed are looked at: those before a position solved in the round before,
    // and those with a move out of the pair that counts in this round
    let words = total.div_ceil(64);
    let mut marked: Vec<AtomicU64> = (0..words).map(|_| AtomicU64::new(0)).collect();
    let mut next: Vec<AtomicU64> = (0..words).map(|_| AtomicU64::new(0)).collect();
    for d in 0..254u32 {
        if d > last {
            break;
        }
        let found = AtomicUsize::new(0);
        parallel(total, |range| {
            let mut new = 0;
            let (mut list, mut children) = (Moves::new(), Vec::new());
            for n in range {
                let info = &infos[n];
                if info.flags & SKIP != 0 || values[n].load(Relaxed) != 0 {
                    continue;
                }
                if !listed && marked[n / 64].load(Relaxed) >> (n % 64) & 1 == 0 && info.out_win as u32 != d && info.out_loss as u32 != d && info.out_loss as u32 + 1 != d { // (with the draw rule out_loss is odd)
                    continue;
                }
                let resolved = if d % 2 == 1 {
                    // won: some move reaches a position lost in d - 1
                    info.out_win as u32 == d || d > 0 && { children_of(n, &mut list, &mut children); children.iter().any(|&c| values[c as usize].load(Relaxed) as u32 == d) }
                } else {
                    // lost: every move reaches a won position, the slowest in d - 1
                    info.flags & NO_LOSS == 0 && info.out_loss as u32 <= d && {
                        children_of(n, &mut list, &mut children);
                        children.iter().all(|&c| {
                            let v = values[c as usize].load(Relaxed) as u32;
                            v != 0 && v <= d && (v - 1) % 2 == 1
                        })
                    }
                };
                if resolved {
                    values[n].store(d as u8 + 1, Relaxed);
                    new += 1;
                    if listed {
                        continue;
                    }
                    let k = if n >= *base.last().unwrap() { base.len() - 1 } else { 0 };
                    let b = indexes[k].board(n - base[k]).unwrap();
                    predecessors(&b, |p| {
                        let class = class_of(p);
                        if let Some(j) = classes.iter().position(|&c| c == class) {
                            let m = base[j] + indexes[j].of(p);
                            next[m / 64].fetch_or(1 << (m % 64), Relaxed);
                        }
                    });
                }
            }
            found.fetch_add(new, Relaxed);
        });
        std::mem::swap(&mut marked, &mut next);
        next.iter().for_each(|w| w.store(0, Relaxed));
        if total > LISTED {
            eprintln!("  {} round {d}: {} solved", name(classes[0]), found.load(Relaxed));
        }
        quiet_rounds = if found.load(Relaxed) == 0 { quiet_rounds + 1 } else { 0 };
        if quiet_rounds >= 2 && d > deepest_out + 1 {
            break;
        }
        assert!(d < 252, "a game longer than a byte can hold");
    }

    indexes.into_iter().zip(base).map(|(index, b)| {
        let size = index.size();
        let all: Vec<u8> = values[b..b + size].iter().map(|v| v.load(Relaxed)).collect();
        // what is not kept takes the value before it, which packs well
        let mut kept = all.clone();
        let mut before = 0;
        for (n, v) in kept.iter_mut().enumerate() {
            if infos[b + n].flags & (SKIP | CAPTURE) != 0 { *v = before } else { before = *v }
        }
        (index, all, kept)
    }).collect()
}

const BLOCK: usize = 1 << 14;

/// "FEG1", the size of a block, the number of positions, the end of every packed block, the blocks.
fn write(path: &str, kept: &[u8]) -> std::io::Result<usize> {
    let blocks: Vec<Vec<u8>> = parallel(kept.len().div_ceil(BLOCK), |range| {
        range.map(|i| {
            let mut z = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::new(9));
            z.write_all(&kept[i * BLOCK..((i + 1) * BLOCK).min(kept.len())]).unwrap();
            z.finish().unwrap()
        }).collect::<Vec<_>>()
    }).concat();
    let mut out = b"FEG1".to_vec();
    out.extend((BLOCK as u32).to_le_bytes());
    out.extend((kept.len() as u32).to_le_bytes());
    let mut end = 0u32;
    for b in &blocks {
        end += b.len() as u32;
        out.extend(end.to_le_bytes());
    }
    blocks.iter().for_each(|b| out.extend(b));
    std::fs::write(path, &out)?;
    Ok(out.len())
}

fn read(path: &str, size: usize) -> Option<Vec<u8>> {
    std::fs::read(path).ok().filter(|v| v.len() == size)
}

fn main() -> std::io::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let n: usize = args.get(1).and_then(|a| a.parse().ok()).expect("frisian-egdb <pieces> <folder>");
    let folder = args.get(2).expect("frisian-egdb <pieces> <folder>");
    std::fs::create_dir_all(folder)?;
    let mut classes = Vec::new();
    for wm in 0..n {
        for wk in 0..n {
            for bm in 0..n {
                for bk in 0..n {
                    if wm + wk > 0 && bm + bk > 0 && wm + wk + bm + bk <= n {
                        classes.push([wm, wk, bm, bk]);
                    }
                }
            }
        }
    }
    // captures lead to fewer pieces, promotions to fewer men
    classes.sort_by_key(|c| (c.iter().sum::<usize>(), c[0] + c[2], *c));
    let mut solved = Solved::new();
    let (mut positions, mut bytes) = (0, 0);
    let start = std::time::Instant::now();
    for &c in &classes {
        if solved.contains_key(&c) {
            continue;
        }
        // a run that was broken off goes on where it was: whole files of an earlier run are read, not made again
        if let Some(found) = [c, mirror(c)].iter().map(|&c| read(&format!("{folder}/{}.all", name(c)), Index::new(c).size())).collect::<Option<Vec<_>>>() {
            for (class, all) in [c, mirror(c)].into_iter().zip(found) {
                solved.insert(class, (Index::new(class), all));
            }
            continue;
        }
        let pair = if mirror(c) == c { vec![c] } else { vec![c, mirror(c)] };
        for (index, all, kept) in solve(&pair, &solved) {
            let class = index.class;
            let real = parallel(all.len(), |r| r.filter(|&i| index.board(i).is_some()).count()).iter().sum::<usize>();
            let count = |parity| all.iter().filter(|&&v| v != 0 && (v - 1) % 2 == parity).count();
            let (won, lost) = (count(1), count(0));
            let size = write(&format!("{folder}/{}.feg", name(class)), &kept)?;
            std::fs::write(format!("{folder}/{}.all", name(class)), &all)?;
            positions += real;
            bytes += size;
            println!("{} positions {real} won {won} lost {lost} drawn {} longest {} bytes {size} at {}s",
                name(class), real - won - lost, all.iter().max().map_or(0, |&v| v.saturating_sub(1)), start.elapsed().as_secs());
            solved.insert(class, (index, all));
        }
    }
    println!("{positions} positions, {bytes} bytes");
    Ok(())
}
