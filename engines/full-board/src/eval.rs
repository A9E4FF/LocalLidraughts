//! What a position without captures is worth, in points for the side to move:
//! 100 points are an expected result of 73%.

use crate::board::Board;
use crate::nnue::{Network, Sums};
use std::sync::Arc;

pub const EVAL_LIMIT: i32 = 10_000;

pub enum Eval {
    /// Material and how far the men are, `by_hand` of the board. Only the first games are played with it.
    Hand,
    Net(Box<Sums>),
}

impl Eval {
    pub fn new(network: &Option<Arc<Network>>) -> Eval {
        network.as_ref().map_or(Eval::Hand, |n| Eval::Net(Box::new(Sums::new(n.clone()))))
    }

    #[inline(always)]
    pub fn evaluate(&mut self, b: &Board, ply: usize) -> i32 {
        let score = match self {
            Eval::Hand => {
                let score = b.by_hand();
                (if b.stm == 0 { score } else { -score }) + 5
            }
            Eval::Net(sums) => sums.evaluate(b, ply),
        };
        score.clamp(-EVAL_LIMIT, EVAL_LIMIT)
    }
}
