//! The finder of combinations for the page: shots.rs and board.rs are unchanged copies from the project
//! frisian-gpu, but for the last line of shots.rs, which adds each.rs. The page writes a question into the buffer and reads the answer from it (core/tactics.ts).

#[allow(dead_code)]
mod board;
#[allow(dead_code)]
mod shots;

use board::Board;
use std::cell::RefCell;

const SIZE: usize = 1 << 16;

struct Room {
    text: Vec<u8>,
    finder: shots::Finder,
}

thread_local! {
    static ROOM: RefCell<Room> = RefCell::new(Room { text: vec![0; SIZE], finder: shots::Finder::new() });
}

#[unsafe(no_mangle)]
pub extern "C" fn buffer() -> *mut u8 {
    ROOM.with_borrow_mut(|r| r.text.as_mut_ptr())
}

/// The first `len` bytes of the buffer are the position in Hub notation, a `|` and the king moves (`W32=2 B5=1`).
/// The answer is written there; its length is returned. For each quiet move that forces a capture it has a line
/// `score|score before|every defence is known (1 or 0)|moves`. `nodes` is for each move.
#[unsafe(no_mangle)]
pub extern "C" fn find(len: usize, nodes: u32) -> usize {
    ROOM.with_borrow_mut(|r| {
        let answer = answer(&mut r.finder, std::str::from_utf8(&r.text[..len.min(SIZE)]).unwrap_or(""), nodes as u64);
        let n = answer.len().min(SIZE);
        r.text[..n].copy_from_slice(&answer.as_bytes()[..n]);
        n
    })
}

fn answer(finder: &mut shots::Finder, question: &str, nodes: u64) -> String {
    let (position, kings) = question.split_once('|').unwrap_or((question, ""));
    let Some(b) = Board::from_hub(position, kings) else { return String::new() };
    let before = shots::rough(&b);
    let tell = |s: &shots::Shot| {
        let line: Vec<String> = s.line.iter().map(|m| m.to_string()).collect();
        format!("{}|{before}|{}|{}", s.score, s.complete as u8, line.join(" "))
    };
    finder.each(&b, nodes).iter().map(tell).collect::<Vec<_>>().join("\n")
}
