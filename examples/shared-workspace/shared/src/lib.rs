//! Errors genuinely common to the token and router contracts.
//! `CommonError` lives in the designated shared block [900, 999].
//! Its codes do not identify the producing contract; origin must come
//! from transaction/call context.

use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum CommonError {
    Unauthorized = 900,
    Paused = 901,
    InvalidAmount = 902,
}
