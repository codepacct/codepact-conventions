//! Token contract. Raises its own `TokenError` [100, 199] and the
//! shared `CommonError` [900, 999] defined in `shared/`.

use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum TokenError {
    NotInitialized = 100,
    InsufficientBalance = 101,
}

// CommonError is used here via the shared crate; it is defined once,
// in shared/, so scanning discovers it exactly once.
