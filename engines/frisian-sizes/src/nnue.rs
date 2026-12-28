//! The network, on shashki's design:
//!
//! `INPUTS inputs x 2 views -> WIDTH sums x 2 -> clipped square -> 1 of 8 outputs`
//!
//! An input is a kind of piece (own man, own king, enemy man, enemy king) on a
//! bit of the board, `STRIDE * kind + bit`. The opponent's view is the same network
//! on the turned board. Outputs are chosen by the number of pieces. The sums
//! are kept for every ply together with the pieces they belong to, and updated
//! by the pieces that differ, so nothing has to be undone.

use crate::board::{Bits, Board, MAGIC, MEN, MIXED, Set, TOP};
use std::mem::MaybeUninit;
use std::sync::Arc;

/// Set by the environment when building, to try others: a multiple of 128.
pub const WIDTH: usize = match option_env!("FRYSKE_WIDTH") {
    Some(w) => match usize::from_str_radix(w, 10) {
        Ok(w) => w,
        Err(_) => panic!(),
    },
    None => 256,
};
pub const STRIDE: usize = TOP + 1;
/// In the mixed game a view has other inputs when its owner plays by the Frisian rules than when not.
pub const INPUTS: usize = if MIXED { 8 } else { 4 } * STRIDE;

/// What is added to an input of `view` when the Frisian side is `frisian`.
#[inline(always)]
pub fn offset(view: usize, frisian: u8) -> usize {
    if MIXED && view != frisian as usize { 4 * STRIDE } else { 0 }
}
pub const BUCKETS: usize = 8;
/// A sum that stands for 1, and the scale of the output weights.
pub const QA: f32 = 181.0;
pub const QB: f32 = 128.0;
/// Points for an output of 1.
pub const SCALE: f32 = 200.0;
/// All pieces of the start and the bias stay within 16 bits.
const HIDDEN: u16 = if 32767 / (2 * MEN + 1) < 799 { 32767 / (2 * MEN + 1) } else { 799 } as u16;
pub const HIDDEN_LIMIT: f32 = HIDDEN as f32 / QA;
pub const OUTPUT_LIMIT: f32 = 181.0 / QB;

#[inline(always)]
pub fn bucket(pieces: u32) -> usize {
    (pieces.saturating_sub(1) as usize / (2 * MEN).div_ceil(BUCKETS)).min(BUCKETS - 1)
}

#[derive(Clone, Copy)]
#[repr(C, align(64))]
struct Column([i16; WIDTH]);

pub struct Network {
    columns: Vec<Column>,
    bias: Column,
    output: Vec<[Column; 2]>,
    output_bias: [i32; BUCKETS],
}

/// The pieces as inputs in White's view.
type Inputs = [Set; 4];
#[inline(always)]
pub fn inputs(b: &Board) -> Inputs {
    [b.side[0] & !b.kings, b.side[0] & b.kings, b.side[1] & !b.kings, b.side[1] & b.kings]
}
/// The number of an input in Black's view.
#[inline(always)]
pub fn turned(input: usize) -> usize {
    ((input / STRIDE) ^ 2) * STRIDE + (TOP - input % STRIDE)
}

impl Network {
    pub const SIZE: usize = 8 + ((INPUTS + 1 + 2 * BUCKETS) * WIDTH) * 2 + BUCKETS * 4;

    /// From float weights: inputs, bias, outputs (own view first) and their biases.
    pub fn to_bytes(columns: &[f32], bias: &[f32], output: &[f32], output_bias: &[f32]) -> Vec<u8> {
        let mut bytes = MAGIC.to_vec();
        let mut put = |w: &[f32], q: f32| w.iter().for_each(|w| bytes.extend(((w * q).round() as i16).to_le_bytes()));
        put(columns, QA);
        put(bias, QA);
        put(output, QB);
        output_bias.iter().for_each(|w| bytes.extend(((w * QA * QB).round() as i32).to_le_bytes()));
        bytes
    }

    /// The float weights again, in the order of `to_bytes`.
    pub fn weights(&self, p: &mut [f32]) {
        let output = self.output.iter().flatten().flat_map(|c| c.0.map(|w| w as f32 / QB));
        let hidden = self.columns.iter().chain([&self.bias]).flat_map(|c| c.0.map(|w| w as f32 / QA));
        let last = self.output_bias.map(|w| w as f32 / (QA * QB));
        p.iter_mut().zip(hidden.chain(output).chain(last)).for_each(|(p, w)| *p = w);
    }

    pub fn load(path: &str) -> Result<Network, String> {
        let bytes = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
        Network::from_bytes(&bytes).ok_or(format!("{path}: not a network for this program"))
    }

    pub fn from_bytes(bytes: &[u8]) -> Option<Network> {
        if bytes.len() != Self::SIZE || &bytes[..8] != MAGIC {
            return None;
        }
        let mut shorts = bytes[8..].chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]));
        let mut column = || Column(std::array::from_fn(|_| shorts.next().unwrap()));
        let columns: Vec<Column> = (0..INPUTS).map(|_| column()).collect();
        let bias = column();
        let output: Vec<[Column; 2]> = (0..BUCKETS).map(|_| [column(), column()]).collect();
        let tail = &bytes[bytes.len() - BUCKETS * 4..];
        let output_bias = std::array::from_fn(|i| i32::from_le_bytes(tail[4 * i..4 * i + 4].try_into().unwrap()));
        let within = |c: &Column, limit: u16| c.0.iter().all(|w| w.unsigned_abs() <= limit);
        let sound = columns.iter().all(|c| within(c, HIDDEN)) && within(&bias, HIDDEN) && output.iter().flatten().all(|c| within(c, 181));
        sound.then_some(Network { columns, bias, output, output_bias })
    }
}

/// Plies a search can reach.
pub const SLOTS: usize = 160;

/// The network inside the program, `nets/<name>.bin`.
#[cfg(feature = "b8")]
pub const INSIDE: &[u8] = include_bytes!("../nets/frisian8.bin");
#[cfg(feature = "b12")]
pub const INSIDE: &[u8] = include_bytes!("../nets/frisian12.bin");
#[cfg(feature = "b14")]
pub const INSIDE: &[u8] = include_bytes!("../nets/frisian14.bin");
#[cfg(feature = "mixed")]
pub const INSIDE: &[u8] = include_bytes!("../nets/versus.bin");
#[cfg(not(any(feature = "b8", feature = "b12", feature = "b14", feature = "mixed")))]
pub const INSIDE: &[u8] = &[];

pub struct Sums {
    network: Arc<Network>,
    sums: Vec<[Column; 2]>,
    inputs: Vec<Inputs>,
    /// The Frisian side the sums were made for.
    frisian: u8,
}

impl Sums {
    pub fn new(network: Arc<Network>) -> Sums {
        // Slot 0 stays the empty board, whose sums are the bias.
        let sums = vec![[network.bias; 2]; SLOTS + 2];
        Sums { network, sums, inputs: vec![[0; 4]; SLOTS + 2], frisian: 0 }
    }

    /// Points for the side to move.
    pub fn evaluate(&mut self, b: &Board, ply: usize) -> i32 {
        if MIXED && b.frisian != self.frisian {
            self.frisian = b.frisian;
            self.sums.fill([self.network.bias; 2]);
            self.inputs.fill([0; 4]);
        }
        let new = inputs(b);
        let slot = ply.min(SLOTS - 1) + 2;
        let differ = |old: &Inputs| old.iter().zip(&new).map(|(a, b)| (a ^ b).count_ones()).sum::<u32>();
        let mut from = slot;
        let mut least = differ(&self.inputs[slot]);
        for other in [slot - 1, slot - 2, 0] {
            let n = differ(&self.inputs[other]);
            if n < least {
                (from, least) = (other, n);
            }
        }
        let old = self.inputs[from];
        // Added and removed inputs, each as many as there are.
        let mut changes = [[MaybeUninit::<u16>::uninit(); 2 * MEN]; 2];
        let mut count = [0; 2];
        for kind in 0..4 {
            for (i, set) in [new[kind] & !old[kind], old[kind] & !new[kind]].into_iter().enumerate() {
                for sq in Bits(set) {
                    changes[i][count[i]].write((kind * STRIDE + sq) as u16);
                    count[i] += 1;
                }
            }
        }
        // SAFETY: that many were written above.
        let [added, removed] = [0, 1].map(|i| unsafe { changes[i][..count[i]].assume_init_ref() });
        self.inputs[slot] = new;
        let k = bucket(b.pieces());
        let weights = &self.network.output[k];
        let mut sum = 0;
        for view in 0..2 {
            // The own view comes first in the output weights.
            let w = &weights[view ^ b.stm as usize];
            let source: *const Column = &self.sums[from][view];
            let target: *mut Column = &mut self.sums[slot][view];
            let extra = offset(view, b.frisian);
            let turn = |input: &u16| extra + if view == 0 { *input as usize } else { turned(*input as usize) };
            // SAFETY: both point into `sums` and may be the same column; it is
            // read and written block by block.
            sum += unsafe { change(source, target, &self.network.columns, added, removed, turn, w) };
        }
        let total = sum / QA as i64 + self.network.output_bias[k] as i64;
        (total * SCALE as i64 / (QA * QB) as i64) as i32
    }
}

/// Writes `source` with the columns added and removed to `target` and returns
/// the sum of `clamp(a, 0, QA)^2 * w` over its values.
///
/// # Safety
/// The pointers must be valid for a column; they may be equal.
#[inline(always)]
unsafe fn change(
    source: *const Column,
    target: *mut Column,
    columns: &[Column],
    added: &[u16],
    removed: &[u16],
    turn: impl Fn(&u16) -> usize,
    w: &Column,
) -> i64 {
    #[cfg(target_feature = "avx2")]
    // SAFETY: AVX2 is enabled for the whole program, columns are aligned to 64
    // bytes and have a multiple of 64 values.
    unsafe {
        use std::arch::x86_64::*;
        const PART: usize = 8;
        let vector = |c: *const Column, i: usize| _mm256_load_si256(c.cast::<__m256i>().add(i));
        let mut total = _mm256_setzero_si256();
        for at in (0..WIDTH / 16).step_by(PART) {
            let mut a: [__m256i; PART] = std::array::from_fn(|i| vector(source, at + i));
            for input in added {
                let c: *const Column = &columns[turn(input)];
                for i in 0..PART {
                    a[i] = _mm256_add_epi16(a[i], vector(c, at + i));
                }
            }
            for input in removed {
                let c: *const Column = &columns[turn(input)];
                for i in 0..PART {
                    a[i] = _mm256_sub_epi16(a[i], vector(c, at + i));
                }
            }
            for i in 0..PART {
                _mm256_store_si256(target.cast::<__m256i>().add(at + i), a[i]);
                let a = _mm256_min_epi16(_mm256_max_epi16(a[i], _mm256_setzero_si256()), _mm256_set1_epi16(QA as i16));
                // |a * w| <= 181 * 181 fits 16 bits.
                total = _mm256_add_epi32(total, _mm256_madd_epi16(_mm256_mullo_epi16(a, vector(w, at + i)), a));
            }
        }
        let mut lanes = [0i32; 8];
        _mm256_storeu_si256(lanes.as_mut_ptr().cast(), total);
        lanes.iter().map(|&x| x as i64).sum()
    }
    #[cfg(not(target_feature = "avx2"))]
    // SAFETY: the caller vouches for the pointers.
    unsafe {
        let mut a = *source;
        added.iter().for_each(|i| a.0.iter_mut().zip(&columns[turn(i)].0).for_each(|(s, w)| *s = s.wrapping_add(*w)));
        removed.iter().for_each(|i| a.0.iter_mut().zip(&columns[turn(i)].0).for_each(|(s, w)| *s = s.wrapping_sub(*w)));
        *target = a;
        a.0.iter().zip(&w.0).map(|(&a, &w)| {
            let a = (a as i32).clamp(0, QA as i32);
            (a * a) as i64 * w as i64
        }).sum()
    }
}
