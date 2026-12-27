//! Transposition table shared by all threads without locks: a torn entry has a
//! key that does not fit its data.

use std::sync::atomic::{AtomicU8, AtomicU64, Ordering::Relaxed};

pub const UPPER: u8 = 1;
pub const LOWER: u8 = 2;
pub const EXACT: u8 = 3;
pub const NO_MOVE: usize = 255;

#[derive(Clone, Copy, Debug)]
pub struct Entry {
    pub score: i32,
    pub depth: i32,
    pub bound: u8,
    /// Index in the generated list of moves, whose order depends only on the board.
    pub best: usize,
}

#[repr(align(64))]
#[derive(Default)]
struct Bucket([(AtomicU64, AtomicU64); 4]);

pub struct Table {
    buckets: Vec<Bucket>,
    age: AtomicU8,
}

impl Table {
    pub fn new(mb: usize) -> Table {
        let n = (mb.max(1) << 20) / 64;
        Table { buckets: (0..n).map(|_| Bucket::default()).collect(), age: AtomicU8::new(0) }
    }
    pub fn clear(&mut self) {
        self.buckets.fill_with(Bucket::default);
    }
    pub fn next_age(&self) {
        self.age.store((self.age.load(Relaxed) + 1) & 63, Relaxed);
    }
    #[inline(always)]
    fn bucket(&self, hash: u64) -> &Bucket {
        &self.buckets[((hash as u128 * self.buckets.len() as u128) >> 64) as usize]
    }
    #[inline(always)]
    pub fn prefetch(&self, hash: u64) {
        #[cfg(target_arch = "x86_64")]
        // SAFETY: a prefetch reads nothing.
        unsafe {
            use std::arch::x86_64::*;
            _mm_prefetch::<_MM_HINT_T0>((self.bucket(hash) as *const Bucket).cast());
        }
    }
    #[inline(always)]
    pub fn probe(&self, hash: u64) -> Option<Entry> {
        for (key, data) in &self.bucket(hash).0 {
            let d = data.load(Relaxed);
            if key.load(Relaxed) ^ d == hash && d != 0 {
                return Some(Entry {
                    score: d as u16 as i16 as i32,
                    depth: (d >> 16) as u8 as i32,
                    best: (d >> 24) as u8 as usize,
                    bound: (d >> 32) as u8 & 3,
                });
            }
        }
        None
    }
    pub fn store(&self, hash: u64, e: Entry) {
        let age = self.age.load(Relaxed);
        let mut best = e.best.min(NO_MOVE);
        let (mut victim, mut lowest) = (0, i32::MAX);
        let bucket = &self.bucket(hash).0;
        for (i, (key, data)) in bucket.iter().enumerate() {
            let d = data.load(Relaxed);
            if key.load(Relaxed) ^ d == hash {
                if best == NO_MOVE {
                    best = (d >> 24) as u8 as usize;
                }
                victim = i;
                break;
            }
            let old = age.wrapping_sub((d >> 34) as u8 & 63) & 63;
            let worth = if d == 0 { -1000 } else { (d >> 16) as u8 as i32 - 4 * old as i32 };
            if worth < lowest {
                (victim, lowest) = (i, worth);
            }
        }
        let d = e.score as i16 as u16 as u64
            | (e.depth.clamp(0, 255) as u64) << 16
            | (best as u64) << 24
            | (e.bound as u64) << 32
            | (age as u64) << 34;
        bucket[victim].0.store(hash ^ d, Relaxed);
        bucket[victim].1.store(d, Relaxed);
    }
}
