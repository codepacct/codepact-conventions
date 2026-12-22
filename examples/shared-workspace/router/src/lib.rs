//! Router contract. Raises its own `RouterError` [210, 309] and the
//! shared `CommonError` [900, 999] defined in `shared/`.

use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RouterError {
    NoRoute = 210,
    SlippageExceeded = 211,
}

// CommonError is used here via the shared crate; it is defined once,
// in shared/, so scanning discovers it exactly once.
