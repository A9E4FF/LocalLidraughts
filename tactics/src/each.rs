//! The value of every move that forces a capture, not only of the best one: `Finder::find` without the competition
//! between the moves and without a least gain.

use super::*;

impl Finder {
    /// One line for each move of the side to move that forces a capture, in no order. `nodes` is for each of them.
    pub fn each(&mut self, b: &Board, nodes: u64) -> Vec<Shot> {
        let moves = b.moves();
        if moves.first().is_none_or(|m| m.is_capture()) {
            return vec![];
        }
        moves.into_iter().filter_map(|m| self.one(b, m, nodes)).collect()
    }

    fn one(&mut self, b: &Board, first: Move, nodes: u64) -> Option<Shot> {
        let c = b.make(first);
        if !c.can_capture(c.stm as usize) {
            return None;
        }
        (self.nodes, self.limit) = (0, nodes);
        let mut found: Vec<(i32, Left)> = vec![];
        for (offers, free) in WIDER {
            let left = Left { offers: offers - 1, free, counter: true };
            let score = -self.defend(&c, -MOST, MOST, left, 1);
            if self.stopped() {
                break;
            }
            found.push((score, left));
            if score > WON / 2 {
                break;
            }
        }
        // A listing that is cut short can end in a move that means nothing. Then the line of a narrower look is told.
        let score = found.last()?.0;
        let mut shot = Shot { score, first, line: vec![first], ends: vec![], complete: false };
        for (i, &(_, left)) in found.iter().enumerate().rev() {
            (self.nodes, self.limit) = (0, nodes * LISTING);
            let mut told = Shot { score, first, line: vec![first], ends: vec![], complete: true };
            self.list(&c, after(first, 0), false, left, 1, true, &mut told);
            if !self.stopped() {
                told.complete &= told.ends.len() <= ENDS && i + 1 == found.len();
                shot = told;
                break;
            }
        }
        Some(shot)
    }
}

/// Listing the ends may take so many times the nodes of the search.
const LISTING: u64 = 4;
