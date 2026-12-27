//! What both games share: sets of squares, moves and what a list of captures means.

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

/// Directions in the order of the tables: the first four lead to lower squares.
/// N, NE, NW, W and their opposites S, SW, SE, E, so `d ^ 4` is the way back.
///
/// The nearest bit of `hit`, seen in direction `d`.
#[inline(always)]
pub fn nearest(d: usize, hit: u64) -> u64 {
    if d >= 4 { hit & hit.wrapping_neg() } else if hit == 0 { 0 } else { 1 << (63 - hit.leading_zeros()) }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Move {
    pub captured: u64,
    pub from: u8,
    pub to: u8,
    /// The piece slides before the move: a king, a batyr.
    pub king: bool,
    /// Altai: a shatra that became a batyr in the middle of a capture.
    pub crown: bool,
}

impl Move {
    pub const NONE: Move = Move { captured: 0, from: 0, to: 0, king: false, crown: false };
    #[inline(always)]
    pub fn is_capture(self) -> bool {
        self.captured != 0
    }
    #[inline(always)]
    pub fn from_to(self) -> usize {
        self.from as usize * 64 + self.to as usize
    }
}

/// `32-28`, or `32x21x27` with all captured pieces as in the Hub protocol. A
/// `K` at the end says that the piece became a batyr on the way.
impl std::fmt::Display for Move {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "{}{}{}", self.from + 1, if self.is_capture() { 'x' } else { '-' }, self.to + 1)?;
        Bits(self.captured).try_for_each(|sq| write!(f, "x{}", sq + 1))?;
        if self.crown { write!(f, "K") } else { Ok(()) }
    }
}

pub type Moves = Vec<Move>;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Captures {
    None,
    /// There are captures, but also other moves. Only in Altai draughts.
    #[cfg_attr(not(feature = "altai"), allow(dead_code))]
    Optional,
    /// Only captures are legal.
    Forced,
}

/// Finds a move by its text; captured pieces may be left out if that is clear enough.
pub fn find(list: &Moves, text: &str) -> Option<Move> {
    let crown = text.ends_with('K');
    let mut numbers = text.trim_end_matches('K').split(['-', 'x']).map(|n| n.parse::<u8>().ok()?.checked_sub(1).filter(|n| *n < 64));
    let (from, to) = (numbers.next()??, numbers.next()??);
    let taken = numbers.try_fold(0u64, |set, n| Some(set | 1 << n?))?;
    let fits = |m: &&Move| m.from == from && m.to == to && m.is_capture() == text.contains('x') && (taken == 0 || m.captured == taken);
    list.iter().filter(fits).find(|m| m.crown == crown).or(list.iter().find(fits)).copied()
}

pub fn fold(a: u64, b: u64) -> u64 {
    let p = a as u128 * b as u128;
    p as u64 ^ (p >> 64) as u64
}
