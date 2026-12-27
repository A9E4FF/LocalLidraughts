//! `positions N SEED`: random positions with their number of moves, to compare
//! with another program: `position|kings that moved|depth|count`.

use crate::board::{BIT, Board, PROMOTION};
use crate::random::Random;

fn placed(r: &mut Random) -> Board {
    let mut b = Board { stm: r.below(2) as u8, ..Board::default() };
    let kings = r.below(8);
    for s in 0..2 {
        for _ in 0..1 + r.below(12) {
            let bit = 1u64 << BIT[r.below(50)];
            if b.occupied() & bit != 0 {
                continue;
            }
            let king = r.below(16) < kings;
            if !king && bit & PROMOTION[s] != 0 {
                continue;
            }
            b.side[s] |= bit;
            if king {
                b.kings |= bit;
            }
        }
    }
    b
}

pub fn run(n: usize, seed: u64) {
    let mut r = Random(seed);
    let mut done = 0;
    while done < n {
        let mut b = if r.below(2) == 0 { placed(&mut r) } else { Board::start() };
        let plies = if b == Board::start() { r.below(120) } else { r.below(12) };
        for _ in 0..plies {
            let list = b.moves();
            if list.is_empty() {
                break;
            }
            // Mostly quiet king moves where there are some, to meet the three-move rule.
            let kings: Vec<_> = list.iter().filter(|m| m.king).collect();
            b = b.make(if !kings.is_empty() && r.below(4) > 0 { *kings[r.below(kings.len())] } else { list[r.below(list.len())] });
        }
        if b.side[0] == 0 || b.side[1] == 0 {
            continue; // Scan does not read such boards
        }
        let depth = 3;
        println!("{}|{}|{depth}|{}", b.to_hub(), b.wolf_hub(), b.perft(depth));
        done += 1;
    }
}
