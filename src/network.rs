//! Packed grid graph. Topology changes only after editing, reservations only when a train changes leg.
use crate::motion::{Motion, Point};
use std::cell::RefCell;
const N: usize = 64 * 40;
type Node = usize;
#[derive(Clone, Copy)]
struct Edge {
    to: Node,
    wide: bool,
    taken: bool,
}
#[derive(Clone, Copy)]
struct Step {
    from: Node,
    at: Node,
    parent: usize,
}
struct Network {
    hex: bool,
    links: Vec<Vec<Edge>>,
    // A terminal lock is encoded by a pair of zeroes. Cell 0 is outside the region.
    locks: Vec<Vec<(Node, Node)>>,
    touched: Vec<Node>,
    queue: Vec<Step>,
    seen: Vec<u32>,
    epoch: u32,
    path: Vec<u16>,
    components: Vec<Node>,
}
impl Network {
    fn new() -> Self {
        Self {
            hex: false,
            links: vec![vec![]; N],
            locks: vec![vec![]; N],
            touched: vec![],
            queue: vec![],
            seen: vec![0; N * 7],
            epoch: 0,
            path: vec![],
            components: vec![0; N],
        }
    }
    fn connect(&mut self, a: Node, b: Node, wide: bool) {
        if a >= N || b >= N || a == 0 || b == 0 {
            return;
        }
        self.links[a].push(Edge {
            to: b,
            wide,
            taken: false,
        });
        self.links[b].push(Edge {
            to: a,
            wide,
            taken: false,
        });
    }
    fn components(&mut self) {
        self.components.fill(0);
        let mut work = vec![];
        for i in 1..N {
            if self.links[i].is_empty() || self.components[i] != 0 {
                continue;
            }
            self.components[i] = i;
            work.push(i);
            while let Some(k) = work.pop() {
                for e in &self.links[k] {
                    if self.components[e.to] == 0 {
                        self.components[e.to] = i;
                        work.push(e.to)
                    }
                }
            }
        }
    }
    fn point(&self, id: Node) -> Point {
        [
            ((id % 64) as f64 - 16.) * 40.
                + if self.hex && (id / 64) % 2 == 1 {
                    20.
                } else {
                    0.
                },
            ((id / 64) as f64 - 10.) * 40.,
        ]
    }
    fn turn(&self, a: Node, k: Node, b: Node) -> bool {
        if a == 0 {
            return true;
        }
        if a == b {
            return false;
        }
        if !self.hex {
            return true;
        }
        let ([x, y], [u, v], [p, q]) = (self.point(a), self.point(k), self.point(b));
        (u - x) * (p - u) + (v - y) * (q - v) >= 0.
    }
    fn clear(&self, a: Node, k: Node, b: Node) -> bool {
        if self.locks[k].is_empty() {
            return true;
        }
        if a == 0 {
            return false;
        }
        let wide = |n| self.links[k].iter().any(|e| e.to == n && e.wide);
        let curve = |u, v| {
            Motion::new(
                &[self.point(u), self.point(k), self.point(v)],
                &[wide(u), wide(v)],
            )
        };
        self.locks[k].iter().all(|&(u, v)| {
            if u == 0 || v == 0 || a == u || b == v {
                return false;
            }
            let x = a == v && wide(a);
            let y = b == u && wide(b);
            (x && y) || ((x || y) && curve(a, b).clear(&curve(u, v)))
        })
    }
    fn release(&mut self) {
        for n in self.touched.drain(..) {
            self.locks[n].clear();
            for e in &mut self.links[n] {
                e.taken = false
            }
        }
    }
    fn lock(&mut self, k: Node, from: Node, to: Node) {
        if k >= N {
            return;
        }
        self.touched.push(k);
        self.locks[k].push((from, to));
        if to == 0 {
            return;
        }
        if let Some(e) = self.links[k].iter_mut().find(|e| e.to == to) {
            e.taken = true;
            if !e.wide {
                self.touched.push(to);
                if let Some(r) = self.links[to].iter_mut().find(|e| e.to == k) {
                    r.taken = true
                }
            }
        }
    }
    fn search(&mut self, start: Node, end: Node, ignore: bool) -> usize {
        self.path.clear();
        if start >= N || end >= N {
            return 0;
        }
        if start == end {
            self.path.push(start as u16);
            return 1;
        }
        if self.components[start] == 0 || self.components[start] != self.components[end] {
            return 0;
        }
        if !ignore && (!self.locks[start].is_empty() || !self.locks[end].is_empty()) {
            return 0;
        }
        self.epoch = self.epoch.wrapping_add(1);
        if self.epoch == 0 {
            self.seen.fill(0);
            self.epoch = 1
        }
        self.seen[start * 7] = self.epoch;
        self.queue.clear();
        self.queue.push(Step {
            from: 0,
            at: start,
            parent: 0,
        });
        let mut i = 0;
        while i < self.queue.len() {
            let Step { from, at, .. } = self.queue[i];
            if at == end {
                loop {
                    let step = self.queue[i];
                    self.path.push(step.at as u16);
                    if i == 0 {
                        break;
                    }
                    i = step.parent;
                }
                self.path.reverse();
                return self.path.len();
            }
            for e in &self.links[at] {
                if (!ignore && e.taken) || !self.turn(from, at, e.to) {
                    continue;
                }
                let occupied = !ignore && !self.locks[e.to].is_empty();
                let direction = if self.hex || occupied {
                    match at as isize - e.to as isize {
                        -65 | -63 => 1,
                        -64 => 2,
                        -1 => 3,
                        1 => 4,
                        64 => 5,
                        63 | 65 => 6,
                        _ => continue,
                    }
                } else {
                    0
                };
                let id = e.to * 7 + direction;
                if self.seen[id] == self.epoch || (!ignore && !self.clear(from, at, e.to)) {
                    continue;
                }
                if occupied {
                    let mut j = i;
                    while j != 0 && self.queue[j].at != e.to {
                        j = self.queue[j].parent
                    }
                    if j != 0 {
                        continue;
                    }
                }
                self.seen[id] = self.epoch;
                self.queue.push(Step {
                    from: at,
                    at: e.to,
                    parent: i,
                });
            }
            i += 1;
        }
        0
    }
}
thread_local! {static NET:RefCell<Network>=RefCell::new(Network::new());}
#[no_mangle]
pub extern "C" fn net_reset(hex: bool) {
    NET.with_borrow_mut(|n| {
        n.release();
        n.hex = hex;
        for v in &mut n.links {
            v.clear()
        }
    });
}
#[no_mangle]
pub extern "C" fn net_link(a: Node, b: Node, wide: bool) {
    NET.with_borrow_mut(|n| n.connect(a, b, wide))
}
#[no_mangle]
pub extern "C" fn net_commit() {
    NET.with_borrow_mut(Network::components)
}
#[no_mangle]
pub extern "C" fn net_unlock() {
    NET.with_borrow_mut(Network::release)
}
#[no_mangle]
pub extern "C" fn net_lock(k: Node, a: Node, b: Node) {
    NET.with_borrow_mut(|n| n.lock(k, a, b))
}
#[no_mangle]
pub extern "C" fn route(a: Node, b: Node, ignore: bool) -> usize {
    NET.with_borrow_mut(|n| n.search(a, b, ignore))
}
#[no_mangle]
pub extern "C" fn route_ptr() -> *const u16 {
    NET.with_borrow(|n| n.path.as_ptr())
}
pub fn path_length(a: Node, b: Node) -> usize {
    route(a, b, false)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reservation_and_release() {
        let mut n = Network::new();
        for i in 100..105 {
            n.connect(i, i + 1, false)
        }
        n.components();
        assert_eq!(n.search(100, 105, false), 6);
        n.lock(102, 101, 103);
        assert_eq!(n.search(100, 105, false), 0);
        assert_eq!(n.search(100, 105, true), 6);
        n.release();
        assert_eq!(n.search(105, 100, false), 6);
        assert_eq!(n.search(100, 106, false), 0)
    }
    #[test]
    fn parallel_tracks() {
        let mut n = Network::new();
        for i in 100..105 {
            n.connect(i, i + 1, true)
        }
        n.components();
        n.lock(102, 101, 103);
        n.lock(103, 102, 104);
        assert_eq!(n.search(105, 100, false), 6);
        assert_eq!(n.search(100, 105, false), 0);
        n.lock(105, 0, 0);
        assert_eq!(n.search(105, 100, false), 0);
    }
    #[test]
    fn sharp_turn() {
        let mut n = Network::new();
        n.hex = true;
        n.connect(640, 641, false);
        n.connect(641, 704, false);
        n.components();
        assert_eq!(n.search(640, 704, false), 0);
        n.connect(641, 705, false);
        n.components();
        assert_eq!(n.search(640, 705, false), 3)
    }
}
