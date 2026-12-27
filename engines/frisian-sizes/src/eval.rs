//! What a position without captures is worth, in points for the side to move:
//! 100 points are an expected result of 73%.

use crate::board::{Board, HALF, PROMOTION, Set};
use crate::nnue::{Network, Sums};
use std::sync::Arc;

pub const EVAL_LIMIT: i32 = 10_000;

pub enum Eval {
    /// Material and how far the men are. Only the first games are played with it.
    Hand,
    Net(Box<Sums>),
}

const ADVANCE: [i32; 10] = [8, 4, 2, 2, 4, 7, 11, 17, 30, 0];

fn by_hand(own: Set, kings: Set) -> i32 {
    // Men that move towards bit 0.
    let men = own & !kings;
    let rows = (0..2 * HALF).map(|r| {
        let from_top = 2 * HALF - 1 - r;
        let row = PROMOTION[0] << (from_top / 2 * (2 * HALF + 3) + from_top % 2 * (HALF + 1));
        ADVANCE[r * 9 / (2 * HALF - 1)] * (men & row).count_ones() as i32
    });
    100 * men.count_ones() as i32 + 280 * (own & kings).count_ones() as i32 + rows.sum::<i32>()
}

impl Eval {
    pub fn new(network: &Option<Arc<Network>>) -> Eval {
        network.as_ref().map_or(Eval::Hand, |n| Eval::Net(Box::new(Sums::new(n.clone()))))
    }

    #[inline(always)]
    pub fn evaluate(&mut self, b: &Board, ply: usize) -> i32 {
        let score = match self {
            Eval::Hand => {
                let score = by_hand(b.side[0], b.kings) - by_hand(crate::board::turn(b.side[1]), crate::board::turn(b.kings));
                (if b.stm == 0 { score } else { -score }) + 5
            }
            Eval::Net(sums) => sums.evaluate(b, ply),
        };
        score.clamp(-EVAL_LIMIT, EVAL_LIMIT)
    }
}
