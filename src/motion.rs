//! Arc-length sampling for the train and its wagons. Each active leg has one reusable path.
use std::cell::RefCell;
pub type Point = [f64; 2];
fn toward([x, y]: Point, [u, v]: Point) -> Point {
    let (a, b) = (u - x, v - y);
    let r = 14. / (a * a + b * b).sqrt().max(1e-9);
    [x + a * r, y + b * r]
}
#[derive(Clone, Copy)]
struct Sample {
    p: Point,
    d: f64,
    edge: usize,
}
#[derive(Default)]
pub struct Motion {
    samples: Vec<Sample>,
    lanes: Vec<(f64, f64)>,
    length: f64,
}
impl Motion {
    fn add(&mut self, p: Point, edge: usize) {
        if let Some(last) = self.samples.last() {
            let (dx, dy) = (p[0] - last.p[0], p[1] - last.p[1]);
            let delta = (dx * dx + dy * dy).sqrt();
            if delta <= 1e-6 {
                return;
            }
            self.length += delta;
        }
        self.samples.push(Sample {
            p,
            d: self.length,
            edge,
        });
    }
    pub fn new(points: &[Point], wide: &[bool]) -> Self {
        let mut m = Self::default();
        if points.len() < 2 {
            return m;
        }
        m.add(points[0], 0);
        for (i, p) in points.windows(3).enumerate() {
            let (a, b, c) = (toward(p[1], p[0]), p[1], toward(p[1], p[2]));
            m.add(a, i);
            for j in 1..=12 {
                let t = j as f64 / 12.;
                let u = 1. - t;
                let axis = |k: usize| u * u * a[k] + 2. * u * t * b[k] + t * t * c[k];
                m.add([axis(0), axis(1)], i + usize::from(j > 6));
            }
        }
        m.add(points[points.len() - 1], points.len() - 2);
        for p in m.samples.windows(2) {
            if !wide[p[1].edge] {
                continue;
            }
            if let Some(last) = m.lanes.last_mut() {
                if last.1 == p[0].d {
                    last.1 = p[1].d;
                    continue;
                }
            }
            m.lanes.push((p[0].d, p[1].d));
        }
        m
    }
    fn at(&self, d: f64) -> Point {
        let i = self.samples.partition_point(|p| p.d <= d);
        if i == 0 {
            return self.samples[0].p;
        }
        let a = self.samples[i - 1];
        if i == self.samples.len() {
            return a.p;
        }
        let b = self.samples[i];
        let f = (d - a.d) / (b.d - a.d);
        [
            a.p[0] + (b.p[0] - a.p[0]) * f,
            a.p[1] + (b.p[1] - a.p[1]) * f,
        ]
    }
    fn pose(&self, d: f64, lanes: bool) -> [f64; 3] {
        let [x, y] = self.at(d);
        let a = self.at(d - 2.);
        let b = self.at(d + 2.);
        let (u, v) = (b[0] - a[0], b[1] - a[1]);
        let offset = if lanes {
            let i = self.lanes.partition_point(|&(_, end)| end < d);
            self.lanes
                .get(i)
                .map_or(0., |&(l, r)| 6. * ((d - l).min(r - d) * 0.1).clamp(0., 1.))
        } else {
            0.
        };
        let k = offset / (u * u + v * v).sqrt().max(1e-9);
        [x - v * k, y + u * k, v.atan2(u).to_degrees()]
    }
    pub fn clear(&self, other: &Self) -> bool {
        let probes = |m: &Motion| {
            let mut out = Vec::new();
            let mut d = 19.;
            while d <= m.length - 19. {
                out.push(m.pose(d, true));
                d += 1.5
            }
            out
        };
        let b = probes(other);
        probes(self).iter().all(|[x, y, _]| {
            b.iter()
                .all(|[u, v, _]| (x - u).powi(2) + (y - v).powi(2) >= 10.5 * 10.5)
        })
    }
}
#[derive(Default)]
struct Pool {
    slots: Vec<Option<Motion>>,
    points: Vec<Point>,
    wide: Vec<bool>,
}
thread_local! { static POOL:RefCell<Pool>=RefCell::new(Pool::default()); }
#[no_mangle]
pub extern "C" fn motion_point(x: f64, y: f64, wide: bool) {
    POOL.with_borrow_mut(|pool| {
        pool.points.push([x, y]);
        pool.wide.push(wide)
    });
}
#[no_mangle]
pub extern "C" fn motion_new() -> usize {
    POOL.with_borrow_mut(|p| {
        let m = Motion::new(&p.points, &p.wide);
        p.points.clear();
        p.wide.clear();
        super::output([m.length, m.samples.len() as f64]);
        if let Some(i) = p.slots.iter().position(Option::is_none) {
            p.slots[i] = Some(m);
            i
        } else {
            p.slots.push(Some(m));
            p.slots.len() - 1
        }
    })
}
#[no_mangle]
pub extern "C" fn motion_free(id: usize) {
    POOL.with_borrow_mut(|p| p.slots[id] = None)
}
#[no_mangle]
pub extern "C" fn motion_reset() {
    POOL.with_borrow_mut(|p| p.slots.clear())
}
#[no_mangle]
pub extern "C" fn motion_pose(id: usize, d: f64, lanes: bool) {
    POOL.with_borrow(|p| super::output(p.slots[id].as_ref().unwrap().pose(d, lanes)));
}
#[no_mangle]
pub extern "C" fn motion_edge(id: usize, d: f64) -> i32 {
    POOL.with_borrow(|p| {
        let m = p.slots[id].as_ref().unwrap();
        if d < 0. || d >= m.length {
            return -1;
        }
        m.samples[m.samples.partition_point(|p| p.d <= d)].edge as i32
    })
}
#[no_mangle]
pub extern "C" fn motion_clear(a: usize, b: usize) -> bool {
    POOL.with_borrow(|p| {
        p.slots[a]
            .as_ref()
            .unwrap()
            .clear(p.slots[b].as_ref().unwrap())
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn two_directions() {
        let a = Motion::new(&[[0., 0.], [40., 0.], [80., 0.]], &[true, true]);
        assert_eq!(a.pose(40., true), [40., 6., 0.]);
        assert_eq!(a.pose(80., true), [80., 0., 0.]);
        assert_eq!(a.pose(20., false), [20., 0., 0.]);
    }
}
