//! Cargo, plant state and work orders. The 13 numeric fields are also used by save format v1.
use std::cell::RefCell;
const MAX: usize = 32;
#[derive(Clone, Copy, Default)]
#[repr(C)]
struct Site {
    stock: f64,
    processed: f64,
    incoming: f64,
    production: f64,
    last_job: f64,
    last_receive: f64,
    demand: f64,
    demand_clock: f64,
    born: f64,
    overload: f64,
    received: f64,
    tier: f64,
    shipped: f64,
}
#[derive(Clone, Copy, Default)]
struct Recipe {
    node: usize,
    input: bool,
    period: f64,
    kind: u32,
    accepts: u32,
}
impl Site {
    fn capacity(&self) -> f64 {
        12. + 4. * (self.tier - 1.)
    }
    fn upgrade(&mut self, now: f64) -> bool {
        let (age, volume) = match self.tier as u8 {
            1 => (65., 10.),
            2 => (145., 24.),
            3 => (250., 45.),
            _ => return false,
        };
        if now - self.born < age || self.received.max(self.shipped) < volume {
            return false;
        }
        self.tier += 1.;
        self.demand_clock = 0.;
        true
    }
    fn tick(&mut self, r: Recipe, dt: f64, now: f64, week: f64, free: bool) -> bool {
        let scale = 1. + (self.tier - 1.) * 0.3;
        self.upgrade(now);
        if r.input {
            let period = (18. - week * 0.75).max(8.5) / scale;
            self.demand_clock += dt;
            if self.demand_clock >= period {
                self.demand_clock -= period;
                self.demand = (self.demand + 1.).min(14. + (self.tier - 1.) * 4.)
            }
            if !free && now - self.born >= 45. && self.demand >= 8. + (self.tier - 1.) * 2. {
                self.overload += dt;
                if self.overload >= 28. {
                    return true;
                }
            } else {
                self.overload = (self.overload - dt * 2.).max(0.)
            }
        }
        if !r.input || (r.period > 0. && self.processed > 0. && self.stock < self.capacity()) {
            self.production += dt * scale;
            if self.production >= r.period {
                self.production -= r.period;
                if r.input {
                    self.processed -= 1.
                }
                self.stock = self.capacity().min(self.stock + 1.);
            }
        } else {
            self.production = 0.
        }
        false
    }
    fn load(&self, dest: &Site, process: bool) -> f64 {
        let room = if process {
            dest.capacity() - dest.processed - dest.stock - dest.incoming
        } else {
            12.
        };
        self.stock
            .min(2.)
            .min(dest.demand - dest.incoming)
            .min(room)
            .max(0.)
    }
}
#[derive(Default)]
struct Economy {
    sites: [Site; MAX],
    recipes: [Recipe; MAX],
    count: usize,
    jobs: Vec<(f64, usize, usize, usize)>,
    changed: u32,
}
thread_local! {static GAME:RefCell<Economy>=RefCell::new(Economy::default());}
#[no_mangle]
pub extern "C" fn sites_ptr() -> *mut f64 {
    GAME.with_borrow_mut(|g| g.sites.as_mut_ptr().cast())
}
#[no_mangle]
pub extern "C" fn site_add(
    id: usize,
    node: usize,
    input: bool,
    period: f64,
    kind: u32,
    accepts: u32,
    now: f64,
) {
    GAME.with_borrow_mut(|g| {
        g.count = id + 1;
        g.recipes[id] = Recipe {
            node,
            input,
            period,
            kind,
            accepts,
        };
        g.sites[id] = Site {
            tier: 1.,
            stock: if input { 0. } else { 4. },
            demand: if input { 2. } else { 0. },
            born: now,
            last_job: -30.,
            last_receive: now,
            ..Site::default()
        };
        if id == 0 {
            g.changed = 0;
        }
    });
}
#[no_mangle]
pub extern "C" fn produce(dt: f64, now: f64, week: f64, free: bool) -> i32 {
    GAME.with_borrow_mut(|g| {
        for i in 0..g.count {
            let prev = g.sites[i].tier;
            let lost = g.sites[i].tick(g.recipes[i], dt, now, week, free);
            if g.sites[i].tier != prev {
                g.changed |= 1 << i
            }
            if lost {
                return i as i32;
            }
        }
        -1
    })
}
#[no_mangle]
pub extern "C" fn changed_sites() -> u32 {
    GAME.with_borrow_mut(|g| std::mem::take(&mut g.changed))
}
#[no_mangle]
pub extern "C" fn dispatch(now: f64, busy: u32) -> usize {
    GAME.with_borrow_mut(|g| {
        g.jobs.clear();
        for b in 0..g.count {
            let dest = g.sites[b];
            let recipe = g.recipes[b];
            if !recipe.input || busy & (1 << b) != 0 || dest.demand <= dest.incoming {
                continue;
            }
            for a in 0..g.count {
                if busy & (1 << a) != 0 || g.recipes[a].accepts & recipe.kind == 0 {
                    continue;
                }
                let src = g.sites[a];
                if src.load(&dest, recipe.period > 0.) <= 0. {
                    continue;
                }
                let len = crate::network::path_length(g.recipes[a].node, recipe.node);
                if len > 1 {
                    let priority = -dest.demand * 1.4 - dest.overload * 2. + len as f64 * 0.2
                        - (now - src.last_job).min(60.) * 0.18;
                    g.jobs.push((priority, len, b, a));
                }
            }
        }
        g.jobs
            .sort_unstable_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        g.jobs.len()
    })
}
#[no_mangle]
pub extern "C" fn job(i: usize) -> usize {
    GAME.with_borrow(|g| {
        let (_, _, b, a) = g.jobs[i];
        (a << 8) | b
    })
}
#[no_mangle]
pub extern "C" fn depart(a: usize, b: usize, length: f64, now: f64) -> f64 {
    GAME.with_borrow_mut(|g| {
        let n = g.sites[a].load(&g.sites[b], g.recipes[b].period > 0.);
        if n <= 0. || length <= 21. * n + 28. {
            return 0.;
        }
        g.sites[a].stock -= n;
        g.sites[a].last_job = now;
        g.sites[b].incoming += n;
        n
    })
}
#[no_mangle]
pub extern "C" fn unload(a: usize, b: usize, n: f64, now: f64, legacy: bool) -> f64 {
    GAME.with_borrow_mut(|g| {
        g.sites[a].shipped += n;
        let process = g.recipes[b].period > 0.;
        let dest = &mut g.sites[b];
        dest.incoming -= n;
        if process {
            dest.processed += n
        }
        dest.received += n;
        dest.demand = (dest.demand - n).max(0.);
        dest.last_receive = now;
        dest.overload = (dest.overload - 2. * n).max(0.);
        for i in [a, b] {
            if g.sites[i].upgrade(now) {
                g.changed |= 1 << i
            }
        }
        if legacy && process {
            0.
        } else {
            n
        }
    })
}
#[no_mangle]
pub extern "C" fn freight_step(distance: f64, v: f64, limit: f64, dt: f64, express: bool) -> bool {
    let goal = ((limit - distance) * 3.).clamp(22., if express { 152. } else { 94. });
    let v = v + (goal - v) * (dt * 5.).min(1.);
    let d = limit.min(distance + (goal + 14.).min(v) * dt);
    super::output([d, v]);
    d >= limit - 0.001
}
// Plan the cost atomically before a change in track class. Negative codes drive UI warnings.
#[no_mangle]
pub extern "C" fn construction(
    old: i32,
    new: i32,
    wet: bool,
    rails: i32,
    bridges: i32,
    express: i32,
) -> i32 {
    let cost = |kind| match kind {
        0 => 0,
        3 => 2,
        _ => 1,
    };
    let remaining = rails + cost(old) - cost(new);
    let spans = bridges
        + if !wet {
            0
        } else if new == 0 {
            1
        } else if old == 0 {
            -1
        } else {
            0
        };
    let fast = express + i32::from(old == 2) - i32::from(new == 2);
    if remaining < 0 {
        return -1;
    }
    if spans < 0 {
        return -2;
    }
    if fast < 0 {
        return -3;
    }
    super::output([remaining as f64, spans as f64, fast as f64]);
    0
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn production_and_unloading() {
        site_add(0, 20, false, 4., 1, 2, 0.);
        site_add(1, 21, true, 2.5, 2, 0, 0.);
        assert_eq!(depart(0, 1, 100., 0.), 2.);
        assert_eq!(depart(0, 1, 100., 0.), 0.);
        assert_eq!(unload(0, 1, 2., 4., false), 2.);
        for _ in 0..26 {
            produce(0.1, 7., 1., false);
        }
        GAME.with_borrow(|g| {
            assert_eq!(g.sites[1].stock, 1.);
            assert_eq!(g.sites[1].processed, 1.);
            assert_eq!(g.sites[0].stock, 2.);
        });
    }
    #[test]
    fn demand_end_and_free_play() {
        site_add(0, 20, true, 0., 1, 0, 0.);
        GAME.with_borrow_mut(|g| g.sites[0].demand = 9.);
        for _ in 0..40 {
            assert_eq!(produce(1., 60., 1., true), -1)
        }
        for _ in 0..27 {
            assert_eq!(produce(1., 60., 1., false), -1)
        }
        assert_eq!(produce(1., 60., 1., false), 0)
    }
    #[test]
    fn budget() {
        assert_eq!(construction(0, 3, false, 1, 0, 0), -1);
        assert_eq!(construction(0, 1, true, 1, 0, 0), -2);
        assert_eq!(construction(1, 2, false, 0, 0, 0), -3);
    }
}
