//! Single-producer, single-consumer ring of interleaved f32 samples.
//! The engine thread pushes, the audio device thread pops. Neither side
//! allocates or takes a lock on the audio path; the lock here only parks
//! the producer while it waits for space.

use std::cell::UnsafeCell;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

pub struct Ring {
    buf: UnsafeCell<Box<[f32]>>,
    cap: usize,
    /// Total samples ever popped (wraps).
    head: AtomicUsize,
    /// Total samples ever pushed (wraps).
    tail: AtomicUsize,
    lock: Mutex<()>,
    cv: Condvar,
    /// Set when the device is gone or the stream stopped; wakes the producer.
    pub lost: AtomicBool,
    /// True once the producer has pushed anything; underruns before that are not counted.
    pub primed: AtomicBool,
    pub underruns: AtomicU64,
    /// Device wake-ups where it asked for less than a whole buffer (diagnostic).
    pub short_writes: AtomicU64,
    /// Device wake-ups that came more than two periods after the previous one (diagnostic).
    pub late_wakes: AtomicU64,
    /// Frames handed to the device since the stream opened (diagnostic).
    pub frames_out: AtomicU64,
}

// SAFETY: one thread only ever calls `push`, one thread only ever calls `pop`.
// They touch disjoint regions of `buf`, bounded by `head` and `tail`.
unsafe impl Sync for Ring {}
unsafe impl Send for Ring {}

impl Ring {
    pub fn new(capacity_samples: usize) -> Ring {
        Ring {
            buf: UnsafeCell::new(vec![0f32; capacity_samples].into_boxed_slice()),
            cap: capacity_samples,
            head: AtomicUsize::new(0),
            tail: AtomicUsize::new(0),
            lock: Mutex::new(()),
            cv: Condvar::new(),
            lost: AtomicBool::new(false),
            primed: AtomicBool::new(false),
            underruns: AtomicU64::new(0),
            short_writes: AtomicU64::new(0),
            late_wakes: AtomicU64::new(0),
            frames_out: AtomicU64::new(0),
        }
    }

    pub fn capacity(&self) -> usize {
        self.cap
    }

    pub fn filled(&self) -> usize {
        self.tail
            .load(Ordering::Acquire)
            .wrapping_sub(self.head.load(Ordering::Acquire))
    }

    pub fn free(&self) -> usize {
        self.cap - self.filled()
    }

    /// Producer side. Returns how many samples were accepted.
    pub fn push(&self, data: &[f32]) -> usize {
        let n = data.len().min(self.free());
        let tail = self.tail.load(Ordering::Relaxed);
        let buf = unsafe { &mut *self.buf.get() };
        for (i, sample) in data[..n].iter().enumerate() {
            buf[tail.wrapping_add(i) % self.cap] = *sample;
        }
        self.tail.store(tail.wrapping_add(n), Ordering::Release);
        if n > 0 {
            self.primed.store(true, Ordering::Release);
        }
        n
    }

    /// Consumer side. Returns how many samples were delivered; the rest of
    /// `out` is left untouched. Wakes a waiting producer.
    pub fn pop(&self, out: &mut [f32]) -> usize {
        let n = out.len().min(self.filled());
        let head = self.head.load(Ordering::Relaxed);
        let buf = unsafe { &*self.buf.get() };
        for (i, slot) in out[..n].iter_mut().enumerate() {
            *slot = buf[head.wrapping_add(i) % self.cap];
        }
        self.head.store(head.wrapping_add(n), Ordering::Release);
        self.cv.notify_one();
        n
    }

    pub fn wake(&self) {
        self.cv.notify_all();
    }

    /// Producer side. Blocks until at least `samples` are free.
    /// Returns the free count, or None on timeout or when the stream is lost.
    pub fn wait_for_free(&self, samples: usize, timeout: Duration) -> Option<usize> {
        let deadline = Instant::now() + timeout;
        let mut guard = self.lock.lock().unwrap();
        loop {
            if self.lost.load(Ordering::Acquire) {
                return None;
            }
            let free = self.free();
            if free >= samples {
                return Some(free);
            }
            let now = Instant::now();
            if now >= deadline {
                return None;
            }
            let (g, _) = self.cv.wait_timeout(guard, deadline - now).unwrap();
            guard = g;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn push_then_pop_returns_same_samples_in_order() {
        let ring = Ring::new(8);
        assert_eq!(ring.push(&[1.0, 2.0, 3.0]), 3);
        let mut out = [0f32; 3];
        assert_eq!(ring.pop(&mut out), 3);
        assert_eq!(out, [1.0, 2.0, 3.0]);
        assert_eq!(ring.filled(), 0);
    }

    #[test]
    fn push_accepts_only_what_fits() {
        let ring = Ring::new(4);
        assert_eq!(ring.push(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0]), 4);
        assert_eq!(ring.free(), 0);
        assert_eq!(ring.push(&[9.0]), 0);
    }

    #[test]
    fn pop_returns_short_count_when_empty() {
        let ring = Ring::new(4);
        ring.push(&[7.0]);
        let mut out = [0f32; 3];
        assert_eq!(ring.pop(&mut out), 1);
        assert_eq!(out[0], 7.0);
    }

    #[test]
    fn wraps_around_many_times_without_losing_order() {
        let ring = Ring::new(5);
        let mut next_in = 0f32;
        let mut next_out = 0f32;
        for _ in 0..1000 {
            let chunk = [next_in, next_in + 1.0, next_in + 2.0];
            let pushed = ring.push(&chunk);
            next_in += pushed as f32;
            let mut out = [0f32; 2];
            let popped = ring.pop(&mut out);
            for v in &out[..popped] {
                assert_eq!(*v, next_out);
                next_out += 1.0;
            }
        }
    }

    #[test]
    fn wait_for_free_returns_immediately_when_space_exists() {
        let ring = Ring::new(8);
        assert_eq!(ring.wait_for_free(4, Duration::from_millis(1)), Some(8));
    }

    #[test]
    fn wait_for_free_times_out_when_full() {
        let ring = Ring::new(2);
        ring.push(&[1.0, 2.0]);
        assert_eq!(ring.wait_for_free(1, Duration::from_millis(5)), None);
    }

    #[test]
    fn wait_for_free_wakes_when_consumer_pops() {
        let ring = Arc::new(Ring::new(2));
        ring.push(&[1.0, 2.0]);
        let r = ring.clone();
        let t = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(20));
            let mut out = [0f32; 2];
            r.pop(&mut out);
        });
        assert_eq!(ring.wait_for_free(2, Duration::from_secs(2)), Some(2));
        t.join().unwrap();
    }

    #[test]
    fn wait_for_free_returns_none_when_lost() {
        let ring = Ring::new(2);
        ring.push(&[1.0, 2.0]);
        ring.lost.store(true, Ordering::Release);
        assert_eq!(ring.wait_for_free(1, Duration::from_secs(2)), None);
    }
}
