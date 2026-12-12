//! Single-threaded simulation core. The browser owns presentation, input and persistence.
//! A view returned by an export belongs to the module. JS refreshes typed arrays on memory growth.
#![deny(unsafe_op_in_unsafe_fn)]
use std::cell::RefCell;
mod economy;
mod motion;
mod network;
mod runtime;
mod stand;
mod terrain;

thread_local! {
    static OUTPUT: RefCell<[f64; 16]> = const { RefCell::new([0.;16]) };
}
#[no_mangle]
pub extern "C" fn output_ptr() -> *mut f64 {
    OUTPUT.with_borrow_mut(|v| v.as_mut_ptr())
}
fn output<const N: usize>(values: [f64; N]) {
    OUTPUT.with_borrow_mut(|v| v[..N].copy_from_slice(&values));
}
