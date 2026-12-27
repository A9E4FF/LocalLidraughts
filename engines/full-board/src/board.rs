//! The game this program is built for, with what follows from its moves.

pub use crate::common::*;
#[cfg(feature = "altai")]
pub use crate::altai::*;
#[cfg(feature = "turkish")]
pub use crate::turkish::*;
#[cfg(feature = "artamonov")]
pub use crate::artamonov::*;
#[cfg(not(any(feature = "altai", feature = "turkish", feature = "artamonov")))]
pub use crate::dameo::*;

/// In Artamonov's checkers all pieces belong to both sides, and the pieces taken decide.
/// In the other games the inputs of one side are the pieces of the other in its view.
#[cfg(not(feature = "artamonov"))]
mod usual {
    use super::*;
    /// The number of an input in Black's view.
    #[inline(always)]
    pub fn turned_input(input: usize) -> usize {
        ((input >> 6) + KINDS) % (2 * KINDS) * 64 + turned(input & 63)
    }
    /// How many pieces the inputs show.
    pub fn count(sets: &[u64; 2 * KINDS]) -> u32 {
        sets.iter().map(|s| (s & FIELDS).count_ones()).sum()
    }
    impl Board {
        /// What it means for the side to move that it has no move: -1 a loss, 0 a draw, 1 a win.
        #[inline(always)]
        pub fn over(&self) -> i32 {
            -1
        }
        /// The same for a game that ends by repetition or the clock.
        #[inline(always)]
        pub fn stopped(&self) -> i32 {
            0
        }
    }
}
#[cfg(not(feature = "artamonov"))]
pub use usual::*;

impl Board {
    pub fn moves(&self) -> Moves {
        let mut list = Vec::new();
        if self.captures(&mut list) != Captures::Forced {
            self.quiets(&mut list);
        }
        list
    }
    pub fn find(&self, text: &str) -> Option<Move> {
        find(&self.moves(), text)
    }
    pub fn perft(&self, depth: u32) -> u64 {
        let list = self.moves();
        if depth <= 1 { list.len() as u64 } else { list.iter().map(|&m| self.make(m).perft(depth - 1)).sum() }
    }
}

/// `positions N SEED DEPTH`: random positions with their number of moves, to compare
/// with the app's rules: `position|depth|count`.
pub fn positions(n: usize, seed: u64, depth: u32) {
    let mut r = crate::random::Random(seed);
    for i in 0..n {
        let (mut b, plies) = if i % 2 == 0 { (Board::random(&mut r), r.below(4)) } else { (Board::start(), r.below(120)) };
        for _ in 0..plies {
            let list = b.moves();
            if list.is_empty() {
                break;
            }
            b = b.make(list[r.below(list.len())]);
        }
        println!("{}|{depth}|{}", b.to_hub(), b.perft(depth));
    }
}
