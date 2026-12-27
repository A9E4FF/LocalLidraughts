//! `train OUT DATA...`: trains a network on the processor.
//!
//! The target is a mix of the result of the game and the score of the search,
//! 40% and 60% as in shashki, or the score alone where there is no result.
//! What a score says about results is measured on the data first.

use crate::board::{Bits, KINDS, count, mirrored};
use crate::nnue::{BUCKETS, HIDDEN_LIMIT, INPUTS, Network, OUTPUT_LIMIT, SCALE, WIDTH, bucket, turned};
use crate::random::Random;
use crate::selfplay::{SAMPLE, SETS};
use std::collections::HashMap;
use std::time::Instant;

const BIAS: usize = INPUTS * WIDTH;
const OUTPUT: usize = BIAS + WIDTH;
const OUTPUT_BIAS: usize = OUTPUT + 2 * BUCKETS * WIDTH;
const COUNT: usize = OUTPUT_BIAS + BUCKETS;

struct Sample {
    sets: [u64; 2 * KINDS],
    score: f32,
    /// 0, 1 or 2 for the side to move, 3 unknown.
    result: u8,
}

fn read(bytes: &[u8]) -> Sample {
    let set = |i: usize| u64::from_le_bytes(bytes[8 * i..8 * i + 8].try_into().unwrap());
    Sample { sets: std::array::from_fn(set), score: i16::from_le_bytes([bytes[SETS], bytes[SETS + 1]]) as f32, result: bytes[SETS + 2] }
}

fn sigmoid(x: f32) -> f32 {
    1.0 / (1.0 + (-x).exp())
}

/// The scale of scores that explains the results best.
fn measure(data: &[u8]) -> f32 {
    let step = (data.len() / SAMPLE / 200_000).max(1) * SAMPLE;
    let some: Vec<Sample> = (0..data.len()).step_by(step).map(|at| read(&data[at..at + SAMPLE])).filter(|s| s.result < 3).collect();
    let error = |k: f32| some.iter().map(|s| (sigmoid(s.score / k) - s.result as f32 / 2.0).powi(2) as f64).sum::<f64>();
    (4..100).map(|k| k as f32 * 5.0).min_by(|a, b| error(*a).total_cmp(&error(*b))).unwrap()
}

/// Adds the gradient of a sample and returns its squared error.
#[inline(never)]
fn learn(p: &[f32], g: Option<&mut [f32]>, s: &Sample, k: f32, share: f32, mirror: bool) -> f32 {
    let mut lists = [[0usize; 64]; 2];
    let mut n = 0;
    for (kind, set) in s.sets.iter().enumerate() {
        for sq in Bits(*set) {
            let sq = if mirror { mirrored(sq) } else { sq };
            let input = kind << 6 | sq;
            (lists[0][n], lists[1][n]) = (input, turned(input));
            n += 1;
        }
    }
    let mut sums = [[0f32; WIDTH]; 2];
    for (sum, list) in sums.iter_mut().zip(&lists) {
        sum.copy_from_slice(&p[BIAS..BIAS + WIDTH]);
        for &input in &list[..n] {
            sum.iter_mut().zip(&p[input * WIDTH..(input + 1) * WIDTH]).for_each(|(s, w)| *s += w);
        }
        sum.iter_mut().for_each(|s| *s = s.clamp(0.0, 1.0));
    }
    let which = bucket(count(&s.sets));
    let mut out = p[OUTPUT_BIAS + which];
    for (view, sum) in sums.iter().enumerate() {
        let w = &p[OUTPUT + (2 * which + view) * WIDTH..][..WIDTH];
        let mut lanes = [0f32; 16];
        for (a, w) in sum.chunks_exact(16).zip(w.chunks_exact(16)) {
            for i in 0..16 {
                lanes[i] += a[i] * a[i] * w[i];
            }
        }
        out += lanes.iter().sum::<f32>();
    }
    const STEEP: f32 = SCALE / 100.0;
    let y = sigmoid(STEEP * out);
    let searched = sigmoid(s.score / k);
    let target = if s.result < 3 { share * s.result as f32 / 2.0 + (1.0 - share) * searched } else { searched };
    let error = y - target;
    if let Some(g) = g {
        let slope = 2.0 * error * y * (1.0 - y) * STEEP;
        g[OUTPUT_BIAS + which] += slope;
        for (view, (sum, list)) in sums.iter().zip(&lists).enumerate() {
            let at = OUTPUT + (2 * which + view) * WIDTH;
            let mut back = [0f32; WIDTH];
            for i in 0..WIDTH {
                let a = sum[i];
                g[at + i] += slope * a * a;
                back[i] = if a > 0.0 && a < 1.0 { slope * 2.0 * a * p[at + i] } else { 0.0 };
            }
            g[BIAS..BIAS + WIDTH].iter_mut().zip(&back).for_each(|(g, b)| *g += b);
            for &input in &list[..n] {
                g[input * WIDTH..(input + 1) * WIDTH].iter_mut().zip(&back).for_each(|(g, b)| *g += b);
            }
        }
    }
    error * error
}

/// Trains a network from zero, or goes on with the one in `from`.
pub fn run(out: &str, files: &[String], from: Option<&str>, options: &HashMap<String, u64>) {
    let get = |name: &str, d: u64| options.get(name).copied().unwrap_or(d);
    let (millions, batch, threads) = (get("millions", 40), get("batch", 8192) as usize, get("threads", 4) as usize);
    let share = get("result", 40) as f32 / 100.0;
    let (mut data, mut held) = (vec![], vec![]);
    for f in files {
        let bytes = std::fs::read(f).unwrap_or_else(|e| panic!("{f}: {e}"));
        let cut = bytes.len() / SAMPLE * 49 / 50 * SAMPLE;
        data.extend_from_slice(&bytes[..cut]);
        held.extend_from_slice(&bytes[cut..]);
    }
    let positions = data.len() / SAMPLE;
    let k = measure(&data);
    println!("{positions} positions; an expected result of 73% is a score of {k}");
    let mut r = Random(get("seed", 1));
    let mut uniform = |limit: f32| ((r.next() >> 40) as f32 / (1u64 << 23) as f32 - 1.0) * limit;
    let mut p = vec![0f32; COUNT];
    p[..BIAS].iter_mut().for_each(|w| *w = uniform(0.12));
    p[BIAS..OUTPUT].iter_mut().for_each(|w| *w = 0.3 + uniform(0.2));
    p[OUTPUT..OUTPUT_BIAS].iter_mut().for_each(|w| *w = uniform(0.05));
    if let Some(name) = from {
        Network::load(name).unwrap().weights(&mut p);
    }
    let peak = get("rate", 1500) as f32 * 1e-6;
    let test = |p: &[f32]| {
        let test: f64 = held.chunks_exact(SAMPLE).step_by(4).map(|s| learn(p, None, &read(s), k, share, false) as f64).sum();
        test / (held.len() / SAMPLE).div_ceil(4) as f64
    };
    if from.is_some() {
        println!("it goes on from a network with an error held back of {:.5}", test(&p));
    }
    let (mut m, mut v) = (vec![0f32; COUNT], vec![0f32; COUNT]);
    let steps = (millions * 1_000_000) as usize / batch;
    let start = Instant::now();
    let part = batch / threads;
    let mut grads = vec![vec![0f32; COUNT]; threads];
    let mut seen = 0.0;
    for step in 1..=steps {
        let losses: f32 = std::thread::scope(|scope| {
            let (p, data) = (&p, &data);
            let jobs: Vec<_> = grads
                .iter_mut()
                .enumerate()
                .map(|(t, g)| {
                    scope.spawn(move || {
                        g.fill(0.0);
                        let mut r = Random(Random((step * 64 + t) as u64).next());
                        (0..part)
                            .map(|_| {
                                let at = r.below(positions) * SAMPLE;
                                // Left and right are the same, so half of the positions are seen in the mirror.
                                learn(p, Some(g), &read(&data[at..at + SAMPLE]), k, share, r.below(2) == 0)
                            })
                            .sum::<f32>()
                    })
                })
                .collect();
            jobs.into_iter().map(|j| j.join().unwrap()).sum()
        });
        seen += losses as f64 / (part * threads) as f64;
        let done = step as f32 / steps as f32;
        let rate = peak * (step as f32 / 200.0).min(1.0) * (0.01 + 0.99 * (1.0 + (done * std::f32::consts::PI).cos()) / 2.0);
        let (b1, b2) = (0.9f32, 0.999f32);
        let (c1, c2) = (1.0 - b1.powi(step as i32), 1.0 - b2.powi(step as i32));
        let (first, rest) = grads.split_first_mut().unwrap();
        for g in rest.iter() {
            first.iter_mut().zip(g).for_each(|(a, b)| *a += b);
        }
        let scale = 1.0 / (part * threads) as f32;
        for i in 0..COUNT {
            let g = first[i] * scale;
            m[i] = b1 * m[i] + (1.0 - b1) * g;
            v[i] = b2 * v[i] + (1.0 - b2) * g * g;
            p[i] -= rate * (m[i] / c1) / ((v[i] / c2).sqrt() + 1e-8);
        }
        p[..OUTPUT].iter_mut().for_each(|w| *w = w.clamp(-HIDDEN_LIMIT, HIDDEN_LIMIT));
        p[OUTPUT..OUTPUT_BIAS].iter_mut().for_each(|w| *w = w.clamp(-OUTPUT_LIMIT, OUTPUT_LIMIT));
        if step % (steps / 8).max(1) == 0 {
            println!("{:3.0}%  error {:.5}  held back {:.5}  {:.0}s", done * 100.0, seen / (steps / 8) as f64, test(&p), start.elapsed().as_secs_f32());
            seen = 0.0;
        }
    }
    let bytes = Network::to_bytes(&p[..BIAS], &p[BIAS..OUTPUT], &p[OUTPUT..OUTPUT_BIAS], &p[OUTPUT_BIAS..]);
    assert!(Network::from_bytes(&bytes).is_some());
    std::fs::write(out, bytes).unwrap();
}
