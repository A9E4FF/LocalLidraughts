//! Board, rules and notation of Frisian draughts.
//!
//! A board is a set of bits with 13 bits for every two rows: 5 squares, a gap,
//! 5 squares, two gaps. Then every direction is one shift and nothing wraps
//! round the edge: 6 and 7 along the diagonals, 1 along a row, 13 along a file.
//! Bit 0 is square 1; White moves towards it.

pub const SQUARES: u64 = 0x7DF3_EF9F_7CFB_E7DF;
/// Where White's men become kings, and Black's.
pub const PROMOTION: [u64; 2] = [0x1F, 0x1F << 58];
pub const WHITE: usize = 0;
pub const BLACK: usize = 1;
/// A king of a side that still has men makes at most this many quiet moves in a row.
pub const KING_MOVES: u8 = 3;

/// The diagonals come first: quiet moves of kings use only these.
const STEPS: [i32; 8] = [6, 7, -6, -7, 1, 13, -1, -13];

const fn dense_to_bit() -> [u8; 50] {
    let mut t = [0; 50];
    let mut i = 0;
    while i < 50 {
        let (row, at) = (i / 5, i % 5);
        t[i] = (row / 2 * 13 + row % 2 * 6 + at) as u8;
        i += 1;
    }
    t
}
/// Bit of a square by its number less one.
pub const BIT: [u8; 50] = dense_to_bit();
/// The inverse of `BIT`; 255 for gaps.
pub const DENSE: [u8; 64] = {
    let mut t = [255; 64];
    let mut i = 0;
    while i < 50 {
        t[BIT[i] as usize] = i as u8;
        i += 1;
    }
    t
};

static RAY: [[u64; 64]; 8] = {
    let mut t = [[0; 64]; 8];
    let mut d = 0;
    while d < 8 {
        let mut i = 0;
        while i < 50 {
            let from = BIT[i] as usize;
            let mut at = from as i32 + STEPS[d];
            while at >= 0 && at < 63 && SQUARES >> at & 1 != 0 {
                t[d][from] |= 1 << at;
                at += STEPS[d];
            }
            i += 1;
        }
        d += 1;
    }
    t
};

#[inline(always)]
fn shift(b: u64, step: i32) -> u64 {
    if step > 0 { b << step } else { b >> -step }
}

#[inline(always)]
pub fn turn(b: u64) -> u64 {
    b.reverse_bits() >> 1
}

/// Runs through the numbers of the bits of a set.
pub struct Bits(pub u64);
impl Iterator for Bits {
    type Item = usize;
    #[inline(always)]
    fn next(&mut self) -> Option<usize> {
        if self.0 == 0 {
            return None;
        }
        let i = self.0.trailing_zeros() as usize;
        self.0 &= self.0 - 1;
        Some(i)
    }
}

/// The first piece from `sq` on in direction `d`, as a bit, or 0.
#[inline(always)]
fn first(d: usize, sq: usize, occ: u64) -> u64 {
    let hit = RAY[d][sq] & occ;
    if STEPS[d] > 0 { hit & hit.wrapping_neg() } else if hit == 0 { 0 } else { 1 << (63 - hit.leading_zeros()) }
}

/// The empty squares from `sq` on in direction `d`.
#[inline(always)]
fn free(d: usize, sq: usize, occ: u64) -> u64 {
    let hit = first(d, sq, occ);
    if hit == 0 { RAY[d][sq] } else { RAY[d][sq] & !RAY[d][hit.trailing_zeros() as usize] & !hit }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Move {
    pub captured: u64,
    pub from: u8,
    pub to: u8,
    /// The piece is a king before the move.
    pub king: bool,
}

impl Move {
    pub const NONE: Move = Move { captured: 0, from: 0, to: 0, king: false };
    #[inline(always)]
    pub fn is_none(self) -> bool {
        self.from == self.to && self.captured == 0
    }
    #[inline(always)]
    pub fn is_capture(self) -> bool {
        self.captured != 0
    }
    #[inline(always)]
    pub fn from_to(self) -> usize {
        self.from as usize * 64 + self.to as usize
    }
}

/// `32-28`, or `32x21x27` with all captured pieces: the notation of the Hub protocol.
impl std::fmt::Display for Move {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        let n = |bit: usize| DENSE[bit] + 1;
        write!(f, "{}{}{}", n(self.from as usize), if self.is_capture() { 'x' } else { '-' }, n(self.to as usize))?;
        Bits(self.captured).try_for_each(|sq| write!(f, "x{}", n(sq)))
    }
}

pub type Moves = Vec<Move>;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Board {
    pub side: [u64; 2],
    pub kings: u64,
    /// For each side the king that made its last moves and how many it has made
    /// in a row: `square << 2 | count`, or 0.
    pub wolf: [u8; 2],
    pub stm: u8,
}

/// Captured pieces are worth this much; a king counts a little less than two men.
fn worth(captured: u64, kings: u64) -> u32 {
    let k = (captured & kings).count_ones();
    (captured.count_ones() - k) * 200 + k * 398
}

struct Captures<'a> {
    from: u8,
    king: bool,
    enemy: u64,
    /// Without the capturing piece. Captured pieces stay until the end.
    occ: u64,
    kings: u64,
    best: &'a mut u32,
    list: &'a mut Moves,
}

impl Captures<'_> {
    fn man(&mut self, at: u64, captured: u64) {
        let (targets, empty) = (self.enemy & !captured, SQUARES & !self.occ);
        let mut stopped = true;
        for step in STEPS {
            let over = shift(at, step) & targets;
            let land = shift(over, step) & empty;
            if land != 0 {
                stopped = false;
                self.man(land, captured | over);
            }
        }
        if stopped && captured != 0 {
            self.emit(at.trailing_zeros() as usize, captured);
        }
    }

    /// All captures of a king from `at`. `came` is the direction it came along,
    /// `again` whether that has to be looked at.
    fn king(&mut self, at: usize, captured: u64, came: usize, again: bool) {
        let mut stopped = true;
        for d in 0..8 {
            if d == came && !again {
                // Seen from the first square behind the last capture. It may
                // still mean that this square is not the end.
                continue;
            }
            let over = first(d, at, self.occ) & self.enemy & !captured;
            if over == 0 {
                continue;
            }
            let lands = free(d, over.trailing_zeros() as usize, self.occ);
            if lands == 0 {
                continue;
            }
            stopped = false;
            let near = if STEPS[d] > 0 { lands.trailing_zeros() } else { 63 - lands.leading_zeros() } as usize;
            for sq in Bits(lands) {
                self.king(sq, captured | over, d, sq == near);
            }
        }
        if stopped && captured != 0 {
            self.emit(at, captured);
        }
    }

    fn emit(&mut self, to: usize, captured: u64) {
        let value = worth(captured, self.kings) + self.king as u32;
        if value < *self.best {
            return;
        }
        if value > *self.best {
            *self.best = value;
            self.list.clear();
        }
        let m = Move { captured, from: self.from, to: to as u8, king: self.king };
        // Two ways to one result need a closed loop.
        if captured.count_ones() < 3 || !self.list.contains(&m) {
            self.list.push(m);
        }
    }
}

impl Board {
    pub fn start() -> Board {
        let rows = |from: usize, to: usize| (from..to).fold(0, |b, i| b | 1u64 << BIT[i]);
        Board { side: [rows(30, 50), rows(0, 20)], ..Board::default() }
    }

    #[inline(always)]
    pub fn occupied(&self) -> u64 {
        self.side[0] | self.side[1]
    }
    #[inline(always)]
    pub fn pieces(&self) -> u32 {
        self.occupied().count_ones()
    }

    /// The men of `side` that can jump, whoever is to move.
    #[inline(always)]
    fn jumpers(&self, side: usize) -> u64 {
        let (enemy, empty) = (self.side[side ^ 1], SQUARES & !self.occupied());
        STEPS.iter().fold(0, |b, &s| b | shift(enemy & shift(empty, -s), -s)) & self.side[side]
    }

    #[inline(always)]
    pub fn can_capture(&self, side: usize) -> bool {
        // A king next to a piece jumps like a man.
        if self.jumpers(side) != 0 {
            return true;
        }
        let (enemy, occ) = (self.side[side ^ 1], self.occupied());
        Bits(self.side[side] & self.kings).any(|sq| {
            (0..8).any(|d| {
                let over = first(d, sq, occ) & enemy;
                shift(over, STEPS[d]) & SQUARES & !occ != 0
            })
        })
    }

    /// The square of the king that may not make a quiet move, as a bit.
    #[inline(always)]
    fn tired(&self, side: usize) -> u64 {
        let w = self.wolf[side];
        if w & 3 >= KING_MOVES && self.side[side] & !self.kings != 0 { 1 << (w >> 2) } else { 0 }
    }

    #[inline(always)]
    fn man_steps(&self, side: usize) -> [u64; 2] {
        let (men, empty) = (self.side[side] & !self.kings, SQUARES & !self.occupied());
        if side == WHITE { [men >> 6 & empty, men >> 7 & empty] } else { [men << 6 & empty, men << 7 & empty] }
    }

    /// Whether the side to move could move if it had no capture.
    pub fn has_quiet(&self) -> bool {
        let s = self.stm as usize;
        let [a, b] = self.man_steps(s);
        if a | b != 0 {
            return true;
        }
        let empty = SQUARES & !self.occupied();
        let kings = self.side[s] & self.kings & !self.tired(s);
        STEPS[..4].iter().any(|&d| shift(kings, d) & empty != 0)
    }

    /// Fills `list` with the captures allowed; false if there are none.
    pub fn captures(&self, list: &mut Moves) -> bool {
        list.clear();
        let s = self.stm as usize;
        let (enemy, occ) = (self.side[s ^ 1], self.occupied());
        let mut best = 0;
        for from in Bits(self.jumpers(s) & !self.kings) {
            let occ = occ & !(1 << from);
            Captures { from: from as u8, king: false, enemy, occ, kings: self.kings, best: &mut best, list }.man(1 << from, 0);
        }
        for from in Bits(self.side[s] & self.kings) {
            let occ = occ & !(1 << from);
            Captures { from: from as u8, king: true, enemy, occ, kings: self.kings, best: &mut best, list }.king(from, 0, 8, true);
        }
        !list.is_empty()
    }

    /// Appends the quiet moves. Only right without captures.
    pub fn quiets(&self, list: &mut Moves) {
        let s = self.stm as usize;
        let back = if s == WHITE { [6, 7] } else { [-6, -7] };
        for (to, back) in self.man_steps(s).into_iter().zip(back) {
            list.extend(Bits(to).map(|to| Move { captured: 0, from: (to as i32 + back) as u8, to: to as u8, king: false }));
        }
        let occ = self.occupied();
        for from in Bits(self.side[s] & self.kings & !self.tired(s)) {
            for d in 0..4 {
                list.extend(Bits(free(d, from, occ)).map(|to| Move { captured: 0, from: from as u8, to: to as u8, king: true }));
            }
        }
    }

    pub fn moves(&self) -> Moves {
        let mut list = Vec::new();
        if !self.captures(&mut list) {
            self.quiets(&mut list);
        }
        list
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
        b.wolf[s] = 0;
        if m.king && m.captured == 0 && b.side[s] & !b.kings != 0 {
            let w = self.wolf[s];
            let made = if w != 0 && w >> 2 == m.from { w & 3 } else { 0 };
            b.wolf[s] = m.to << 2 | (made + 1).min(KING_MOVES);
        }
        let w = b.wolf[s ^ 1];
        if w != 0 && (b.side[s ^ 1] & b.kings & 1 << (w >> 2) == 0 || b.side[s ^ 1] & !b.kings == 0) {
            b.wolf[s ^ 1] = 0;
        }
        b
    }

    /// The board turned by 180 degrees with the colours swapped.
    #[must_use]
    pub fn flipped(&self) -> Board {
        let wolf = |w: u8| if w == 0 { 0 } else { (62 - (w >> 2)) << 2 | w & 3 };
        Board {
            side: [turn(self.side[1]), turn(self.side[0])],
            kings: turn(self.kings),
            wolf: [wolf(self.wolf[1]), wolf(self.wolf[0])],
            stm: self.stm ^ 1,
        }
    }

    /// Plies without a capture after which the game is drawn: with only kings
    /// left, 7 moves each for two against one and 2 for one against one.
    #[inline(always)]
    pub fn limit(&self) -> u32 {
        if self.occupied() & !self.kings != 0 {
            return u32::MAX;
        }
        match self.pieces() {
            2 => 4,
            3 => 14,
            _ => u32::MAX,
        }
    }

    #[inline(always)]
    pub fn hash(&self) -> u64 {
        let fold = |a: u64, b: u64| {
            let p = a as u128 * b as u128;
            p as u64 ^ (p >> 64) as u64
        };
        let extra = (self.wolf[0] as u64) << 1 | (self.wolf[1] as u64) << 9 | self.stm as u64;
        let a = fold(self.side[0] ^ 0x9E37_79B9_7F4A_7C15, self.side[1] ^ 0xD6E8_FEB8_6659_FD93);
        let b = fold(self.kings ^ 0xE703_7ED1_A0B4_28DB, extra.wrapping_mul(0x8EBC_6AF0_9C88_C6E3) ^ 0x5899_65CC_7537_4CC3);
        fold(a ^ b.rotate_left(23) ^ self.side[0], 0xA076_1D64_78BD_642F ^ b)
    }

    /// `W` or `B` and the 50 squares as `w`, `b`, `W`, `B` or `e`.
    pub fn from_hub(text: &str, wolf: &str) -> Option<Board> {
        let t = text.as_bytes();
        if t.len() != 51 {
            return None;
        }
        let mut b = Board { stm: match t[0] { b'W' => 0, b'B' => 1, _ => return None }, ..Board::default() };
        for (i, c) in t[1..].iter().enumerate() {
            let bit = 1u64 << BIT[i];
            match c.to_ascii_lowercase() {
                b'w' => b.side[0] |= bit,
                b'b' => b.side[1] |= bit,
                b'e' => continue,
                _ => return None,
            }
            if c.is_ascii_uppercase() {
                b.kings |= bit;
            }
        }
        // Like "W32=2 B5=1".
        for word in wolf.split_whitespace() {
            let side = match word.as_bytes()[0] { b'W' => 0, b'B' => 1, _ => return None };
            let (sq, count) = word.get(1..)?.split_once('=')?;
            let (sq, count) = (sq.parse::<usize>().ok()?, count.parse::<u8>().ok()?);
            if !(1..=50).contains(&sq) {
                return None;
            }
            if count > 0 && b.side[side] & b.kings & 1 << BIT[sq - 1] != 0 {
                b.wolf[side] = BIT[sq - 1] << 2 | count.min(KING_MOVES);
            }
        }
        // A man on its last row would be a king.
        for s in 0..2 {
            b.kings |= b.side[s] & PROMOTION[s];
        }
        Some(b)
    }

    pub fn to_hub(&self) -> String {
        let mut s = String::from(if self.stm == 0 { "W" } else { "B" });
        for bit in BIT.map(|b| 1u64 << b) {
            let c = if self.side[0] & bit != 0 { 'w' } else if self.side[1] & bit != 0 { 'b' } else { 'e' };
            s.push(if self.kings & bit != 0 { c.to_ascii_uppercase() } else { c });
        }
        s
    }

    pub fn wolf_hub(&self) -> String {
        let one = |s: usize, c: char| {
            let w = self.wolf[s];
            if w == 0 { String::new() } else { format!("{c}{}={} ", DENSE[w as usize >> 2] + 1, w & 3) }
        };
        (one(0, 'W') + &one(1, 'B')).trim_end().into()
    }

    /// `W:W31,K32,35-38:B1-12`, with ranges as in the book file.
    pub fn from_fen(fen: &str) -> Option<Board> {
        let mut parts = fen.trim().split(':');
        let mut b = Board { stm: match parts.next()? { "W" => 0, "B" => 1, _ => return None }, ..Board::default() };
        for part in parts {
            let side = match part.chars().next()? { 'W' => 0, 'B' => 1, _ => return None };
            for word in part[1..].split(',').filter(|w| !w.is_empty()) {
                let king = word.starts_with('K');
                let word = word.trim_start_matches('K');
                let (from, to) = word.split_once('-').unwrap_or((word, word));
                for sq in from.parse::<usize>().ok()?..=to.parse::<usize>().ok()? {
                    let bit = 1u64 << BIT.get(sq.wrapping_sub(1))?;
                    b.side[side] |= bit;
                    if king {
                        b.kings |= bit;
                    }
                }
            }
        }
        Some(b)
    }

    /// The legal move with this notation; captured pieces may be left out if
    /// that is clear enough.
    pub fn find(&self, text: &str) -> Option<Move> {
        let numbers: Vec<usize> = text.split(['-', 'x']).map(|n| n.parse().ok()).collect::<Option<_>>()?;
        let [from, to, taken @ ..] = &numbers[..] else { return None };
        let bit = |n: &usize| BIT.get(n.wrapping_sub(1)).copied();
        let (from, to) = (bit(from)?, bit(to)?);
        let taken = taken.iter().map(bit).try_fold(0u64, |set, b| Some(set | 1 << b?))?;
        let list = self.moves();
        let ends = |m: &&Move| m.from == from && m.to == to;
        list.iter().filter(ends).find(|m| taken == 0 || m.captured == taken).copied()
    }

    pub fn perft(&self, depth: u32) -> u64 {
        let list = self.moves();
        if depth <= 1 { list.len() as u64 } else { list.iter().map(|&m| self.make(m).perft(depth - 1)).sum() }
    }
}
