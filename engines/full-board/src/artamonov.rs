//! Board and rules of Artamonov's one-colour checkers on the 32 dark squares.
//! Bit 0 is b8, bit 31 is g1; White moves towards bit 0.
//!
//! All pieces have one colour and belong to both sides. A man goes and captures
//! diagonally forward, seen from the side that moves it, a king any distance in
//! four directions. The piece the opponent has just moved may not be moved, but
//! it may be taken. Capturing is compulsory, any capture may be chosen and is
//! played to its end; what was taken leaves the board after the move, and a man
//! that reaches the last row goes on as a king. Whoever has taken more pieces
//! when the side to move cannot move has won. With 4 pieces or less the game
//! ends after 30 more plies.

use crate::common::{self, Bits, Captures, Move, Moves, nearest};

pub const NAME: &str = "Artamonov";
pub const VARIANT: &str = "artamonov";
/// Points for a score of 1.00: what one piece more taken is worth to the network (`tools/man.py` measures it).
/// The app needs the same number for its winning chances (`winK` in `core/judge.ts`).
pub const MAN: f64 = 220.0;
/// The first bytes of a network for this game.
pub const MAGIC: &[u8; 8] = b"ARNN0001";
/// Half the number of sets of inputs, see `inputs`.
pub const KINDS: usize = 2;
pub const MOST_PIECES: u32 = 24;
pub const PROMOTION: [u64; 2] = [0xF, 0xF << 28];
const FEW: u32 = 4;
const LATE: u8 = 30;
const NONE: u8 = 255;
/// NW, NE for White, SW, SE for Black.
const FORWARD: [[usize; 2]; 2] = [[0, 1], [2, 3]];

/// The next square in each direction and all of them, up to the edge.
static NEXT: [[u8; 32]; 4] = tables().0;
static RAY: [[u64; 32]; 4] = tables().1;
const fn tables() -> ([[u8; 32]; 4], [[u64; 32]; 4]) {
    let (dr, dc) = ([-1, -1, 1, 1], [-1, 1, -1, 1]);
    let (mut next, mut ray) = ([[NONE; 32]; 4], [[0; 32]; 4]);
    let mut d = 0;
    while d < 4 {
        let mut from = 0;
        while from < 32 {
            let row = from as i32 / 4;
            let (mut r, mut c) = (row + dr[d], from as i32 % 4 * 2 + 1 - row % 2 + dc[d]);
            while r >= 0 && r < 8 && c >= 0 && c < 8 {
                let to = r * 4 + c / 2;
                if ray[d][from] == 0 {
                    next[d][from] = to as u8;
                }
                ray[d][from] |= 1 << to;
                r += dr[d];
                c += dc[d];
            }
            from += 1;
        }
        d += 1;
    }
    (next, ray)
}

#[inline(always)]
fn first(d: usize, sq: usize, occ: u64) -> u64 {
    // The first two directions lead to lower squares.
    nearest(2 * d, RAY[d][sq] & occ)
}
#[inline(always)]
fn free(d: usize, sq: usize, occ: u64) -> u64 {
    let hit = first(d, sq, occ);
    if hit == 0 { RAY[d][sq] } else { RAY[d][sq] & !RAY[d][hit.trailing_zeros() as usize] & !hit }
}

/// The board has no symmetry of left and right.
pub const fn mirrored(sq: usize) -> usize {
    sq
}
/// The number of an input in Black's view.
#[inline(always)]
pub fn turned_input(input: usize) -> usize {
    match input >> 6 {
        // Men and kings, each on 32 bits; the same for the piece moved last.
        0 | 1 => input ^ 31,
        2 => 128 + 64 - (input & 63),
        _ => input,
    }
}
/// How many pieces the inputs show.
pub fn count(sets: &[u64; 2 * KINDS]) -> u32 {
    sets[0].count_ones()
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Board {
    pub men: u64,
    pub kings: u64,
    /// The piece moved last as a set, empty at the start.
    pub last: u64,
    /// Pieces taken by White and Black.
    pub taken: [u8; 2],
    /// Plies made with 4 pieces or less.
    pub late: u8,
    pub stm: u8,
}

/// `late` is left out: for a repetition it makes no difference, as in the app.
impl PartialEq for Board {
    #[inline(always)]
    fn eq(&self, b: &Board) -> bool {
        self.men == b.men && self.kings == b.kings && self.last == b.last && self.stm == b.stm && self.taken == b.taken
    }
}

struct Search<'a> {
    from: u8,
    was_king: bool,
    side: usize,
    /// Without the capturing piece. Captured pieces stay until the end.
    occ: u64,
    list: &'a mut Moves,
}

impl Search<'_> {
    /// The piece that can be taken in this direction and the squares behind it.
    #[inline(always)]
    fn jump(&self, at: usize, king: bool, d: usize, captured: u64) -> (u64, u64) {
        jump(at, king, d, self.occ, captured)
    }

    fn go(&mut self, at: usize, king: bool, captured: u64) {
        let mut stopped = true;
        for d in if king { 0..4 } else { 2 * self.side..2 * self.side + 2 } {
            let (over, mut lands) = self.jump(at, king, d, captured);
            if lands == 0 {
                continue;
            }
            stopped = false;
            let captured = captured | over;
            if king && !lands.is_power_of_two() {
                // It has to stop where it can go on, if there is such a square.
                let on = Bits(lands).filter(|&sq| (0..4).any(|e| self.jump(sq, true, e, captured).1 != 0)).fold(0, |b, sq| b | 1 << sq);
                if on != 0 {
                    lands = on;
                }
            }
            for sq in Bits(lands) {
                self.go(sq, king || 1 << sq & PROMOTION[self.side] != 0, captured);
            }
        }
        if stopped && captured != 0 {
            let crown = king && !self.was_king && 1 << at & PROMOTION[self.side] == 0;
            let m = Move { captured, from: self.from, to: at as u8, king: self.was_king, crown };
            if captured.is_power_of_two() || !self.list.contains(&m) {
                self.list.push(m);
            }
        }
    }
}

#[inline(always)]
fn jump(at: usize, king: bool, d: usize, occ: u64, captured: u64) -> (u64, u64) {
    if king {
        let over = first(d, at, occ) & !captured;
        return if over == 0 { (0, 0) } else { (over, free(d, over.trailing_zeros() as usize, occ)) };
    }
    let next = NEXT[d][at];
    if next == NONE || occ & !captured & 1 << next == 0 {
        return (0, 0);
    }
    let land = NEXT[d][next as usize];
    (1 << next, if land == NONE { 0 } else { 1 << land & !occ })
}

impl Board {
    pub fn start() -> Board {
        Board { men: 0xFFF | 0xFFF << 20, ..Board::default() }
    }

    #[inline(always)]
    pub fn occupied(&self) -> u64 {
        self.men | self.kings
    }
    #[inline(always)]
    pub fn pieces(&self) -> u32 {
        self.occupied().count_ones()
    }
    /// White's lead in pieces taken.
    #[inline(always)]
    fn lead(&self) -> i32 {
        self.taken[0] as i32 - self.taken[1] as i32
    }

    /// Four sets of 64: the men and the kings; the piece that may not be moved; one bit
    /// for the lead in pieces taken; one for the plies left near the end.
    #[inline(always)]
    pub fn inputs(&self) -> [u64; 2 * KINDS] {
        let late = if self.pieces() <= FEW { 1 << self.late.min(LATE) } else { 0 };
        [self.men | self.kings << 32, self.last, 1 << (32 + self.lead().clamp(-31, 31)), late]
    }

    /// For the side to move without the piece it may not move.
    pub fn can_capture(&self, side: usize) -> bool {
        let occ = self.occupied();
        let own = if side == self.stm as usize { !self.last } else { !0 };
        if self.late >= LATE {
            return false;
        }
        Bits(self.men & own).any(|sq| FORWARD[side].iter().any(|&d| jump(sq, false, d, occ, 0).1 != 0))
            || Bits(self.kings & own).any(|sq| (0..4).any(|d| jump(sq, true, d, occ, 0).1 != 0))
    }

    #[inline(always)]
    pub fn in_check(&self) -> bool {
        false
    }

    pub fn has_quiet(&self) -> bool {
        let empty = |d: usize, sq: usize| NEXT[d][sq] != NONE && self.occupied() & 1 << NEXT[d][sq] == 0;
        self.late < LATE
            && (Bits(self.men & !self.last).any(|sq| FORWARD[self.stm as usize].iter().any(|&d| empty(d, sq)))
                || Bits(self.kings & !self.last).any(|sq| (0..4).any(|d| empty(d, sq))))
    }

    pub fn captures(&self, list: &mut Moves) -> Captures {
        list.clear();
        if self.late >= LATE {
            return Captures::None;
        }
        let occ = self.occupied();
        for from in Bits(occ & !self.last) {
            let king = self.kings & 1 << from != 0;
            Search { from: from as u8, was_king: king, side: self.stm as usize, occ: occ & !(1 << from), list }.go(from, king, 0);
        }
        if list.is_empty() { Captures::None } else { Captures::Forced }
    }

    /// Appends the moves without a capture. Only right if there is no capture.
    pub fn quiets(&self, list: &mut Moves) {
        if self.late >= LATE {
            return;
        }
        let occ = self.occupied();
        let quiet = |from: usize, to: usize, king: bool| Move { captured: 0, from: from as u8, to: to as u8, king, crown: false };
        for from in Bits(self.men & !self.last) {
            for d in FORWARD[self.stm as usize] {
                let to = NEXT[d][from];
                if to != NONE && occ & 1 << to == 0 {
                    list.push(quiet(from, to as usize, false));
                }
            }
        }
        for from in Bits(self.kings & !self.last) {
            for d in 0..4 {
                list.extend(Bits(free(d, from, occ)).map(|to| quiet(from, to, true)));
            }
        }
    }

    /// The order in which captures are tried: more first, a king is worth no more than a man.
    #[inline(always)]
    pub fn capture_order(&self, m: Move) -> i32 {
        m.captured.count_ones() as i32
    }

    #[inline(always)]
    #[must_use]
    pub fn make(&self, m: Move) -> Board {
        let (s, few) = (self.stm as usize, self.pieces() <= FEW);
        let (from, to) = (1u64 << m.from, 1u64 << m.to);
        let mut b = *self;
        b.men &= !m.captured & !from;
        b.kings &= !m.captured & !from;
        if m.king || m.crown || to & PROMOTION[s] != 0 {
            b.kings |= to;
        } else {
            b.men |= to;
        }
        b.last = to;
        b.taken[s] += m.captured.count_ones() as u8;
        b.late = if few { self.late + 1 } else { 0 };
        b.stm ^= 1;
        b
    }

    #[must_use]
    pub fn flipped(&self) -> Board {
        let turn = |b: u64| b.reverse_bits() >> 32;
        Board { men: turn(self.men), kings: turn(self.kings), last: turn(self.last), taken: [self.taken[1], self.taken[0]], late: self.late, stm: self.stm ^ 1 }
    }

    /// Plies since a capture.
    #[inline(always)]
    pub fn clock_after(m: Move, clock: u32) -> u32 {
        if m.is_capture() { 0 } else { clock + 1 }
    }
    /// No rule of the game: only so that no game of the engine goes on for ever.
    #[inline(always)]
    pub fn limit(&self) -> u32 {
        100
    }

    /// The side to move cannot move: whoever has taken more has won.
    #[inline(always)]
    pub fn over(&self) -> i32 {
        if self.stm == 0 { self.lead().signum() } else { -self.lead().signum() }
    }
    /// The app ends a game at the third repetition in the same way.
    #[inline(always)]
    pub fn stopped(&self) -> i32 {
        self.over()
    }

    #[inline(always)]
    pub fn hash(&self) -> u64 {
        // `late` counts here, as a score depends on it.
        let rest = self.taken[0] as u64 | (self.taken[1] as u64) << 8 | (self.late as u64) << 16 | (self.stm as u64) << 24;
        let a = common::fold(self.men | self.kings << 32 ^ 0x9E37_79B9_7F4A_7C15, 0xD6E8_FEB8_6659_FD93);
        let b = common::fold(self.last << 32 ^ rest ^ 0xE703_7ED1_A0B4_28DB, 0x8EBC_6AF0_9C88_C6E3);
        common::fold(a ^ b.rotate_left(23), 0xA076_1D64_78BD_642F ^ b)
    }

    /// Only the lead, for White.
    pub fn by_hand(&self) -> i32 {
        100 * self.lead()
    }

    /// `W` or `B`, the 32 squares as `w`, `W` (a king) or `e`, then `:` and the pieces taken by
    /// White and by Black, the square of the piece moved last (0: none) and the plies near the end.
    pub fn from_hub(text: &str) -> Option<Board> {
        let (squares, rest) = text.split_once(':').unwrap_or((text, "0,0,0,0"));
        let t = squares.as_bytes();
        let n: Vec<u8> = rest.split(',').map(|n| n.parse().ok()).collect::<Option<_>>()?;
        if t.len() != 33 || n.len() != 4 || n[2] > 32 {
            return None;
        }
        let last = if n[2] == 0 { 0 } else { 1 << (n[2] - 1) };
        let mut b = Board { stm: match t[0] { b'W' => 0, b'B' => 1, _ => return None }, last, taken: [n[0].min(200), n[1].min(200)], late: n[3].min(LATE), ..Board::default() };
        for (i, c) in t[1..].iter().enumerate() {
            match c {
                b'w' | b'b' => b.men |= 1 << i,
                b'W' | b'B' => b.kings |= 1 << i,
                b'e' => {}
                _ => return None,
            }
        }
        Some(b)
    }

    pub fn to_hub(&self) -> String {
        let mut s = String::from(if self.stm == 0 { "W" } else { "B" });
        s.extend((0..32).map(|i| 1u64 << i).map(|bit| if self.men & bit != 0 { 'w' } else if self.kings & bit != 0 { 'W' } else { 'e' }));
        let last = if self.last == 0 { 0 } else { self.last.trailing_zeros() + 1 };
        s + &format!(":{},{},{last},{}", self.taken[0], self.taken[1], self.late)
    }

    /// A board with random pieces, to compare the rules.
    pub fn random(r: &mut crate::random::Random) -> Board {
        let mut b = Board { stm: r.below(2) as u8, ..Board::default() };
        let kings = r.below(8);
        for _ in 0..1 + r.below(24) {
            let bit = 1u64 << r.below(32);
            if b.occupied() & bit == 0 {
                *if r.below(16) < kings { &mut b.kings } else { &mut b.men } |= bit;
            }
        }
        let gone = MOST_PIECES - b.pieces();
        b.taken[0] = r.below(gone as usize + 1) as u8;
        b.taken[1] = gone as u8 - b.taken[0];
        let bit = 1u64 << r.below(32);
        b.last = b.occupied() & bit;
        b.late = if b.pieces() <= FEW { r.below(LATE as usize + 1) as u8 } else { 0 };
        b
    }
}
