//! Board and rules of Turkish draughts, after the federation TUDAF. Bit 0 is a8,
//! bit 63 is h1; White moves towards bit 0.
//!
//! A man goes one square straight forward or sideways and captures the same
//! way; a king goes any distance along ranks and files. The longest capture is
//! compulsory, what was taken leaves the board at once, and a king may not turn
//! back in a capture. A man becomes a king where its move ends.

use crate::common::{self, Bits, Captures, Move, Moves, nearest};

pub const NAME: &str = "Turkish";
pub const VARIANT: &str = "turkish";
/// Points for a score of 1.00: what one man more is worth to the network (`tools/man.py` measures it).
/// The app needs the same number for its winning chances (`winK` in `core/judge.ts`).
pub const MAN: f64 = 130.0;
/// The first bytes of a network for this game.
pub const MAGIC: &[u8; 8] = b"TKNN0001";
/// Kinds of pieces of one side.
pub const KINDS: usize = 2;
pub const MOST_PIECES: u32 = 32;
/// All bits that stand for a piece.
pub const FIELDS: u64 = !0;
pub const PROMOTION: [u64; 2] = [0xFF, 0xFF << 56];
const LEFT: u64 = 0x0101_0101_0101_0101;
/// Forward and sideways for the men of White and Black.
const FORWARD: [[usize; 3]; 2] = [[0, 3, 7], [4, 3, 7]];
/// N, W, S, E.
const STRAIGHT: [usize; 4] = [0, 3, 4, 7];

static RAY: [[u64; 64]; 8] = {
    let (dr, dc) = ([-1, -1, -1, 0, 1, 1, 1, 0], [0, 1, -1, -1, 0, -1, 1, 1]);
    let mut t = [[0; 64]; 8];
    let mut d = 0;
    while d < 8 {
        let mut from = 0;
        while from < 64 {
            let (mut r, mut c) = (from as i32 / 8 + dr[d], from as i32 % 8 + dc[d]);
            while r >= 0 && r < 8 && c >= 0 && c < 8 {
                t[d][from] |= 1 << (r * 8 + c);
                r += dr[d];
                c += dc[d];
            }
            from += 1;
        }
        d += 1;
    }
    t
};

/// Every square of the set moved one step; those that leave the board are lost.
#[inline(always)]
fn shift(b: u64, d: usize) -> u64 {
    match d {
        0 => b >> 8,
        1 => (b & !(LEFT << 7)) >> 7,
        2 => (b & !LEFT) >> 9,
        3 => (b & !LEFT) >> 1,
        4 => b << 8,
        5 => (b & !LEFT) << 7,
        6 => (b & !(LEFT << 7)) << 9,
        _ => (b & !(LEFT << 7)) << 1,
    }
}

#[inline(always)]
fn first(d: usize, sq: usize, occ: u64) -> u64 {
    nearest(d, RAY[d][sq] & occ)
}
#[inline(always)]
fn free(d: usize, sq: usize, occ: u64) -> u64 {
    let hit = first(d, sq, occ);
    if hit == 0 { RAY[d][sq] } else { RAY[d][sq] & !RAY[d][hit.trailing_zeros() as usize] & !hit }
}

/// A square seen from the other side.
#[inline(always)]
pub const fn turned(sq: usize) -> usize {
    63 - sq
}
/// A square with left and right exchanged.
pub const fn mirrored(sq: usize) -> usize {
    sq ^ 7
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Board {
    pub side: [u64; 2],
    pub kings: u64,
    pub stm: u8,
}

struct Search<'a> {
    from: u8,
    enemy: u64,
    /// Without the capturing piece.
    occ: u64,
    side: usize,
    most: &'a mut u32,
    list: &'a mut Moves,
}

impl Search<'_> {
    fn man(&mut self, at: u64, captured: u64) {
        let mut stopped = true;
        for d in FORWARD[self.side] {
            let over = shift(at, d) & self.enemy & !captured;
            let land = shift(over, d) & !(self.occ & !captured);
            if land != 0 {
                stopped = false;
                self.man(land, captured | over);
            }
        }
        if stopped && captured != 0 {
            self.emit(at.trailing_zeros() as usize, captured, false);
        }
    }

    /// `back`: the direction it came from, 8 at the start.
    fn king(&mut self, at: usize, captured: u64, back: usize) {
        let mut stopped = true;
        let occ = self.occ & !captured;
        for d in STRAIGHT {
            let over = if d == back { 0 } else { first(d, at, occ) & self.enemy };
            if over == 0 {
                continue;
            }
            for sq in Bits(free(d, over.trailing_zeros() as usize, occ)) {
                stopped = false;
                self.king(sq, captured | over, d ^ 4);
            }
        }
        if stopped && captured != 0 {
            self.emit(at, captured, true);
        }
    }

    fn emit(&mut self, to: usize, captured: u64, king: bool) {
        let n = captured.count_ones();
        if n < *self.most {
            return;
        }
        if n > *self.most {
            *self.most = n;
            self.list.clear();
        }
        let m = Move { captured, from: self.from, to: to as u8, king, crown: false };
        if n < 2 || !self.list.contains(&m) {
            self.list.push(m);
        }
    }
}

impl Board {
    pub fn start() -> Board {
        let black = 0xFFFFu64 << 8;
        Board { side: [black.reverse_bits(), black], ..Board::default() }
    }

    #[inline(always)]
    pub fn occupied(&self) -> u64 {
        self.side[0] | self.side[1]
    }
    #[inline(always)]
    pub fn pieces(&self) -> u32 {
        self.occupied().count_ones()
    }

    #[inline(always)]
    pub fn inputs(&self) -> [u64; 2 * KINDS] {
        [self.side[0] & !self.kings, self.side[0] & self.kings, self.side[1] & !self.kings, self.side[1] & self.kings]
    }

    #[inline(always)]
    fn jumpers(&self, side: usize) -> u64 {
        let (enemy, empty) = (self.side[side ^ 1], !self.occupied());
        FORWARD[side].iter().fold(0, |b, &d| b | shift(enemy & shift(empty, d ^ 4), d ^ 4)) & self.side[side] & !self.kings
    }

    #[inline(always)]
    pub fn can_capture(&self, side: usize) -> bool {
        if self.jumpers(side) != 0 {
            return true;
        }
        let (enemy, occ) = (self.side[side ^ 1], self.occupied());
        Bits(self.side[side] & self.kings).any(|sq| STRAIGHT.iter().any(|&d| shift(first(d, sq, occ) & enemy, d) & !occ != 0))
    }

    /// Only Altai draughts has a piece that must not be taken.
    #[inline(always)]
    pub fn in_check(&self) -> bool {
        false
    }

    pub fn has_quiet(&self) -> bool {
        let s = self.stm as usize;
        let (men, empty) = (self.side[s] & !self.kings, !self.occupied());
        FORWARD[s].iter().any(|&d| shift(men, d) & empty != 0) || STRAIGHT.iter().any(|&d| shift(self.side[s] & self.kings, d) & empty != 0)
    }

    pub fn captures(&self, list: &mut Moves) -> Captures {
        list.clear();
        let s = self.stm as usize;
        let (enemy, occ) = (self.side[s ^ 1], self.occupied());
        let mut most = 0;
        for from in Bits(self.jumpers(s)) {
            Search { from: from as u8, enemy, occ: occ & !(1 << from), side: s, most: &mut most, list }.man(1 << from, 0);
        }
        for from in Bits(self.side[s] & self.kings) {
            Search { from: from as u8, enemy, occ: occ & !(1 << from), side: s, most: &mut most, list }.king(from, 0, 8);
        }
        if list.is_empty() { Captures::None } else { Captures::Forced }
    }

    /// Appends the moves without a capture. Only right if there is no capture.
    pub fn quiets(&self, list: &mut Moves) {
        let s = self.stm as usize;
        let (men, occ) = (self.side[s] & !self.kings, self.occupied());
        for d in FORWARD[s] {
            list.extend(Bits(shift(men & shift(!occ, d ^ 4), d)).map(|to| {
                let from = shift(1 << to, d ^ 4).trailing_zeros() as u8;
                Move { captured: 0, from, to: to as u8, king: false, crown: false }
            }));
        }
        for from in Bits(self.side[s] & self.kings) {
            for d in STRAIGHT {
                list.extend(Bits(free(d, from, occ)).map(|to| Move { captured: 0, from: from as u8, to: to as u8, king: true, crown: false }));
            }
        }
    }

    /// The order in which captures are tried: more first.
    #[inline(always)]
    pub fn capture_order(&self, m: Move) -> i32 {
        (m.captured & self.kings).count_ones() as i32
    }

    #[inline(always)]
    #[must_use]
    pub fn make(&self, m: Move) -> Board {
        let s = self.stm as usize;
        let (from, to) = (1u64 << m.from, 1u64 << m.to);
        let mut b = *self;
        b.side[s] = b.side[s] & !from | to;
        b.side[s ^ 1] &= !m.captured;
        b.kings &= !m.captured & !from;
        if m.king || to & PROMOTION[s] != 0 {
            b.kings |= to;
        }
        b.stm ^= 1;
        b
    }

    #[must_use]
    pub fn flipped(&self) -> Board {
        Board { side: [self.side[1].reverse_bits(), self.side[0].reverse_bits()], kings: self.kings.reverse_bits(), stm: self.stm ^ 1 }
    }

    /// Plies without progress so far: a capture or a man that goes forward starts again.
    #[inline(always)]
    pub fn clock_after(m: Move, clock: u32) -> u32 {
        if m.is_capture() || !m.king && m.from / 8 != m.to / 8 { 0 } else { clock + 1 }
    }
    /// At this clock the game is drawn: 50 moves each (the app's choice), one piece each at
    /// once if the side to move cannot take the other's.
    #[inline(always)]
    pub fn limit(&self) -> u32 {
        if self.side[0].is_power_of_two() && self.side[1].is_power_of_two() && !self.can_capture(self.stm as usize) { 0 } else { 100 }
    }

    #[inline(always)]
    pub fn hash(&self) -> u64 {
        let a = common::fold(self.side[0] ^ 0x9E37_79B9_7F4A_7C15, self.side[1] ^ 0xD6E8_FEB8_6659_FD93);
        let b = common::fold(self.kings ^ 0xE703_7ED1_A0B4_28DB, (self.stm as u64 + 1).wrapping_mul(0x8EBC_6AF0_9C88_C6E3));
        common::fold(a ^ b.rotate_left(23) ^ self.side[0], 0xA076_1D64_78BD_642F ^ b)
    }

    /// Material and how far the men are, for White.
    pub fn by_hand(&self) -> i32 {
        const ADVANCE: [i32; 8] = [0, 6, 4, 4, 8, 16, 40, 0];
        let one = |own: u64, kings: u64| {
            let men = own & !kings;
            let rows: i32 = (0..8).map(|r| ADVANCE[7 - r] * (men & 0xFF << (8 * r)).count_ones() as i32).sum();
            100 * men.count_ones() as i32 + 400 * (own & kings).count_ones() as i32 + rows
        };
        one(self.side[0], self.kings) - one(self.side[1].reverse_bits(), self.kings.reverse_bits())
    }

    /// `W` or `B` and the 64 squares as `w`, `b`, `W`, `B` or `e`.
    pub fn from_hub(text: &str) -> Option<Board> {
        let t = text.as_bytes();
        if t.len() != 65 {
            return None;
        }
        let mut b = Board { stm: match t[0] { b'W' => 0, b'B' => 1, _ => return None }, ..Board::default() };
        for (i, c) in t[1..].iter().enumerate() {
            match c.to_ascii_lowercase() {
                b'w' => b.side[0] |= 1 << i,
                b'b' => b.side[1] |= 1 << i,
                b'e' => continue,
                _ => return None,
            }
            if c.is_ascii_uppercase() {
                b.kings |= 1 << i;
            }
        }
        // A man on its last row would be a king.
        (0..2).for_each(|s| b.kings |= b.side[s] & PROMOTION[s]);
        Some(b)
    }

    pub fn to_hub(&self) -> String {
        let mut s = String::from(if self.stm == 0 { "W" } else { "B" });
        for bit in (0..64).map(|i| 1u64 << i) {
            let c = if self.side[0] & bit != 0 { 'w' } else if self.side[1] & bit != 0 { 'b' } else { 'e' };
            s.push(if self.kings & bit != 0 { c.to_ascii_uppercase() } else { c });
        }
        s
    }

    /// A board with random pieces, to compare the rules.
    pub fn random(r: &mut crate::random::Random) -> Board {
        let mut b = Board { stm: r.below(2) as u8, ..Board::default() };
        let kings = r.below(8);
        for s in 0..2 {
            for _ in 0..1 + r.below(14) {
                let bit = 1u64 << r.below(64);
                let king = r.below(16) < kings;
                if b.occupied() & bit == 0 && (king || bit & PROMOTION[s] == 0) {
                    b.side[s] |= bit;
                    b.kings |= if king { bit } else { 0 };
                }
            }
        }
        b
    }
}
