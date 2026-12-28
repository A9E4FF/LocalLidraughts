//! Board, rules and notation of Frisian draughts.
//!
//! The board has `2 * HALF` rows and columns; a feature (`b8`, `b12`, `b14`)
//! chooses it, without one it is 10x10. It is a set of bits with `2 * HALF + 3`
//! bits for every two rows: the squares of a row, a gap, the squares of the next
//! row, two gaps. Then every direction is one shift and nothing wraps round the
//! edge: `HALF + 1` and `HALF + 2` along the diagonals, 1 along a row and
//! `2 * HALF + 3` along a file. Bit 0 is square 1; White moves towards it.

#[cfg(feature = "b8")]
mod size {
    pub type Set = u64;
    pub const HALF: usize = 4;
    pub const NAME: &str = "Frisian 8x8";
    pub const VARIANT: &str = "frisian8";
    /// Points for a man more, measured with `tools/man.py`.
    pub const MAN: f64 = 470.0;
    pub const MAGIC: &[u8; 8] = b"FR08NN01";
}
#[cfg(not(any(feature = "b8", feature = "b12", feature = "b14", feature = "mixed")))]
mod size {
    pub type Set = u64;
    pub const HALF: usize = 5;
    pub const NAME: &str = "Frisian";
    pub const VARIANT: &str = "frisian";
    /// Points for a man more, measured with `tools/man.py`.
    pub const MAN: f64 = 120.0;
    pub const MAGIC: &[u8; 8] = b"FRNN0001";
}
#[cfg(feature = "mixed")]
mod size {
    pub type Set = u64;
    pub const HALF: usize = 5;
    pub const NAME: &str = "Frisian vs International";
    pub const VARIANT: &str = "versusw";
    /// Points for a man more, measured with `tools/man.py`.
    pub const MAN: f64 = 120.0;
    pub const MAGIC: &[u8; 8] = b"FRVSNN01";
}
#[cfg(feature = "b12")]
mod size {
    pub type Set = u128;
    pub const HALF: usize = 6;
    pub const NAME: &str = "Frisian 12x12";
    pub const VARIANT: &str = "frisian12";
    /// Points for a man more, measured with `tools/man.py`.
    pub const MAN: f64 = 105.0;
    pub const MAGIC: &[u8; 8] = b"FR12NN01";
}
#[cfg(feature = "b14")]
mod size {
    pub type Set = u128;
    pub const HALF: usize = 7;
    pub const NAME: &str = "Frisian 14x14";
    pub const VARIANT: &str = "frisian14";
    /// Points for a man more, measured with `tools/man.py`.
    pub const MAN: f64 = 50.0;
    pub const MAGIC: &[u8; 8] = b"FR14NN01";
}
pub use size::*;

/// One side plays by the Frisian rules and the other by the international ones.
pub const MIXED: bool = cfg!(feature = "mixed");
/// Which side is the Frisian one in new positions, set by the `variant` parameter.
pub static FRISIAN_SIDE: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);
/// The men the Frisian side starts without, as squares of Black (mirrored for White). Also `VERSUS_REMOVED` in core/rules.ts.
pub const REMOVED: [usize; 4] = [16, 17, 19, 20];
/// Half-moves of kings without a capture after which a mixed game is drawn.
pub const QUIET_LIMIT: u32 = 50;

/// Squares of the board, men of a side at the start, bits of a set.
pub const COUNT: usize = 2 * HALF * HALF;
pub const MEN: usize = HALF * (HALF - 1);
pub const SPAN: usize = Set::BITS as usize;
const PAIR: usize = 2 * HALF + 3;
/// The highest bit in use.
pub const TOP: usize = PAIR * (HALF - 1) + 2 * HALF;
/// Plies after which a game between engines ends as a draw.
pub const LONGEST: usize = 10 * HALF * HALF + 50;

pub const SQUARES: Set = {
    let (mut s, mut i) = (0, 0);
    while i < COUNT {
        s |= (1 as Set) << BIT[i];
        i += 1;
    }
    s
};
/// Where White's men become kings, and Black's.
pub const PROMOTION: [Set; 2] = [(1 << HALF) - 1, ((1 << HALF) - 1) << (TOP + 1 - HALF)];
pub const WHITE: usize = 0;
pub const BLACK: usize = 1;
/// A king of a side that still has men makes at most this many quiet moves in a row.
pub const KING_MOVES: u8 = 3;

/// The diagonals come first: quiet moves of kings use only these.
const LEFT: i32 = HALF as i32 + 1;
const RIGHT: i32 = HALF as i32 + 2;
const STEPS: [i32; 8] = [LEFT, RIGHT, -LEFT, -RIGHT, 1, PAIR as i32, -1, -(PAIR as i32)];

const fn dense_to_bit() -> [u8; COUNT] {
    let mut t = [0; COUNT];
    let mut i = 0;
    while i < COUNT {
        let (row, at) = (i / HALF, i % HALF);
        t[i] = (row / 2 * PAIR + row % 2 * (HALF + 1) + at) as u8;
        i += 1;
    }
    t
}
/// Bit of a square by its number less one.
pub const BIT: [u8; COUNT] = dense_to_bit();
/// The inverse of `BIT`; 255 for gaps.
pub const DENSE: [u8; SPAN] = {
    let mut t = [255; SPAN];
    let mut i = 0;
    while i < COUNT {
        t[BIT[i] as usize] = i as u8;
        i += 1;
    }
    t
};

static RAY: [[Set; SPAN]; 8] = {
    let mut t = [[0; SPAN]; 8];
    let mut d = 0;
    while d < 8 {
        let mut i = 0;
        while i < COUNT {
            let from = BIT[i] as usize;
            let mut at = from as i32 + STEPS[d];
            while at >= 0 && at <= TOP as i32 && SQUARES >> at & 1 != 0 {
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
fn shift(b: Set, step: i32) -> Set {
    if step > 0 { b << step } else { b >> -step }
}

#[inline(always)]
pub fn turn(b: Set) -> Set {
    b.reverse_bits() >> (SPAN - 1 - TOP)
}

/// Runs through the numbers of the bits of a set.
pub struct Bits(pub Set);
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
fn first(d: usize, sq: usize, occ: Set) -> Set {
    let hit = RAY[d][sq] & occ;
    if STEPS[d] > 0 { hit & hit.wrapping_neg() } else if hit == 0 { 0 } else { 1 << (SPAN as u32 - 1 - hit.leading_zeros()) }
}

/// The empty squares from `sq` on in direction `d`.
#[inline(always)]
fn free(d: usize, sq: usize, occ: Set) -> Set {
    let hit = first(d, sq, occ);
    if hit == 0 { RAY[d][sq] } else { RAY[d][sq] & !RAY[d][hit.trailing_zeros() as usize] & !hit }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Move {
    pub captured: Set,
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
        self.from as usize * SPAN + self.to as usize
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
    pub side: [Set; 2],
    pub kings: Set,
    /// For each side the king that made its last moves and how many it has made
    /// in a row: `square << 2 | count`, or 0.
    pub wolf: [u16; 2],
    pub stm: u8,
    /// With `MIXED`, the side that plays by the Frisian rules; else 0 and unused.
    pub frisian: u8,
}

/// Captured pieces are worth this much; a king counts a little less than two men.
fn worth(captured: Set, kings: Set) -> u32 {
    let k = (captured & kings).count_ones();
    (captured.count_ones() - k) * 200 + k * 398
}

/// More places than this in the captures of one piece are not looked at. Only kings among
/// many scattered pieces on a large board get there; the best capture found counts then.
const WAYS: usize = 30_000;

/// A set of squares with captured pieces, emptied without cost while nothing is in it.
#[derive(Default)]
struct Seen(std::collections::HashSet<(u16, Set), std::hash::BuildHasherDefault<Mix>>);
impl Seen {
    /// Whether this way ends here, as another one has been there. `but` is the direction
    /// that is not looked at from there, 8 for none.
    #[inline(always)]
    fn again(&mut self, at: usize, captured: Set, but: usize) -> bool {
        captured.count_ones() > 3 && self.look(at as u16, captured, but as u16)
    }
    fn look(&mut self, at: u16, captured: Set, but: u16) -> bool {
        self.0.len() > WAYS || but < 8 && self.0.contains(&(8 << 8 | at, captured)) || !self.0.insert((but << 8 | at, captured))
    }
    #[inline(always)]
    fn clear(&mut self) {
        if !self.0.is_empty() {
            self.0.clear();
        }
    }
}

#[derive(Default)]
struct Mix(u64);
impl std::hash::Hasher for Mix {
    fn write(&mut self, bytes: &[u8]) {
        bytes.iter().for_each(|b| self.write_u64(*b as u64));
    }
    fn write_u16(&mut self, n: u16) {
        self.write_u64(n as u64);
    }
    fn write_u64(&mut self, n: u64) {
        self.0 = (self.0 ^ n).wrapping_mul(0x9E37_79B9_7F4A_7C15);
        self.0 ^= self.0 >> 32;
    }
    fn write_u128(&mut self, n: u128) {
        self.write_u64(n as u64);
        self.write_u64((n >> 64) as u64);
    }
    fn finish(&self) -> u64 {
        self.0
    }
}

struct Captures<'a> {
    from: u8,
    king: bool,
    enemy: Set,
    /// Without the capturing piece. Captured pieces stay until the end.
    occ: Set,
    kings: Set,
    /// Squares reached in a long capture, with what was taken: other ways to the same
    /// lead to the same ends. On large boards there can be millions of ways.
    seen: &'a mut Seen,
    best: &'a mut u32,
    list: &'a mut Moves,
    /// Frisian captures (eight directions, by value) or international ones (four, the most pieces).
    frisian: bool,
}

impl Captures<'_> {
    fn man(&mut self, at: Set, captured: Set) {
        if self.seen.again(at.trailing_zeros() as usize, captured, 8) {
            return;
        }
        let (targets, empty) = (self.enemy & !captured, SQUARES & !self.occ);
        let mut stopped = true;
        for &step in &STEPS[..if self.frisian { 8 } else { 4 }] {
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
    fn king(&mut self, at: usize, captured: Set, came: usize, again: bool) {
        if self.seen.again(at, captured, if again { 8 } else { came }) {
            return;
        }
        let mut stopped = true;
        for d in 0..if self.frisian { 8 } else { 4 } {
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
            let near = if STEPS[d] > 0 { lands.trailing_zeros() } else { SPAN as u32 - 1 - lands.leading_zeros() } as usize;
            for sq in Bits(lands) {
                self.king(sq, captured | over, d, sq == near);
            }
        }
        if stopped && captured != 0 {
            self.emit(at, captured);
        }
    }

    fn emit(&mut self, to: usize, captured: Set) {
        let value = if self.frisian { worth(captured, self.kings) + self.king as u32 } else { captured.count_ones() };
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
    /// Whether `side` moves and captures by the Frisian rules.
    #[inline(always)]
    pub fn is_frisian(&self, side: usize) -> bool {
        !MIXED || side == self.frisian as usize
    }
    #[inline(always)]
    fn directions(&self, side: usize) -> usize {
        if self.is_frisian(side) { 8 } else { 4 }
    }

    pub fn start() -> Board {
        Board::start_for(FRISIAN_SIDE.load(std::sync::atomic::Ordering::Relaxed))
    }

    /// The start with `frisian` as the Frisian side; without `MIXED` the usual one.
    pub fn start_for(frisian: u8) -> Board {
        let rows = |from: usize, to: usize| (from..to).fold(0, |b, i| b | (1 as Set) << BIT[i]);
        let mut b = Board { side: [rows(COUNT - MEN, COUNT), rows(0, MEN)], ..Board::default() };
        if MIXED {
            b.frisian = frisian;
            for n in REMOVED {
                let i = if b.frisian == 1 { n - 1 } else { COUNT - n };
                b.side[b.frisian as usize] &= !(1 << BIT[i]);
            }
        }
        b
    }

    #[inline(always)]
    pub fn occupied(&self) -> Set {
        self.side[0] | self.side[1]
    }
    #[inline(always)]
    pub fn pieces(&self) -> u32 {
        self.occupied().count_ones()
    }

    /// The men of `side` that can jump, whoever is to move.
    #[inline(always)]
    fn jumpers(&self, side: usize) -> Set {
        let (enemy, empty) = (self.side[side ^ 1], SQUARES & !self.occupied());
        STEPS[..self.directions(side)].iter().fold(0, |b, &s| b | shift(enemy & shift(empty, -s), -s)) & self.side[side]
    }

    #[inline(always)]
    pub fn can_capture(&self, side: usize) -> bool {
        // A king next to a piece jumps like a man.
        if self.jumpers(side) != 0 {
            return true;
        }
        let (enemy, occ) = (self.side[side ^ 1], self.occupied());
        Bits(self.side[side] & self.kings).any(|sq| {
            (0..self.directions(side)).any(|d| {
                let over = first(d, sq, occ) & enemy;
                shift(over, STEPS[d]) & SQUARES & !occ != 0
            })
        })
    }

    /// The square of the king that may not make a quiet move, as a bit.
    #[inline(always)]
    fn tired(&self, side: usize) -> Set {
        let w = self.wolf[side];
        if self.is_frisian(side) && w & 3 >= KING_MOVES as u16 && self.side[side] & !self.kings != 0 { 1 << (w >> 2) } else { 0 }
    }

    #[inline(always)]
    fn man_steps(&self, side: usize) -> [Set; 2] {
        let (men, empty) = (self.side[side] & !self.kings, SQUARES & !self.occupied());
        if side == WHITE { [men >> LEFT & empty, men >> RIGHT & empty] } else { [men << LEFT & empty, men << RIGHT & empty] }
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
        let mut seen = Seen::default();
        for from in Bits(self.jumpers(s) & !self.kings) {
            let occ = occ & !(1 << from);
            seen.clear();
            Captures { from: from as u8, king: false, enemy, occ, kings: self.kings, seen: &mut seen, best: &mut best, list, frisian: self.is_frisian(s) }.man(1 << from, 0);
        }
        for from in Bits(self.side[s] & self.kings) {
            let occ = occ & !(1 << from);
            seen.clear();
            Captures { from: from as u8, king: true, enemy, occ, kings: self.kings, seen: &mut seen, best: &mut best, list, frisian: self.is_frisian(s) }.king(from, 0, 8, true);
        }
        !list.is_empty()
    }

    /// Appends the quiet moves. Only right without captures.
    pub fn quiets(&self, list: &mut Moves) {
        let s = self.stm as usize;
        let back = if s == WHITE { [LEFT, RIGHT] } else { [-LEFT, -RIGHT] };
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
        let (from, to) = ((1 as Set) << m.from, (1 as Set) << m.to);
        let mut b = *self;
        b.side[s] = b.side[s] & !from | to;
        b.side[s ^ 1] &= !m.captured;
        b.kings &= !m.captured & !from;
        if m.king || to & PROMOTION[s] != 0 {
            b.kings |= to;
        }
        b.stm ^= 1;
        b.wolf[s] = 0;
        if self.is_frisian(s) && m.king && m.captured == 0 && b.side[s] & !b.kings != 0 {
            let w = self.wolf[s];
            let made = if w != 0 && w >> 2 == m.from as u16 { w & 3 } else { 0 };
            b.wolf[s] = (m.to as u16) << 2 | (made + 1).min(KING_MOVES as u16);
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
        let wolf = |w: u16| if w == 0 { 0 } else { (TOP as u16 - (w >> 2)) << 2 | w & 3 };
        Board {
            side: [turn(self.side[1]), turn(self.side[0])],
            kings: turn(self.kings),
            wolf: [wolf(self.wolf[1]), wolf(self.wolf[0])],
            stm: self.stm ^ 1,
            frisian: if MIXED { self.frisian ^ 1 } else { 0 },
        }
    }

    /// Plies without a capture after which the game is drawn: with only kings
    /// left, 7 moves each for two against one and 2 for one against one.
    #[inline(always)]
    pub fn limit(&self) -> u32 {
        if MIXED {
            return QUIET_LIMIT;
        }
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
        #[allow(clippy::unnecessary_cast)]
        let short = |s: Set| if SPAN == 64 { s as u64 } else { s as u64 ^ ((s as u128 >> 64) as u64).wrapping_mul(0x9FB2_1C65_1E98_DF25).rotate_left(32) };
        let fold = |a: u64, b: u64| {
            let p = a as u128 * b as u128;
            p as u64 ^ (p >> 64) as u64
        };
        let extra = (self.wolf[0] as u64) << 1 | (self.wolf[1] as u64) << 17 | self.stm as u64 | (self.frisian as u64) << 40;
        let a = fold(short(self.side[0]) ^ 0x9E37_79B9_7F4A_7C15, short(self.side[1]) ^ 0xD6E8_FEB8_6659_FD93);
        let b = fold(short(self.kings) ^ 0xE703_7ED1_A0B4_28DB, extra.wrapping_mul(0x8EBC_6AF0_9C88_C6E3) ^ 0x5899_65CC_7537_4CC3);
        fold(a ^ b.rotate_left(23) ^ short(self.side[0]), 0xA076_1D64_78BD_642F ^ b)
    }

    /// `W` or `B` and the squares as `w`, `b`, `W`, `B` or `e`.
    pub fn from_hub(text: &str, wolf: &str) -> Option<Board> {
        let t = text.as_bytes();
        if t.len() != COUNT + 1 {
            return None;
        }
        let mut b = Board { stm: match t[0] { b'W' => 0, b'B' => 1, _ => return None }, ..Board::default() };
        if MIXED {
            b.frisian = FRISIAN_SIDE.load(std::sync::atomic::Ordering::Relaxed);
        }
        for (i, c) in t[1..].iter().enumerate() {
            let bit = (1 as Set) << BIT[i];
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
            if !(1..=COUNT).contains(&sq) {
                return None;
            }
            if count > 0 && b.side[side] & b.kings & 1 << BIT[sq - 1] != 0 {
                b.wolf[side] = (BIT[sq - 1] as u16) << 2 | count.min(KING_MOVES) as u16;
            }
        }
        // A man on its last row would be a king.
        for s in 0..2 {
            b.kings |= b.side[s] & PROMOTION[s];
        }
        // The sums of the network have room for the pieces of the start.
        (b.pieces() as usize <= 2 * MEN).then_some(b)
    }

    pub fn to_hub(&self) -> String {
        let mut s = String::from(if self.stm == 0 { "W" } else { "B" });
        for bit in BIT.map(|b| (1 as Set) << b) {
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

    /// The legal move with this notation; captured pieces may be left out if
    /// that is clear enough.
    pub fn find(&self, text: &str) -> Option<Move> {
        let numbers: Vec<usize> = text.split(['-', 'x']).map(|n| n.parse().ok()).collect::<Option<_>>()?;
        let [from, to, taken @ ..] = &numbers[..] else { return None };
        let bit = |n: &usize| BIT.get(n.wrapping_sub(1)).copied();
        let (from, to) = (bit(from)?, bit(to)?);
        let taken = taken.iter().map(bit).try_fold(0 as Set, |set, b| Some(set | 1 << b?))?;
        let list = self.moves();
        let ends = |m: &&Move| m.from == from && m.to == to;
        list.iter().filter(ends).find(|m| taken == 0 || m.captured == taken).copied()
    }

    pub fn perft(&self, depth: u32) -> u64 {
        let list = self.moves();
        if depth <= 1 { list.len() as u64 } else { list.iter().map(|&m| self.make(m).perft(depth - 1)).sum() }
    }
}
