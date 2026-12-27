//! Board and rules of Altai draughts (shatra) on 62 fields: the fortress of
//! Black (1-9), its gate (10), six rows of seven (11-52), White's gate (53) and
//! fortress (54-62). Bit 0 is field 1; White moves towards it. The rules are
//! those of the app (`core/altai.ts`), which `positions` compares.

use crate::common::{self, Bits, Captures, Move, Moves, nearest};

pub const NAME: &str = "Altai";
pub const VARIANT: &str = "altai";
/// Points for a score of 1.00: what one shatra more is worth to the network (`tools/man.py` measures it).
/// The app needs the same number for its winning chances (`winK` in `core/judge.ts`).
pub const MAN: f64 = 30.0;
/// Shatra, batyr and biy.
pub const KINDS: usize = 3;
/// The first bytes of a network for this game.
pub const MAGIC: &[u8; 8] = b"ALNN0001";
pub const MOST_PIECES: u32 = 48;
pub const FIELDS: u64 = (1 << 62) - 1;
/// Bit of the biy's set that says that its first jump is still to come.
const JUMP: u64 = 1 << 62;
const NOWHERE: u8 = 255;

const fn range(from: u32, to: u32) -> u64 {
    ((1 << (to - from + 1)) - 1) << (from - 1)
}
const FORTRESS: [u64; 2] = [range(54, 62), range(1, 9)];
const GATE: [usize; 2] = [52, 9];
const GATES: u64 = 1 << 9 | 1 << 52;
/// Its own gate and fortress.
const HOME: [u64; 2] = [FORTRESS[0] | 1 << 52, FORTRESS[1] | 1 << 9];
const HALF: [u64; 2] = [range(32, 52), range(11, 31)];
const CROWN: [u64; 2] = [range(1, 3), range(60, 62)];
/// The six full rows, and their first and last columns.
const MAIN: u64 = range(11, 52);
const COLUMN: u64 = {
    let (mut t, mut r) = (0, 0);
    while r < 6 {
        t |= 1 << (10 + 7 * r);
        r += 1;
    }
    t
};

const fn place(sq: usize) -> (i32, i32) {
    let s = sq as i32;
    if s < 9 { (s / 3, 2 + s % 3) } else if s == 9 { (3, 3) } else if s < 52 { (4 + (s - 10) / 7, (s - 10) % 7) } else if s == 52 { (10, 3) } else { (11 + (s - 53) / 3, 2 + (s - 53) % 3) }
}
const fn field(r: i32, c: i32) -> i32 {
    if r < 0 || r > 13 {
        -1
    } else if r < 3 || r > 10 {
        if c < 2 || c > 4 { -1 } else if r < 3 { r * 3 + c - 2 } else { 53 + (r - 11) * 3 + c - 2 }
    } else if r == 3 || r == 10 {
        if c == 3 { if r == 3 { 9 } else { 52 } } else { -1 }
    } else if c < 0 || c > 6 {
        -1
    } else {
        10 + (r - 4) * 7 + c
    }
}

static RAY: [[u64; 64]; 8] = {
    let (dr, dc) = ([-1, -1, -1, 0, 1, 1, 1, 0], [0, 1, -1, -1, 0, -1, 1, 1]);
    let mut t = [[0; 64]; 8];
    let mut d = 0;
    while d < 8 {
        let mut from = 0;
        while from < 62 {
            let (mut r, mut c) = place(from);
            r += dr[d];
            c += dc[d];
            while field(r, c) >= 0 {
                t[d][from] |= 1 << field(r, c);
                r += dr[d];
                c += dc[d];
            }
            from += 1;
        }
        d += 1;
    }
    t
};
/// One step, as a bit or 0.
static NEXT: [[u64; 64]; 8] = {
    let mut t = [[0; 64]; 8];
    let mut d = 0;
    while d < 8 {
        let mut i = 0;
        while i < 62 {
            let ray = RAY[d][i];
            t[d][i] = if ray == 0 { 0 } else if d >= 4 { ray & ray.wrapping_neg() } else { 1 << (63 - ray.leading_zeros()) };
            i += 1;
        }
        d += 1;
    }
    t
};
/// The fields next to one, and those a shatra of each side may step to.
static AROUND: [u64; 64] = {
    let mut t = [0; 64];
    let mut i = 0;
    while i < 62 {
        let mut d = 0;
        while d < 8 {
            t[i] |= NEXT[d][i];
            d += 1;
        }
        i += 1;
    }
    t
};
static STEPS: [[u64; 64]; 2] = {
    let mut t = [[0; 64]; 2];
    let mut i = 0;
    while i < 62 {
        t[0][i] = NEXT[0][i] | NEXT[1][i] | NEXT[2][i] | NEXT[3][i] | NEXT[7][i];
        t[1][i] = NEXT[4][i] | NEXT[5][i] | NEXT[6][i] | NEXT[3][i] | NEXT[7][i];
        i += 1;
    }
    t
};
/// At both ends: the fields from which a jump leaves the six full rows, goes
/// into them or stays outside, and those that are jumped over then.
static ENDS: [(u64, u64); 2] = {
    let mut t = [(0, 0); 2];
    let mut i = 0;
    while i < 62 {
        let mut d = 0;
        while d < 8 {
            let over = NEXT[d][i];
            if over != 0 {
                let o = over.trailing_zeros() as usize;
                let land = NEXT[d][o];
                if land != 0 && (1 << i | over | land) & !MAIN != 0 {
                    let end = (o > 30) as usize;
                    t[end].0 |= 1 << i | land;
                    t[end].1 |= over;
                }
            }
            d += 1;
        }
        i += 1;
    }
    t
};

/// One step inside the six full rows.
#[inline(always)]
fn shift(b: u64, d: usize) -> u64 {
    const LAST: u64 = COLUMN << 6;
    let b = b & MAIN;
    MAIN & match d {
        0 => b >> 7,
        1 => (b & !LAST) >> 6,
        2 => (b & !COLUMN) >> 8,
        3 => (b & !COLUMN) >> 1,
        4 => b << 7,
        5 => (b & !COLUMN) << 6,
        6 => (b & !LAST) << 8,
        _ => (b & !LAST) << 1,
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

#[inline(always)]
pub const fn turned(sq: usize) -> usize {
    if sq < 62 { 61 - sq } else { sq }
}
pub const fn mirrored(sq: usize) -> usize {
    if sq >= 62 {
        return sq;
    }
    let (r, c) = place(sq);
    field(r, 6 - c) as usize
}
#[inline(always)]
fn turn(b: u64) -> u64 {
    (b & FIELDS).reverse_bits() >> 2
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Board {
    /// All pieces of a side, also its biy.
    pub side: [u64; 2],
    /// The batyrs.
    pub kings: u64,
    /// Field of each biy, 255 when it has been taken.
    pub biy: [u8; 2],
    /// The biy has not moved yet.
    pub jump: [bool; 2],
    /// The shatra that has just gone sideways and the field it came from.
    pub back: [[u8; 2]; 2],
    pub stm: u8,
}

impl Default for Board {
    fn default() -> Board {
        Board { side: [0; 2], kings: 0, biy: [NOWHERE; 2], jump: [true; 2], back: [[NOWHERE; 2]; 2], stm: 0 }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Piece {
    Shatra,
    Batyr,
    Biy,
}

struct Search<'a> {
    from: u8,
    was_king: bool,
    side: usize,
    enemy: u64,
    /// The enemy's biy: taking it ends the game.
    goal: u64,
    /// Without the capturing piece. Captured pieces stay until the end.
    occ: u64,
    reserve: bool,
    list: &'a mut Moves,
    first: usize,
}

impl Search<'_> {
    fn go(&mut self, at: usize, piece: Piece, captured: u64, crown: bool) {
        let mut stopped = true;
        let home = HOME[self.side];
        for d in 0..8 {
            let over = if piece == Piece::Batyr { first(d, at, self.occ) } else { NEXT[d][at] } & self.enemy & !captured;
            if over == 0 {
                continue;
            }
            let o = over.trailing_zeros() as usize;
            let mut lands = if piece == Piece::Batyr { free(d, o, self.occ) } else { NEXT[d][o] & !self.occ };
            // Nobody goes home while there is a reserve, a shatra never does.
            if if piece == Piece::Shatra { home >> at & 1 == 0 } else { self.reserve } {
                lands &= !home;
            }
            for land in Bits(lands) {
                stopped = false;
                if over == self.goal {
                    self.emit(land, captured | over, crown);
                } else if piece == Piece::Shatra && CROWN[self.side] >> land & 1 != 0 {
                    self.go(land, Piece::Batyr, captured | over, true);
                } else {
                    self.go(land, piece, captured | over, crown);
                }
            }
        }
        if captured != 0 && (stopped || GATES >> at & 1 != 0) {
            self.emit(at, captured, crown);
        }
    }

    fn emit(&mut self, to: usize, captured: u64, crown: bool) {
        // The usual crowning at the end needs no mark.
        let crown = crown && CROWN[self.side] >> to & 1 == 0;
        let m = Move { captured, from: self.from, to: to as u8, king: self.was_king, crown };
        if captured.is_power_of_two() || !self.list[self.first..].contains(&m) {
            self.list.push(m);
        }
    }
}

impl Board {
    pub fn start() -> Board {
        Board { side: [range(39, 62), range(1, 24)], biy: [52, 9], ..Board::default() }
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
    fn biy_bit(&self, s: usize) -> u64 {
        if self.biy[s] == NOWHERE { 0 } else { 1 << self.biy[s] }
    }
    #[inline(always)]
    fn shatras(&self, s: usize) -> u64 {
        self.side[s] & !self.kings & !self.biy_bit(s)
    }

    #[inline(always)]
    pub fn inputs(&self) -> [u64; 2 * KINDS] {
        let biy = |s: usize| {
            let b = self.biy_bit(s);
            // The jump counts only while the biy stands on its gate, where it always does.
            if self.jump[s] && b == 1 << GATE[s] { b | JUMP } else { b }
        };
        [self.shatras(0), self.side[0] & self.kings, biy(0), self.shatras(1), self.side[1] & self.kings, biy(1)]
    }

    /// The pieces of a side next to an enemy with a free field behind it.
    #[inline(always)]
    fn jumpers(&self, side: usize) -> u64 {
        let (own, enemy, empty) = (self.side[side], self.side[side ^ 1], FIELDS & !self.occupied());
        let mut found = (0..8).fold(0, |b, d| b | shift(enemy & shift(empty, d ^ 4), d ^ 4)) & own;
        for (near, over) in &ENDS {
            if own & near == 0 || empty & near == 0 {
                continue;
            }
            for o in Bits(enemy & over) {
                for d in 0..8 {
                    if NEXT[d][o] & empty != 0 {
                        found |= NEXT[d ^ 4][o] & own;
                    }
                }
            }
        }
        found
    }

    /// Whether a side could capture if it were to move. Now and then the
    /// capture would lead home, where it is not allowed.
    #[inline(always)]
    pub fn can_capture(&self, side: usize) -> bool {
        if self.jumpers(side) != 0 {
            return true;
        }
        let (enemy, occ) = (self.side[side ^ 1], self.occupied());
        Bits(self.side[side] & self.kings).any(|sq| {
            (0..8).any(|d| {
                let over = first(d, sq, occ) & enemy;
                over != 0 && NEXT[d][over.trailing_zeros() as usize] & !occ != 0
            })
        })
    }

    /// Whether the biy of the side to move could be taken with the first jump.
    #[inline(always)]
    pub fn in_check(&self) -> bool {
        let s = self.stm as usize;
        if self.biy[s] == NOWHERE {
            return false;
        }
        let (at, enemy, occ) = (self.biy[s] as usize, self.side[s ^ 1], self.occupied());
        (0..8).any(|d| NEXT[d ^ 4][at] & !occ != 0 && (NEXT[d][at] & enemy != 0 || first(d, at, occ) & enemy & self.kings != 0))
    }

    pub fn has_quiet(&self) -> bool {
        let s = self.stm as usize;
        if self.biy[s] == NOWHERE {
            return false;
        }
        let empty = FIELDS & !self.occupied();
        if AROUND[self.biy[s] as usize] & empty & !HOME[s] != 0 {
            return true;
        }
        let mut list = Vec::new();
        self.quiets_of(&mut list, false);
        !list.is_empty()
    }

    /// Fills `list` with the captures.
    pub fn captures(&self, list: &mut Moves) -> Captures {
        list.clear();
        let s = self.stm as usize;
        if self.biy[s] == NOWHERE {
            return Captures::None;
        }
        let kings = self.side[s] & self.kings;
        let candidates = self.jumpers(s) | kings;
        if candidates == 0 {
            return Captures::None;
        }
        let (enemy, occ, goal) = (self.side[s ^ 1], self.occupied(), self.biy_bit(s ^ 1));
        let reserve = self.shatras(s) & FORTRESS[s] != 0;
        let mut forced = false;
        for from in Bits(candidates) {
            let was_king = kings >> from & 1 != 0;
            let piece = if was_king { Piece::Batyr } else if from == self.biy[s] as usize { Piece::Biy } else { Piece::Shatra };
            let first = list.len();
            Search { from: from as u8, was_king, side: s, enemy, goal, occ: occ & !(1 << from), reserve, list, first }.go(from, piece, 0, false);
            forced |= list.len() > first && piece != Piece::Biy && GATES >> from & 1 == 0;
        }
        if list.is_empty() { Captures::None } else if forced { Captures::Forced } else { Captures::Optional }
    }

    /// Appends the moves without a capture. `list` holds the captures, if any.
    pub fn quiets(&self, list: &mut Moves) {
        // A biy that does not capture has to move itself.
        let biy = self.biy[self.stm as usize];
        self.quiets_of(list, list.iter().any(|m| m.from == biy))
    }

    fn quiets_of(&self, list: &mut Moves, only_biy: bool) {
        let s = self.stm as usize;
        if self.biy[s] == NOWHERE {
            return;
        }
        let (occ, shatras) = (self.occupied(), self.shatras(s));
        let empty = FIELDS & !occ;
        let reserve = shatras & FORTRESS[s];
        let home = if reserve != 0 { HOME[s] } else { 0 };
        let mut add = |from: usize, to: u64, king: bool| list.extend(Bits(to & empty).map(|to| Move { captured: 0, from: from as u8, to: to as u8, king, crown: false }));
        // From the other fortress every piece may also jump out.
        let out = |from: usize| if FORTRESS[s ^ 1] >> from & 1 != 0 { HALF[s ^ 1] } else { 0 };
        let biy = self.biy[s] as usize;
        let jump = if self.jump[s] && biy == GATE[s] { HALF[s] } else { 0 };
        add(biy, AROUND[biy] & !home | jump | out(biy), false);
        if only_biy {
            return;
        }
        for from in Bits(shatras & !FORTRESS[s]) {
            let back = if self.back[s][0] as usize == from { 1u64 << self.back[s][1] } else { 0 };
            // Only the step is forbidden, but a jump never goes to a neighbour.
            add(from, STEPS[s][from] & !back | out(from), false);
        }
        if reserve != 0 {
            let next = if s == 0 { reserve.trailing_zeros() } else { 63 - reserve.leading_zeros() } as usize;
            add(next, HALF[s], false);
        }
        for from in Bits(self.side[s] & self.kings) {
            let mut to = out(from);
            for d in 0..8 {
                // Home stops a batyr as a piece would.
                to |= free(d, from, occ | home) & !home;
            }
            add(from, to, true);
        }
    }

    #[inline(always)]
    pub fn capture_order(&self, m: Move) -> i32 {
        let s = self.stm as usize;
        if m.captured & self.biy_bit(s ^ 1) != 0 {
            return 1 << 10;
        }
        (m.captured.count_ones() + 3 * (m.captured & self.kings).count_ones() + 3 * m.crown as u32) as i32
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
        b.back[s] = [NOWHERE; 2];
        if m.captured & self.biy_bit(s ^ 1) != 0 {
            b.biy[s ^ 1] = NOWHERE;
        }
        if m.from == self.biy[s] {
            b.biy[s] = m.to;
            b.jump[s] = false;
        } else {
            if m.king || m.crown || to & CROWN[s] != 0 {
                b.kings |= to;
            }
            if !m.king && m.captured == 0 && (NEXT[3][m.from as usize] | NEXT[7][m.from as usize]) & to != 0 {
                b.back[s] = [m.to, m.from];
            }
        }
        b.stm ^= 1;
        b
    }

    #[must_use]
    pub fn flipped(&self) -> Board {
        let f = |f: u8| if f == NOWHERE { f } else { 61 - f };
        Board {
            side: [turn(self.side[1]), turn(self.side[0])],
            kings: turn(self.kings),
            biy: [f(self.biy[1]), f(self.biy[0])],
            jump: [self.jump[1], self.jump[0]],
            back: [self.back[1].map(f), self.back[0].map(f)],
            stm: self.stm ^ 1,
        }
    }

    /// Plies without a capture so far.
    #[inline(always)]
    pub fn clock_after(m: Move, clock: u32) -> u32 {
        if m.is_capture() { 0 } else { clock + 1 }
    }
    /// At this clock the game is drawn; with two biys alone it is at once.
    #[inline(always)]
    pub fn limit(&self) -> u32 {
        if self.pieces() == 2 && self.biy[0] != NOWHERE && self.biy[1] != NOWHERE { 0 } else { 52 }
    }

    #[inline(always)]
    pub fn hash(&self) -> u64 {
        let b2 = |x: [u8; 2]| x[0] as u64 | (x[1] as u64) << 8;
        let extra = b2(self.biy) | b2(self.back[0]) << 16 | b2(self.back[1]) << 32 | (self.jump[0] as u64) << 48 | (self.jump[1] as u64) << 49 | (self.stm as u64) << 50;
        let a = common::fold(self.side[0] ^ 0x9E37_79B9_7F4A_7C15, self.side[1] ^ 0xD6E8_FEB8_6659_FD93);
        let b = common::fold(self.kings ^ 0xE703_7ED1_A0B4_28DB, extra.wrapping_mul(0x8EBC_6AF0_9C88_C6E3) ^ 0x5899_65CC_7537_4CC3);
        common::fold(a ^ b.rotate_left(23) ^ self.side[0], 0xA076_1D64_78BD_642F ^ b)
    }

    /// Material and how far the shatras are, for White.
    pub fn by_hand(&self) -> i32 {
        let one = |b: &Board| {
            let men = b.shatras(0);
            let far: i32 = Bits(men & !FORTRESS[0]).map(|sq| 3 * (10 - place(sq).0).max(0)).sum();
            100 * men.count_ones() as i32 + 400 * (b.side[0] & b.kings).count_ones() as i32 + far
        };
        one(self) - one(&self.flipped())
    }

    /// `W` or `B` and the 62 fields: `w` and `b` for a shatra, `W` and `B` for a
    /// batyr, `Y` for White's biy and `y` for Black's, `e`. Then `j` or `-` for
    /// each side: whether its biy may still jump. Then, if there is one, for each
    /// side the shatra that may not go back sideways and the field it came from,
    /// as in the app's FEN: `:41,42,0,0`.
    pub fn from_hub(text: &str) -> Option<Board> {
        let (text, rest) = text.split_once(':').unwrap_or((text, ""));
        let t = text.as_bytes();
        if t.len() != 63 && t.len() != 65 {
            return None;
        }
        let mut b = Board { stm: match t[0] { b'W' => 0, b'B' => 1, _ => return None }, ..Board::default() };
        for (i, c) in t[1..63].iter().enumerate() {
            let s = match c { b'w' | b'W' | b'Y' => 0, b'b' | b'B' | b'y' => 1, b'e' => continue, _ => return None };
            b.side[s] |= 1 << i;
            match c {
                b'W' | b'B' => b.kings |= 1 << i,
                b'Y' | b'y' if b.biy[s] == NOWHERE => b.biy[s] = i as u8,
                b'Y' | b'y' => return None,
                _ => {}
            }
        }
        if t.len() == 65 {
            b.jump = [t[63] == b'j', t[64] == b'j'];
        }
        let numbers: Vec<u8> = rest.split(',').filter_map(|n| n.parse().ok()).collect();
        if let [a, ab, c, cb] = numbers[..] {
            for (s, (at, back)) in [(a, ab), (c, cb)].into_iter().enumerate() {
                if (1..=62).contains(&at) && (1..=62).contains(&back) {
                    b.back[s] = [at - 1, back - 1];
                }
            }
        }
        (0..2).for_each(|s| b.kings |= b.shatras(s) & CROWN[s]);
        Some(b)
    }

    pub fn to_hub(&self) -> String {
        let mut t = String::from(if self.stm == 0 { "W" } else { "B" });
        for i in 0..62 {
            let bit = 1u64 << i;
            let s = (self.side[1] & bit != 0) as usize;
            t.push(if self.occupied() & bit == 0 { 'e' } else if self.biy[s] == i { ['Y', 'y'][s] } else if self.kings & bit != 0 { ['W', 'B'][s] } else { ['w', 'b'][s] });
        }
        self.jump.iter().for_each(|&j| t.push(if j { 'j' } else { '-' }));
        if self.back != [[NOWHERE; 2]; 2] {
            let n: Vec<String> = self.back.iter().flatten().map(|f| f.wrapping_add(1).to_string()).collect();
            t += &format!(":{}", n.join(","));
        }
        t
    }

    /// A board with random pieces, to compare the rules.
    pub fn random(r: &mut crate::random::Random) -> Board {
        let mut b = Board { stm: r.below(2) as u8, jump: [r.below(2) == 0, r.below(2) == 0], ..Board::default() };
        let kings = r.below(6);
        for s in 0..2 {
            for n in 0..1 + r.below(16) {
                let bit = 1u64 << r.below(62);
                if b.occupied() & bit != 0 {
                    continue;
                }
                if b.biy[s] == NOWHERE {
                    b.biy[s] = bit.trailing_zeros() as u8;
                    if n == 0 && r.below(3) == 0 && b.occupied() >> GATE[s] & 1 == 0 {
                        b.biy[s] = GATE[s] as u8;
                    }
                    b.side[s] |= 1 << b.biy[s];
                } else {
                    let king = r.below(16) < kings;
                    if king || bit & CROWN[s] == 0 {
                        b.side[s] |= bit;
                        b.kings |= if king { bit } else { 0 };
                    }
                }
            }
            b.jump[s] &= b.biy[s] == GATE[s] as u8;
        }
        b
    }
}
