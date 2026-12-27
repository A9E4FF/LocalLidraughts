//! Finds combinations: lines in which the opponent has to capture what is offered.
//!
//! Capturing is compulsory, and so is the most valuable capture, so after an offer there are few
//! replies and a line can be followed far. The attacker looks at all captures and at quiet moves that
//! force one; each of these uses up an offer. The defender looks at everything he may play. Where
//! he is free in the middle of a line but still under a threat, all his moves are tried, above all those that
//! give up a piece to force a capture in return.
//!
//! A line ends where nobody has to capture. Whether such an end is good is not decided here: the rough
//! score only chooses the lines that are worth a question to the network (see `Watched` in lookout.rs).

use crate::board::{Bits, Board, DENSE, Move, Moves};

/// Worth of a man on each square for a side that goes up the board, for up to 10 pieces, up to 20,
/// and more. In hundredths of the logarithm of the odds; fitted on teacher games.
static MAN: [[i16; 50]; 3] = [
    [0, 0, 0, 0, 0, 266, 272, 249, 241, 290, 224, 199, 179, 209, 170, 104, 154, 131, 128, 145, 116, 109, 108, 122, 115, 108, 110, 95, 93, 105, 102, 90, 88, 100, 106, 105, 109, 90, 95, 101, 115, 118, 118, 121, 125, 151, 150, 174, 160, 161],
    [0, 0, 0, 0, 0, 287, 204, 239, 220, 340, 245, 134, 106, 188, 214, 171, 139, 108, 114, 205, 200, 156, 136, 196, 218, 212, 195, 166, 173, 202, 199, 183, 175, 204, 220, 216, 203, 185, 195, 212, 222, 214, 210, 226, 236, 258, 256, 261, 253, 263],
    [0, 0, 0, 0, 0, 239, 143, 72, 61, 153, 93, 5, 24, 43, 208, 208, 91, 46, 49, 181, 223, 116, 103, 178, 236, 245, 206, 160, 171, 221, 241, 214, 195, 231, 257, 259, 241, 227, 235, 253, 268, 261, 257, 263, 274, 294, 293, 291, 295, 298],
];
static KING: [i16; 50] = [298, 284, 282, 295, 320, 276, 295, 292, 295, 296, 261, 288, 297, 306, 268, 252, 250, 309, 296, 278, 273, 267, 283, 271, 274, 278, 267, 273, 285, 276, 279, 262, 257, 278, 281, 288, 267, 264, 264, 275, 311, 286, 277, 264, 299, 299, 285, 295, 274, 277];
/// A king grows with the number of pieces it can attack. Set by hand: kings early in a game are rare in the records.
const KING_GROWS: [i32; 3] = [10, 13, 16];
const TEMPO: i32 = 6;

/// Rough score for the side to move.
pub fn rough(b: &Board) -> i32 {
    let phase = match b.pieces() { 0..=10 => 0, 11..=20 => 1, _ => 2 };
    let mut sum = 0;
    for side in 0..2 {
        let place = |bit: usize| { let s = DENSE[bit] as usize; if side == 0 { s } else { 49 - s } };
        let men: i32 = Bits(b.side[side] & !b.kings).map(|q| MAN[phase][place(q)] as i32).sum();
        let kings: i32 = Bits(b.side[side] & b.kings).map(|q| KING[place(q)] as i32).sum();
        let worth = men + kings * KING_GROWS[phase] / 10;
        sum += if side == b.stm as usize { worth } else { -worth };
    }
    // Few kings and no men: a draw is near.
    if b.limit() != u32::MAX { sum / 4 } else { sum + TEMPO }
}

/// Rough score as expected points of the game.
pub fn expected(score: i32) -> f32 {
    1.0 / (1.0 + (-score as f32 / 100.0).exp())
}

const WON: i32 = 20_000;
const MOST: i32 = 30_000;
const LONGEST: usize = 60;
/// A line must gain this much by the rough score to be told. Low, as the network has the last word: many good
/// combinations give back all the pieces and gain only the position.
pub const MARGIN: i32 = 1;

/// Offers, and free moves of the defender that are followed, in the order they are tried.
const WIDER: [(u8, u8); 9] = [(1, 0), (2, 0), (3, 0), (2, 1), (4, 0), (3, 1), (5, 1), (4, 2), (7, 2)];

/// Where a line can end.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct End {
    pub board: Board,
    /// Plies since the last capture or move by a man.
    pub clock: u32,
    /// The attacker is to move.
    pub mine: bool,
    /// The most the attacker can expect here: less than 1 if the defender has a combination of his own.
    pub most: f32,
}

#[derive(Clone, Debug)]
pub struct Shot {
    /// Rough score for the attacker, who is to move.
    pub score: i32,
    pub first: Move,
    pub line: Vec<Move>,
    /// Every end the defender can choose. Empty if there are too many, or if the time was too short to list them.
    pub ends: Vec<End>,
    /// All of them are known. With no ends at all the attacker wins the game.
    pub complete: bool,
}

/// What a search may still do.
#[derive(Clone, Copy, PartialEq)]
struct Left {
    offers: u8,
    free: u8,
    /// Look for a counter-shot where the line ends.
    counter: bool,
}

#[derive(Clone, Copy, Default)]
struct Slot {
    key: u64,
    score: i32,
    /// 0 exact, 1 at least, 2 at most.
    bound: u8,
}

const SLOTS: usize = 1 << 17;

pub struct Finder {
    table: Vec<Slot>,
    lists: Vec<Moves>,
    nodes: u64,
    limit: u64,
    pub spent: u64,
}

impl Default for Finder {
    fn default() -> Finder {
        Finder::new()
    }
}

fn after(m: Move, clock: u32) -> u32 {
    if m.king && !m.is_capture() { clock + 1 } else { 0 }
}

/// The same board with the other side to move.
fn passed(b: &Board) -> Board {
    Board { stm: b.stm ^ 1, ..*b }
}

impl Finder {
    pub fn new() -> Finder {
        Finder { table: vec![Slot::default(); SLOTS], lists: vec![Vec::with_capacity(48); LONGEST + 2], nodes: 0, limit: 0, spent: 0 }
    }

    fn stopped(&self) -> bool {
        self.nodes > self.limit
    }

    fn key(b: &Board, left: Left, attack: bool) -> u64 {
        let extra = 1 + left.offers as u64 | (left.free as u64) << 8 | (left.counter as u64) << 16 | (attack as u64) << 17;
        b.hash() ^ extra.wrapping_mul(0x9E37_79B9_7F4A_7C15)
    }

    /// Wins count from the present position, in the table from the position they belong to.
    fn known(&self, key: u64, alpha: i32, beta: i32, ply: usize) -> Option<i32> {
        let mut s = self.table[key as usize % SLOTS];
        if s.score.abs() > WON / 2 {
            s.score -= s.score.signum() * ply as i32;
        }
        (s.key == key && (s.bound == 0 || s.bound == 1 && s.score >= beta || s.bound == 2 && s.score <= alpha)).then_some(s.score)
    }

    fn keep(&mut self, key: u64, score: i32, alpha: i32, beta: i32, ply: usize) {
        if !self.stopped() {
            let far = if score.abs() > WON / 2 { score.signum() * ply as i32 } else { 0 };
            let bound = if score >= beta { 1 } else if score <= alpha { 2 } else { 0 };
            self.table[key as usize % SLOTS] = Slot { key, score: score + far, bound };
        }
    }

    /// Score for the side to move, which goes on with its combination or stops.
    fn attack(&mut self, b: &Board, alpha: i32, beta: i32, left: Left, ply: usize) -> i32 {
        self.nodes += 1;
        if self.stopped() || ply >= LONGEST {
            return rough(b);
        }
        let key = Self::key(b, left, true);
        if let Some(s) = self.known(key, alpha, beta, ply) {
            return s;
        }
        let score = self.attack_with(b, alpha, beta, left, ply, &mut None);
        self.keep(key, score, alpha, beta, ply);
        score
    }

    /// `best` becomes the move that leads to the score; None if it is best to stop here.
    fn attack_with(&mut self, b: &Board, mut alpha: i32, beta: i32, left: Left, ply: usize, best: &mut Option<Move>) -> i32 {
        let mut list = std::mem::take(&mut self.lists[ply]);
        let capturing = b.captures(&mut list);
        let mut top = -MOST;
        let threatened = !capturing && b.can_capture(b.stm as usize ^ 1);
        if !capturing {
            if !b.has_quiet() {
                top = ply as i32 - WON;
            } else {
                if !threatened {
                    top = rough(b);
                    alpha = alpha.max(top);
                }
                b.quiets(&mut list);
            }
        }
        if alpha < beta {
            for &m in &list {
                let c = b.make(m);
                let mut left = left;
                if !capturing {
                    if c.can_capture(c.stm as usize) {
                        if left.offers == 0 {
                            continue;
                        }
                        left.offers -= 1;
                    } else if !threatened {
                        continue;
                    }
                }
                let score = -self.defend(&c, -beta, -alpha, left, ply + 1);
                if self.stopped() {
                    break;
                }
                if score > top {
                    top = score;
                    *best = Some(m);
                    alpha = alpha.max(score);
                    if alpha >= beta {
                        break;
                    }
                }
            }
        }
        self.lists[ply] = list;
        // The threat cannot be parried: about a man less.
        if top == -MOST { rough(b) - 200 } else { top }
    }

    /// Score for the side to move, which has to answer a combination.
    fn defend(&mut self, b: &Board, alpha: i32, beta: i32, left: Left, ply: usize) -> i32 {
        self.nodes += 1;
        if self.stopped() || ply >= LONGEST {
            return rough(b);
        }
        let key = Self::key(b, left, false);
        if let Some(s) = self.known(key, alpha, beta, ply) {
            return s;
        }
        let mut list = std::mem::take(&mut self.lists[ply]);
        let capturing = b.captures(&mut list);
        if !capturing {
            b.quiets(&mut list);
        }
        let score = if list.is_empty() {
            ply as i32 - WON
        } else if capturing || list.len() == 1 || left.free > 0 && self.threat(b, left, ply) {
            let free = !capturing && list.len() > 1;
            let (mut top, mut low) = (-MOST, alpha);
            // Moves that force a capture first: they are the ones that spoil combinations.
            for forcing in if free { &[true, false][..] } else { &[true][..] } {
                for &m in &list {
                    let c = b.make(m);
                    let mut left = left;
                    if free {
                        if c.can_capture(c.stm as usize) != *forcing {
                            continue;
                        }
                        left.free -= !forcing as u8;
                    }
                    top = top.max(-self.attack(&c, -beta, -low, left, ply + 1));
                    low = low.max(top);
                    if low >= beta || self.stopped() {
                        break;
                    }
                }
                if low >= beta || self.stopped() {
                    break;
                }
            }
            top
        } else {
            self.rest(b, alpha, beta, left, ply)
        };
        self.lists[ply] = list;
        self.keep(key, score, alpha, beta, ply);
        score
    }

    /// The line is over and the defender is free. Now he may have a combination.
    fn rest(&mut self, b: &Board, alpha: i32, beta: i32, left: Left, ply: usize) -> i32 {
        if left.counter { self.attack(b, alpha, beta, Left { offers: 1, free: 0, counter: false }, ply + 1) } else { rough(b) }
    }

    /// Whether the attacker could go on if the defender did nothing.
    fn threat(&mut self, b: &Board, left: Left, ply: usize) -> bool {
        let least = MARGIN - rough(b);
        self.attack(&passed(b), least - 1, least, Left { free: 0, counter: false, ..left }, ply + 1) >= least
    }

    /// The best combination of the side to move, if one gains anything. `b` must be without captures.
    pub fn find(&mut self, b: &Board, clock: u32, nodes: u64) -> Option<Shot> {
        let least = rough(b) + MARGIN;
        let moves = b.moves();
        if moves.first().is_none_or(|m| m.is_capture()) {
            return None;
        }
        (self.nodes, self.limit) = (0, nodes);
        let mut found: Option<(i32, Move, Left)> = None;
        'wider: for (offers, free) in WIDER {
            let left = Left { offers, free, counter: true };
            let mut best: Option<(i32, Move, Left)> = None;
            for &m in &moves {
                let c = b.make(m);
                if !c.can_capture(c.stm as usize) {
                    continue;
                }
                let left = Left { offers: offers - 1, ..left };
                let low = best.map_or(least - 1, |b| b.0);
                let score = -self.defend(&c, -MOST, -low, left, 1);
                if self.stopped() {
                    // What was finished with more offers is still worth more than a narrower look.
                    if best.is_some() {
                        found = best;
                    }
                    break 'wider;
                }
                if score > low {
                    best = Some((score, m, left));
                }
            }
            found = best;
            if best.is_some_and(|b| b.0 > WON / 2) {
                break;
            }
        }
        self.spent += self.nodes;
        let (score, first, left) = found?;
        // Listing the ends goes over the same ground again, with the table to help.
        (self.nodes, self.limit) = (0, nodes);
        let mut shot = Shot { score, first, line: vec![first], ends: vec![], complete: true };
        self.list(&b.make(first), after(first, clock), false, left, 1, true, &mut shot);
        if self.stopped() || shot.ends.len() > ENDS {
            shot.complete = false;
            shot.ends.clear();
        }
        self.spent += self.nodes;
        Some(shot)
    }

    /// Follows the attacker's best move and every move of the defender to their ends. `main`: this is the line to tell.
    #[allow(clippy::too_many_arguments)]
    fn list(&mut self, b: &Board, clock: u32, attack: bool, left: Left, ply: usize, main: bool, shot: &mut Shot) {
        if self.stopped() || shot.ends.len() > ENDS {
            return;
        }
        if ply >= LONGEST {
            shot.complete = false;
            return;
        }
        if attack {
            let mut best = None;
            self.attack_with(b, -MOST, MOST, left, ply, &mut best);
            let Some(m) = best else {
                if b.has_quiet() {
                    // Under a threat that cannot be parried this is no quiet end.
                    let most = if b.can_capture(b.stm as usize ^ 1) { expected(rough(b) - 200) } else { 1.0 };
                    shot.ends.push(End { board: *b, clock, mine: true, most });
                }
                return;
            };
            let c = b.make(m);
            let offer = !m.is_capture() && c.can_capture(c.stm as usize);
            if main {
                shot.line.push(m);
            }
            return self.list(&c, after(m, clock), false, Left { offers: left.offers - offer as u8, ..left }, ply + 1, main, shot);
        }
        let moves = b.moves();
        if moves.is_empty() {
            return;
        }
        let forced = moves[0].is_capture() || moves.len() == 1;
        if !forced && !(left.free > 0 && self.threat(b, left, ply)) {
            let own = rough(b);
            let counter = self.rest(b, -MOST, MOST, left, ply);
            let most = if counter > own + MARGIN { expected(-counter) } else { 1.0 };
            shot.ends.push(End { board: *b, clock, mine: false, most });
            return;
        }
        let mut replies: Vec<(i32, Move, Left)> = moves
            .into_iter()
            .map(|m| {
                let c = b.make(m);
                let left = Left { free: left.free - (!forced && !c.can_capture(c.stm as usize)) as u8, ..left };
                (self.attack(&c, -MOST, MOST, left, ply + 1), m, left)
            })
            .collect();
        // The best defence first: it is the line to tell.
        replies.sort_by_key(|r| r.0);
        for (i, (_, m, left)) in replies.into_iter().enumerate() {
            if main && i == 0 {
                shot.line.push(m);
            }
            self.list(&b.make(m), after(m, clock), true, left, ply + 1, main && i == 0, shot);
        }
    }
}

const ENDS: usize = 12;

// The only line that is not in the original: each.rs needs the private parts of this module.
#[path = "each.rs"]
mod each;
