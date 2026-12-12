//! Frame pacing, panel lifecycle and scenario rules. The host supplies timestamps in ms.
use crate::output;
use std::cell::RefCell;
#[derive(Clone, Copy, Default)]
struct Clock {
    last: f64,
    settle: f64,
    ui: f64,
    running: bool,
    theme: i32,
}
#[derive(Default)]
struct Session {
    clocks: [Clock; 3],
    seconds: f64,
    dispatch: f64,
}
thread_local! {static SESSION:RefCell<Session>=RefCell::new(Session::default());}
#[no_mangle]
pub extern "C" fn reset_clock(mode: usize) {
    SESSION.with_borrow_mut(|s| s.clocks[mode] = Clock::default())
}
const DRAW: u32 = 1;
const HUD: u32 = 2;
const MORE: u32 = 4;
#[no_mangle]
pub extern "C" fn frame(mode: usize, ts: f64, running: bool, speed: f64, theme: i32) -> u32 {
    SESSION.with_borrow_mut(|s| {
        let c = &mut s.clocks[mode];
        let map = mode == 2;
        let dt = if c.last == 0. || !c.running && running {
            0.
        } else {
            ((ts - c.last) * 0.001).clamp(0., if map { 0.15 } else { 0.075 })
        };
        c.last = ts;
        let mut flags = 0;
        if running && !map {
            c.settle = ts + 850.
        }
        if running || c.running || ts < c.settle || theme != c.theme {
            flags |= DRAW
        }
        if running || ts < c.settle {
            flags |= MORE
        }
        c.ui += dt;
        if c.running != running || c.ui >= 0.2 {
            flags |= HUD;
            c.ui = 0.
        }
        c.running = running;
        c.theme = theme;
        // A 60 Hz display alternates between 16.6 and 16.7 ms. Avoid taking two physics
        // steps just because a timestamp rounded up by a fraction of a millisecond.
        let elapsed = dt * speed;
        let max_step = if map { 0.0335 } else { 0.017 };
        let steps = if running {
            (elapsed / max_step).ceil().max(1.)
        } else {
            0.
        };
        output([dt, steps, elapsed / steps.max(1.), 1. - (-dt * 8.).exp()]);
        flags
    })
}
#[no_mangle]
pub extern "C" fn restore_time(seconds: f64) {
    SESSION.with_borrow_mut(|s| {
        s.seconds = seconds;
        s.dispatch = 0.
    })
}
#[no_mangle]
pub extern "C" fn tick(dt: f64, event: u32, next: f64, free: bool, next_week: f64) -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.seconds += dt;
        s.dispatch += dt;
        let mut flags = 0;
        if event < 23 && s.seconds >= next {
            flags |= 1
        }
        if s.dispatch >= 0.4 {
            flags |= 2;
            s.dispatch = 0.
        }
        if !free && s.seconds >= next_week {
            flags |= 4
        }
        output([s.seconds]);
        flags
    })
}
#[no_mangle]
pub extern "C" fn expand_region(event: u32, level: u32, fleet: u32, free: bool, next: f64) -> bool {
    let growth = level < 4 && (event + 1) % 4 == 0;
    let size = if free {
        (4 + (event + 1) / 3).min(12)
    } else {
        fleet
    };
    output([
        (event + 1) as f64,
        (level + u32::from(growth)) as f64,
        size as f64,
        next + 30.,
    ]);
    growth
}
#[no_mangle]
pub extern "C" fn reward(choice: u32, rails: u32, bridges: u32, express: u32, fleet: u32) {
    let (a, b, c, d) = match choice {
        0 => (10, 0, 0, 0), // weekly grant
        1 => (10, 2, 0, 0),
        2 if fleet < 12 => (2, 1, 0, 1),
        2 => (6, 2, 0, 0),
        3 => (3, 1, 6, 0),
        _ => (0, 0, 0, 0),
    };
    output([
        (rails + a) as f64,
        (bridges + b) as f64,
        (express + c) as f64,
        (fleet + d) as f64,
    ])
}
// Clamp the camera to the visible region, including portrait viewports.
#[no_mangle]
pub extern "C" fn viewport(
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    cx: f64,
    cy: f64,
    width: f64,
    height: f64,
    zoom: f64,
) {
    let scale = (width / w).min(height / h) * zoom;
    let a = width / scale / 2.;
    let b = height / scale / 2.;
    let axis = |v: f64, origin: f64, size: f64, half: f64| {
        if 2. * half >= size {
            origin + size / 2.
        } else {
            v.clamp(origin + half, origin + size - half)
        }
    };
    let u = axis(cx, x, w, a);
    let v = axis(cy, y, h, b);
    output([u, v, u - a, v - b, 2. * a, 2. * b]);
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_catchup() {
        reset_clock(0);
        assert_eq!(frame(0, 100., false, 1., 1) & MORE, 0);
        frame(0, 5000., true, 1., 1);
        crate::OUTPUT.with_borrow(|out| assert_eq!(out[0], 0.));
        frame(0, 5016.7, true, 1., 1);
        crate::OUTPUT.with_borrow(|out| assert_eq!(out[1], 1.));
    }
    #[test]
    fn week_and_region() {
        restore_time(59.99);
        assert_eq!(tick(0.02, 1, 60., false, 60.), 5);
        assert!(expand_region(3, 0, 4, true, 120.));
        reward(2, 20, 2, 4, 12);
        crate::OUTPUT.with_borrow(|out| assert_eq!(&out[..4], &[26., 4., 4., 12.]));
    }
}
