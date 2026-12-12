//! Signed distances, shoreline clearance and continuous biome fields.
use std::cell::RefCell;
type P = [f64; 2];
const SLOTS: usize = 512;
const SIZE: usize = 64;
thread_local! {
    // Immutable polylines. The host maintains the small ring cache and writes each shape once.
    static SHAPES: RefCell<[[P;SIZE];SLOTS]> = const { RefCell::new([[[0.;2];SIZE];SLOTS]) };
}
#[no_mangle]
pub extern "C" fn shapes_ptr() -> *mut [P; SIZE] {
    SHAPES.with_borrow_mut(|v| v.as_mut_ptr())
}
fn segment([x, y]: P, [a, b]: P, [u, v]: P) -> f64 {
    let (dx, dy) = (u - a, v - b);
    let len = dx * dx + dy * dy;
    let t = if len > 0. {
        (((x - a) * dx + (y - b) * dy) / len).clamp(0., 1.)
    } else {
        0.
    };
    let (rx, ry) = (x - a - t * dx, y - b - t * dy);
    rx * rx + ry * ry
}
fn signed(p: P, points: &[P], closed: bool) -> f64 {
    let [x, y] = p;
    let mut d = f64::INFINITY;
    let mut inside = false;
    if points.is_empty() {
        return d;
    }
    let mut a = if closed {
        points[points.len() - 1]
    } else {
        points[0]
    };
    for &b in &points[(!closed as usize)..] {
        if closed
            && (a[1] > y) != (b[1] > y)
            && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]
        {
            inside = !inside;
        }
        d = d.min(segment(p, a, b));
        a = b;
    }
    if inside {
        -d.sqrt()
    } else {
        d.sqrt()
    }
}
fn cross(a: P, b: P, c: P) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}
fn gap2(a: P, b: P, c: P, d: P) -> f64 {
    if cross(a, b, c) * cross(a, b, d) < 0. && cross(c, d, a) * cross(c, d, b) < 0. {
        return 0.;
    }
    segment(a, c, d)
        .min(segment(b, c, d))
        .min(segment(c, a, b))
        .min(segment(d, a, b))
}
fn gap(a: &[P], b: &[P]) -> f64 {
    if a.is_empty() || b.is_empty() {
        return f64::INFINITY;
    }
    if signed(a[0], b, true) <= 0. || signed(b[0], a, true) <= 0. {
        return 0.;
    }
    let mut best = f64::INFINITY;
    let mut u = a[a.len() - 1];
    for &v in a {
        let mut s = b[b.len() - 1];
        for &t in b {
            best = best.min(gap2(u, v, s, t));
            if best == 0. {
                return 0.;
            }
            s = t;
        }
        u = v;
    }
    best.sqrt()
}
#[no_mangle]
pub extern "C" fn distance(x: f64, y: f64, i: usize, n: usize, closed: bool) -> f64 {
    SHAPES.with_borrow(|a| signed([x, y], &a[i][..n], closed))
}
#[no_mangle]
pub extern "C" fn polygon_gap(i: usize, n: usize, j: usize, m: usize) -> f64 {
    SHAPES.with_borrow(|a| gap(&a[i][..n], &a[j][..m]))
}
#[no_mangle]
pub extern "C" fn dry(i: usize, n: usize, j: usize, m: usize, margin: f64) -> bool {
    SHAPES.with_borrow(|shapes| {
        let p = &shapes[i][..n];
        let r = &shapes[j][..m];
        let (mut l, mut b, mut h, mut t) = (
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        );
        for &[x, y] in p {
            l = l.min(x);
            b = b.min(y);
            h = h.max(x);
            t = t.max(y);
        }
        for pair in r.windows(2) {
            let (a, c) = (pair[0], pair[1]);
            if a[0].max(c[0]) + margin < l
                || a[0].min(c[0]) - margin > h
                || a[1].max(c[1]) + margin < b
                || a[1].min(c[1]) - margin > t
            {
                continue;
            }
            if signed(a, p, true) <= 0. || signed(c, p, true) <= 0. {
                return false;
            }
            for k in 0..n {
                if gap2(p[k], p[(k + 1) % n], a, c) < margin * margin {
                    return false;
                }
            }
        }
        true
    })
}
#[derive(Default)]
struct Terrain {
    zones: Vec<(usize, Vec<P>)>,
    values: Vec<[f64; 3]>,
    loops: Vec<[i32; 2]>,
}
thread_local! { static FIELD:RefCell<Terrain> = RefCell::new(Terrain::default()); }
#[no_mangle]
pub extern "C" fn clear_zones() {
    FIELD.with_borrow_mut(|f| f.zones.clear())
}
#[no_mangle]
pub extern "C" fn add_zone(kind: usize, i: usize, n: usize) {
    let poly = SHAPES.with_borrow(|a| a[i][..n].to_vec());
    FIELD.with_borrow_mut(|f| f.zones.push((kind, poly)));
}
fn hash(x: i32, y: i32, seed: u32) -> f64 {
    let mut n = ((x + 101) as u32).wrapping_mul(374761393)
        ^ ((y + 103) as u32).wrapping_mul(668265263)
        ^ seed;
    n = (n ^ (n >> 13)).wrapping_mul(1274126177);
    (n ^ (n >> 16)) as f64 / 4294967296.
}
fn noise(x: f64, y: f64, scale: f64, salt: i32, seed: u32) -> f64 {
    let (x, y) = (x / scale, y / scale);
    let (a, b) = (x.floor() as i32, y.floor() as i32);
    let smooth = |t: f64| t * t * (3. - 2. * t);
    let (u, v) = (smooth(x - x.floor()), smooth(y - y.floor()));
    let row = |j| {
        let l = hash(a + salt, j, seed);
        l + (hash(a + salt + 1, j, seed) - l) * u
    };
    let lo = row(b);
    lo + (row(b + 1) - lo) * v
}
const W: usize = 75;
const H: usize = 49;
const STEP: f64 = 0.75;
fn point(i: usize) -> P {
    [-14. + (i % W) as f64 * STEP, -9. + (i / W) as f64 * STEP]
}
#[no_mangle]
pub extern "C" fn terrain(seed: u32) {
    FIELD.with_borrow_mut(|f| {
        f.values.clear();
        for i in 0..W * H {
            let [x, y] = point(i);
            let mut d = [100.0_f64; 3];
            for (k, z) in &f.zones {
                d[*k] = d[*k].min(signed([x, y], z, true))
            }
            let [g, r, m] = d.map(|v| (-((v + 0.4).max(0.).powi(2)) / 15.).exp());
            let n = (noise(x, y, 5., 381, seed) - 0.5) * 0.36
                + (noise(x, y, 2.8, 691, seed) - 0.5) * 0.12;
            f.values.push([
                g - 0.30 * r - 0.13 * m + n,
                r - 0.33 * g - 0.14 * m - n * 0.65,
                m - 0.25 * g - 0.22 * r + n * 0.7,
            ]);
        }
    })
}
// Interior triangle edges cancel. Keep insertion order so identical seeds produce identical paths.
#[no_mangle]
pub extern "C" fn contours(kind: usize, threshold: f64) -> usize {
    use std::collections::HashMap;
    FIELD.with_borrow_mut(|f| {
        type Key = [i32; 2];
        let mut segments = Vec::new();
        let mut links = HashMap::<(Key, Key), usize>::new();
        let quant = |p: P| p.map(|v| (v * 4000. + 0.5).floor() as i32);
        for j in 0..H - 1 {
            for i in 0..W - 1 {
                let a = j * W + i;
                for tri in [[a, a + 1, a + W + 1], [a, a + W + 1, a + W]] {
                    let mut poly = [[0; 2]; 4];
                    let mut len = 0;
                    for k in 0..3 {
                        let (u, v) = (tri[k], tri[(k + 1) % 3]);
                        let (s, t) = (f.values[u][kind], f.values[v][kind]);
                        if s >= threshold {
                            poly[len] = quant(point(u));
                            len += 1
                        }
                        if (s >= threshold) != (t >= threshold) {
                            let w = (threshold - s) / (t - s);
                            let ([x, y], [xx, yy]) = (point(u), point(v));
                            poly[len] = quant([x + (xx - x) * w, y + (yy - y) * w]);
                            len += 1;
                        }
                    }
                    for k in 0..len {
                        let (u, v) = (poly[k], poly[(k + 1) % len]);
                        if u == v {
                            continue;
                        }
                        if links.remove(&(v, u)).is_none() {
                            links.insert((u, v), segments.len());
                            segments.push((u, v));
                        }
                    }
                }
            }
        }
        let mut next = HashMap::<Key, Vec<Key>>::new();
        for (i, &(u, v)) in segments.iter().enumerate() {
            if links.get(&(u, v)) == Some(&i) {
                next.entry(u).or_default().push(v)
            }
        }
        f.loops.clear();
        for (u, v) in segments {
            if links.remove(&(u, v)).is_none() {
                continue;
            }
            let start = f.loops.len();
            f.loops.push(u);
            let mut at = v;
            while at != u {
                f.loops.push(at);
                let Some(&to) = next
                    .get(&at)
                    .and_then(|ns| ns.iter().find(|&&n| links.remove(&(at, n)).is_some()))
                else {
                    break;
                };
                at = to;
            }
            if at == u && f.loops.len() - start >= 3 {
                f.loops.push([i32::MIN, 0])
            } else {
                f.loops.truncate(start)
            }
        }
        f.loops.len()
    })
}
#[no_mangle]
pub extern "C" fn contours_ptr() -> *const [i32; 2] {
    FIELD.with_borrow(|f| f.loops.as_ptr())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clearance() {
        let a = [[0., 0.], [2., 0.], [2., 2.], [0., 2.]];
        assert_eq!(signed([1., 1.], &a, true), -1.);
        assert_eq!(signed([-1., 1.], &a, true), 1.);
        assert_eq!(gap(&a, &a.map(|[x, y]| [x + 3., y])), 1.);
        assert_eq!(gap(&a, &a.map(|[x, y]| [x + 1., y])), 0.);
        assert_eq!(gap2([0., 0.], [2., 2.], [0., 2.], [2., 0.]), 0.);
    }
}

// A grid-wide L1 distance transform replaces the scan of every rail endpoint
// for every possible building lot. Pending removals still occupy their cells.
const WIDTH: usize = 64;
const GRID: usize = WIDTH * 40;
const LIMIT: u8 = 12;
thread_local! {
    static PROXIMITY: RefCell<[u8; GRID]> = const { RefCell::new([LIMIT; GRID]) };
}
#[no_mangle]
pub extern "C" fn proximity_ptr() -> *mut u8 {
    PROXIMITY.with_borrow_mut(|grid| grid.as_mut_ptr())
}
fn nearest_track(grid: &mut [u8; GRID]) {
    for i in 0..GRID {
        if i >= WIDTH {
            grid[i] = grid[i].min(grid[i - WIDTH] + 1);
        }
        if i % WIDTH != 0 {
            grid[i] = grid[i].min(grid[i - 1] + 1);
        }
    }
    for i in (0..GRID).rev() {
        if i + WIDTH < GRID {
            grid[i] = grid[i].min(grid[i + WIDTH] + 1);
        }
        if i % WIDTH != WIDTH - 1 {
            grid[i] = grid[i].min(grid[i + 1] + 1);
        }
    }
}
#[no_mangle]
pub extern "C" fn proximity_update() {
    PROXIMITY.with_borrow_mut(nearest_track);
}
#[cfg(test)]
mod proximity_tests {
    use super::*;
    #[test]
    fn exact_manhattan_with_cap_and_row_boundaries() {
        let mut grid = [LIMIT; GRID];
        let sources = [63, 640, 1299, 2481];
        for i in sources {
            grid[i] = 0;
        }
        nearest_track(&mut grid);
        for (i, &d) in grid.iter().enumerate() {
            let expected = sources
                .iter()
                .map(|&j| (j / WIDTH).abs_diff(i / WIDTH) + (j % WIDTH).abs_diff(i % WIDTH))
                .min()
                .unwrap();
            assert_eq!(usize::from(d), expected.min(LIMIT as usize));
        }
    }
}
