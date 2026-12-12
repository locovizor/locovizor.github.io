//! Square and hexagonal cell geometry, turnout routing and forward reservations.
use crate::output;
use std::cell::RefCell;
use std::f64::consts::{FRAC_PI_2, PI};
const DX: [i32; 6] = [0, 1, 0, -1, 1, -1];
const DY: [i32; 6] = [-1, 0, 1, 0, -1, 1];
const OPP: [i32; 6] = [2, 3, 0, 1, 5, 4];
#[derive(Clone, Copy)]
struct Position {
    cell: usize,
    from: i32,
    to: i32,
    d: f64,
}
impl Position {
    fn send(self) {
        output([self.cell as f64, self.from as f64, self.to as f64, self.d])
    }
}
fn port(dir: i32, hex: bool) -> [f64; 2] {
    if dir < 0 {
        return [0., 0.];
    }
    let (a, b) = (DX[dir as usize] as f64, DY[dir as usize] as f64);
    if hex {
        [18. * (a + b / 2.), 9. * 3_f64.sqrt() * b]
    } else {
        [25. * a, 25. * b]
    }
}
struct Curve {
    points: Vec<[f64; 3]>,
    length: f64,
    arc: Option<(f64, f64, f64, f64)>,
}
impl Curve {
    fn new(f: i32, t: i32, hex: bool) -> Self {
        let a = port(f, hex);
        let b = port(t, hex);
        if !hex && f >= 0 && t >= 0 && f != t && OPP[f as usize] != t {
            let x = a[0] + b[0];
            let y = a[1] + b[1];
            let angle = (a[1] - y).atan2(a[0] - x);
            let mut delta = (b[1] - y).atan2(b[0] - x) - angle;
            if delta > PI {
                delta -= 2. * PI
            }
            if delta <= -PI {
                delta += 2. * PI
            }
            return Self {
                length: 25. * FRAC_PI_2,
                points: vec![],
                arc: Some((x, y, angle, delta)),
            };
        }
        let mut points = vec![[a[0], a[1], 0.]];
        let mut len = 0.;
        let n = if hex { 24 } else { 1 };
        for j in 1..=n {
            let v = j as f64 / n as f64;
            let u = 1. - v;
            let (left, right) = if hex && f >= 0 && t >= 0 {
                (u * u, v * v)
            } else {
                (u, v)
            };
            let (x, y) = (left * a[0] + right * b[0], left * a[1] + right * b[1]);
            let p = points[j - 1];
            len += ((x - p[0]).powi(2) + (y - p[1]).powi(2)).sqrt();
            points.push([x, y, len])
        }
        Self {
            length: len,
            points,
            arc: None,
        }
    }
    fn pose(&self, d: f64) -> [f64; 3] {
        let d = d.clamp(0., self.length);
        if let Some((x, y, a, delta)) = self.arc {
            let ang = a + delta * d / self.length;
            return [
                25. + x + 25. * ang.cos(),
                25. + y + 25. * ang.sin(),
                (ang + delta.signum() * FRAC_PI_2).to_degrees(),
            ];
        }
        let i = self
            .points
            .partition_point(|p| p[2] < d)
            .clamp(1, self.points.len() - 1);
        let [x, y, l] = self.points[i - 1];
        let [u, v, h] = self.points[i];
        let k = (d - l) / (h - l).max(1e-10);
        [
            25. + x + (u - x) * k,
            25. + y + (v - y) * k,
            (v - y).atan2(u - x).to_degrees(),
        ]
    }
}
struct Grid {
    cols: usize,
    rows: usize,
    hex: bool,
    curves: Vec<Curve>,
    routes: Vec<[i32; 6]>,
    occupied: Vec<u32>,
    claims: Vec<bool>,
    obstacle: i32,
}
impl Grid {
    fn new() -> Self {
        let mut curves = vec![];
        for h in [false, true] {
            for f in -1..6 {
                for t in -1..6 {
                    curves.push(Curve::new(f, t, h))
                }
            }
        }
        Self {
            cols: 0,
            rows: 0,
            hex: false,
            curves,
            routes: vec![],
            occupied: vec![],
            claims: vec![],
            obstacle: -1,
        }
    }
    fn curve(&self, f: i32, t: i32) -> &Curve {
        &self.curves[(if self.hex { 49 } else { 0 }) + ((f + 1) * 7 + t + 1) as usize]
    }
    fn adjacent(&self, k: usize, dir: i32) -> Option<usize> {
        if dir < 0 {
            return None;
        }
        let (r, c) = (
            (k / self.cols) as i32 + DY[dir as usize],
            (k % self.cols) as i32 + DX[dir as usize],
        );
        if r < 0 || c < 0 || r >= self.rows as i32 || c >= self.cols as i32 {
            return None;
        }
        Some(r as usize * self.cols + c as usize)
    }
    fn cross(&self, pos: &mut Position) -> i32 {
        let Some(k) = self.adjacent(pos.cell, pos.to) else {
            return 1;
        };
        let f = OPP[pos.to as usize];
        let t = self.routes[k][f as usize];
        if t == -2 {
            return 2;
        }
        *pos = Position {
            cell: k,
            from: f,
            to: t,
            d: 0.,
        };
        0
    }
    fn step(&self, pos: &mut Position, ds: f64) -> i32 {
        let mut d = pos.d + ds;
        for _ in 0..8 {
            if d < 0. {
                let Some(k) = self.adjacent(pos.cell, pos.from) else {
                    return 1;
                };
                let t = OPP[pos.from as usize];
                let Some(f) = self.routes[k].iter().position(|&n| n == t) else {
                    return 1;
                };
                pos.cell = k;
                pos.from = f as i32;
                pos.to = t;
                d += self.curve(pos.from, pos.to).length;
            } else {
                let l = self.curve(pos.from, pos.to).length;
                if d < l {
                    pos.d = d;
                    return 0;
                }
                pos.d = l;
                let code = self.cross(pos);
                if code != 0 {
                    return code;
                }
                d -= l;
            }
        }
        1
    }
    fn plan(&mut self, owner: usize, mut p: Position, max: f64, frac: f64) {
        let mut d = 0.;
        let inf = f64::INFINITY;
        for _ in 0..64 {
            let occ = self.occupied[p.cell];
            let me = 1u32 << owner;
            if self.obstacle == p.cell as i32
                || occ & !me != 0
                || (occ & me == 0 && self.claims[p.cell])
            {
                output([(d - frac).max(0.), p.cell as f64, inf, 0.]);
                return;
            }
            self.claims[p.cell] = true;
            d += (self.curve(p.from, p.to).length - p.d).max(0.);
            if d > max {
                break;
            }
            let code = self.cross(&mut p);
            if code != 0 {
                output([inf, -1., (d - frac).max(0.), code as f64]);
                return;
            }
            if d >= max {
                break;
            }
        }
        output([inf, -1., inf, 0.])
    }
}
thread_local! {static GRID: RefCell<Grid>=RefCell::new(Grid::new());}
#[no_mangle]
pub extern "C" fn grid_init(cols: usize, rows: usize, hex: bool) {
    GRID.with_borrow_mut(|g| {
        g.cols = cols;
        g.rows = rows;
        g.hex = hex;
        g.routes.resize(cols * rows, [-2; 6]);
        g.occupied.resize(cols * rows, 0);
        g.claims.resize(cols * rows, false)
    })
}
#[no_mangle]
pub extern "C" fn grid_cell(k: usize, ports: u32, used: u32, pair: i32, second: i32) {
    GRID.with_borrow_mut(|g| {
        let links = &mut g.routes[k];
        for (i, t) in links.iter_mut().enumerate() {
            *t = if ports & (1 << i) == 0 || used & (1 << i) != 0 {
                -2
            } else {
                -1
            }
        }
        for link in [pair, second] {
            if link < 0 {
                continue;
            }
            let (a, b) = (link / 8, link % 8);
            links[a as usize] = b;
            links[b as usize] = a;
        }
    })
}
#[no_mangle]
pub extern "C" fn grid_exit(k: usize, f: usize) -> i32 {
    GRID.with_borrow(|g| g.routes[k][f])
}
#[no_mangle]
pub extern "C" fn grid_length(f: i32, t: i32) -> f64 {
    GRID.with_borrow(|g| g.curve(f, t).length)
}
#[no_mangle]
pub extern "C" fn grid_pose(f: i32, t: i32, d: f64) {
    GRID.with_borrow(|g| output(g.curve(f, t).pose(d)))
}
#[no_mangle]
pub extern "C" fn grid_step(cell: usize, from: i32, to: i32, d: f64, ds: f64) -> i32 {
    let mut pos = Position { cell, from, to, d };
    let status = GRID.with_borrow(|g| g.step(&mut pos, ds));
    pos.send();
    status
}
#[no_mangle]
pub extern "C" fn grid_begin(obstacle: i32) {
    GRID.with_borrow_mut(|g| {
        g.occupied.fill(0);
        g.claims.fill(false);
        g.obstacle = obstacle
    })
}
#[no_mangle]
pub extern "C" fn grid_occupy(owner: usize, k: usize) {
    GRID.with_borrow_mut(|g| g.occupied[k] |= 1 << owner)
}
#[no_mangle]
pub extern "C" fn grid_plan(
    owner: usize,
    cell: usize,
    from: i32,
    to: i32,
    d: f64,
    max: f64,
    frac: f64,
) {
    GRID.with_borrow_mut(|g| g.plan(owner, Position { cell, from, to, d }, max, frac))
}
#[no_mangle]
pub extern "C" fn grid_clearance(
    owner: usize,
    cell: usize,
    from: i32,
    to: i32,
    d: f64,
    max: f64,
) -> f64 {
    GRID.with_borrow(|g| {
        let mut p = Position { cell, from, to, d };
        let mut distance = 2.;
        while distance <= max {
            let code = g.step(&mut p, 2.);
            if code == 1 {
                return -distance;
            }
            if code != 0
                || g.obstacle == p.cell as i32
                || g.occupied[p.cell] != 0 && g.occupied[p.cell] & (1 << owner) == 0
            {
                return distance;
            }
            distance += 2.;
        }
        max
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn joints() {
        let arc = Curve::new(0, 1, false);
        let end = arc.pose(arc.length);
        assert!((end[0] - 50.).abs() < 1e-7 && (end[1] - 25.).abs() < 1e-7);
        let h = Curve::new(3, 1, true);
        assert!((h.length - 36.).abs() < 1e-7)
    }
    #[test]
    fn crossing() {
        grid_init(3, 1, false);
        grid_cell(0, 10, 10, 25, -1);
        grid_cell(1, 10, 10, 25, -1);
        grid_cell(2, 8, 0, -1, -1);
        GRID.with_borrow(|g| {
            let mut pos = Position {
                cell: 0,
                from: 3,
                to: 1,
                d: 49.,
            };
            assert_eq!(g.step(&mut pos, 2.), 0);
            assert_eq!((pos.cell, pos.d), (1, 1.));
            assert_eq!(g.step(&mut pos, -2.), 0);
            assert_eq!((pos.cell, pos.d), (0, 49.));
            assert_eq!(g.step(&mut pos, 100.), 1)
        })
    }
}
