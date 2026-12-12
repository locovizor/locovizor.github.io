//! Shared train physics and collision geometry for the preset and the track editor.
use crate::output;
use std::cell::RefCell;
mod builder;

#[no_mangle]
pub extern "C" fn brake(cars: f64) -> f64 {
    190. / (1. + (cars - 1.) * 0.08)
}
#[no_mangle]
pub extern "C" fn drive(
    cars: f64,
    v: f64,
    max: f64,
    throttle: f64,
    clearance: f64,
    dt: f64,
    editor: bool,
) -> bool {
    let dec = brake(cars);
    let acc = 68. / (1. + (cars - 1.) * 0.11);
    let limit = (2. * dec * 0.7 * (clearance - 12.).max(0.)).sqrt();
    let target = (throttle / 100. * max).min(limit);
    let next = if v < target {
        target.min(v + acc * dt)
    } else {
        target.max(v - dec * dt)
    };
    let avg = if editor || next > v {
        (next + v) / 2.
    } else {
        next
    };
    output([next, avg * dt]);
    throttle > 0. && limit < 3.
}
#[no_mangle]
pub extern "C" fn overlap(dx: f64, dy: f64, angle: f64, other: f64, pad: f64) -> f64 {
    if dx * dx + dy * dy > (22. + 2. * pad).powi(2) {
        return 0.;
    }
    let (ay, ax) = angle.to_radians().sin_cos();
    let (by, bx) = other.to_radians().sin_cos();
    let mut depth = f64::INFINITY;
    for (u, v) in [(ax, ay), (-ay, ax), (bx, by), (-by, bx)] {
        let radius = |x: f64, y: f64| 9. * (u * x + v * y).abs() + 4.5 * (-u * y + v * x).abs();
        depth = depth.min(radius(ax, ay) + radius(bx, by) + pad - (dx * u + dy * v).abs());
        if depth <= 0. {
            return 0.;
        }
    }
    depth
}

#[derive(Default)]
struct Track {
    len: f64,
    blocks: usize,
    points: Vec<[f64; 3]>,
}
#[derive(Clone, Copy)]
struct State {
    t: usize,
    s: f64,
}
type Bucket = Vec<(usize, f64, f64)>;
struct Preset {
    tracks: [Track; 4],
    joins: [f64; 4],
    buckets: Vec<Bucket>,
    active: Vec<usize>,
    obstacle: Option<(i32, f64, f64)>,
}
fn bucket(x: f64, y: f64) -> usize {
    (x / 24.).floor().clamp(0., 36.) as usize
        + 40 * ((y / 24.).floor().clamp(0., 21.) as usize)
        + 41
}
fn wrap(a: f64) -> f64 {
    if a > 180. {
        a - 360.
    } else if a < -180. {
        a + 360.
    } else {
        a
    }
}
impl Preset {
    fn new() -> Self {
        Self {
            tracks: Default::default(),
            joins: [0.; 4],
            buckets: vec![vec![]; 40 * 25],
            active: vec![],
            obstacle: None,
        }
    }
    fn advance(&self, state: &mut State, ds: f64, flags: u32) {
        let t = state.t;
        let s = state.s;
        let n = s + ds;
        let len = self.tracks[t].len;
        if t >= 2 {
            if n >= len {
                state.t = 3 - t;
                state.s = (self.joins[(t - 2) * 2 + 1] + n - len) % self.tracks[state.t].len;
            } else if n < 0. {
                state.t = t - 2;
                state.s = (self.joins[(t - 2) * 2] + n).rem_euclid(self.tracks[state.t].len);
            } else {
                state.s = n
            }
            return;
        }
        let exit = self.joins[2 * t];
        let entry = self.joins[2 * (1 - t) + 1];
        if flags & (1 << t) != 0 && s < exit && n >= exit {
            state.t = t + 2;
            state.s = n - exit
        } else if flags & (1 << (1 - t)) != 0 && s >= entry && n < entry {
            state.t = 3 - t;
            state.s = (self.tracks[state.t].len + n - entry).max(0.)
        } else {
            state.s = if n >= len {
                n - len
            } else if n < 0. {
                n + len
            } else {
                n
            }
        }
    }
    fn sample(&self, st: State) -> [f64; 5] {
        let track = &self.tracks[st.t];
        let s = if st.s < 0. || st.t < 2 && st.s >= track.len {
            st.s.rem_euclid(track.len)
        } else {
            st.s.min(track.len)
        };
        let i = ((s / 2.) as usize).min(track.points.len() - 2);
        let d = i as f64 * 2.;
        let u = ((s - d) / (track.len - d).min(2.)).clamp(0., 1.);
        let a = track.points[i];
        let b = track.points[i + 1];
        let block = (((s / track.len) * track.blocks as f64) as usize).min(track.blocks - 1);
        [
            a[0] + (b[0] - a[0]) * u,
            a[1] + (b[1] - a[1]) * u,
            wrap(a[2] + wrap(b[2] - a[2]) * u),
            s,
            (st.t * 16 + block) as f64,
        ]
    }
    fn blocked(&self, owner: usize, x: f64, y: f64, key: i32) -> bool {
        if let Some((id, u, v)) = self.obstacle {
            if key == id || (x - u).powi(2) + (y - v).powi(2) < 22. * 22. {
                return true;
            }
        }
        let k = bucket(x, y);
        for j in [k - 40, k, k + 40] {
            for cell in &self.buckets[j - 1..=j + 1] {
                for &(i, u, v) in cell {
                    if i != owner && (x - u).powi(2) + (y - v).powi(2) < 24. * 24. {
                        return true;
                    }
                }
            }
        }
        false
    }
    fn merge(&self, st: State, flags: u32) -> bool {
        for j in 0..2 {
            if flags & (1 << j) == 0 {
                continue;
            }
            let length = self.tracks[st.t].len;
            if st.t == j + 2 && length - st.s <= 76. {
                return true;
            }
            if st.t == 1 - j && (self.joins[2 * j + 1] - st.s + length) % length <= 76. {
                return true;
            }
        }
        false
    }
}
thread_local! {static PRESET:RefCell<Preset>=RefCell::new(Preset::new());}
#[no_mangle]
pub extern "C" fn preset_track(t: usize, len: f64, blocks: usize) {
    PRESET.with_borrow_mut(|p| {
        p.tracks[t] = Track {
            len,
            blocks,
            points: vec![],
        }
    })
}
#[no_mangle]
pub extern "C" fn preset_point(t: usize, x: f64, y: f64, a: f64) {
    PRESET.with_borrow_mut(|p| p.tracks[t].points.push([x, y, a]))
}
#[no_mangle]
pub extern "C" fn preset_joins(a: f64, b: f64, c: f64, d: f64) {
    PRESET.with_borrow_mut(|p| p.joins = [a, b, c, d])
}
#[no_mangle]
pub extern "C" fn preset_next(t: usize, s: f64, ds: f64, flags: u32) {
    let mut st = State { t, s };
    PRESET.with_borrow(|p| p.advance(&mut st, ds, flags));
    output([st.t as f64, st.s])
}
#[no_mangle]
pub extern "C" fn preset_pose(t: usize, s: f64) {
    PRESET.with_borrow(|p| output(p.sample(State { t, s })))
}
#[no_mangle]
pub extern "C" fn preset_begin(obs: i32, x: f64, y: f64) {
    PRESET.with_borrow_mut(|p| {
        for k in p.active.drain(..) {
            p.buckets[k].clear()
        }
        p.obstacle = if obs >= 0 { Some((obs, x, y)) } else { None };
    })
}
#[no_mangle]
pub extern "C" fn preset_occupy(owner: usize, x: f64, y: f64) {
    PRESET.with_borrow_mut(|p| {
        let k = bucket(x, y);
        if p.buckets[k].is_empty() {
            p.active.push(k)
        }
        p.buckets[k].push((owner, x, y));
    })
}
#[no_mangle]
pub extern "C" fn preset_plan(
    owner: usize,
    t: usize,
    s: f64,
    max: f64,
    flags: u32,
    merges: u32,
) -> f64 {
    PRESET.with_borrow(|p| {
        let mut st = State { t, s };
        let mut d = 2.;
        while d <= max {
            p.advance(&mut st, 2., flags);
            let [x, y, _, _, k] = p.sample(st);
            if p.blocked(owner, x, y, k as i32) || p.merge(st, merges) {
                output([k]);
                return d;
            }
            d += 2.;
        }
        output([-1.]);
        f64::INFINITY
    })
}
#[no_mangle]
pub extern "C" fn choose_switch(
    old: bool,
    fresh: bool,
    d: f64,
    straight: f64,
    branch: f64,
    length: f64,
    less_busy: bool,
) -> bool {
    let safe = branch >= d + length + 24.;
    let main = straight >= d + 45.;
    match (safe, main) {
        (false, true) => false,
        (true, false) => true,
        (true, true) if fresh => less_busy || branch > straight + 25.,
        (false, false) if straight > branch + 35. => false,
        _ => old,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stop_and_go() {
        assert!(!drive(3., 0., 120., 55., f64::INFINITY, 0.01, false));
        assert!(drive(3., 20., 120., 55., 8., 0.01, false));
        assert!(brake(1.) > brake(6.));
    }
    #[test]
    fn clearance() {
        assert!(overlap(10., 0., 0., 0., 0.) > 0.);
        assert_eq!(overlap(20., 0., 0., 0., 0.), 0.);
    }
    #[test]
    fn exit_and_merge() {
        let mut p = Preset::new();
        p.tracks[0].len = 300.;
        p.tracks[1].len = 200.;
        p.tracks[2].len = 40.;
        p.joins = [30., 52., 90., 125.];
        let mut st = State { t: 0, s: 29. };
        p.advance(&mut st, 2., 1);
        assert_eq!((st.t, st.s), (2, 1.));
        p.advance(&mut st, 40., 1);
        assert_eq!((st.t, st.s), (1, 53.));
    }
}
