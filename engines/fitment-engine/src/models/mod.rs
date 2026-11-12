//! Domain models.
//!
//! This crate is a binary, so anything declared here that no route constructs
//! is dead code and fails `clippy -D warnings`. Only models that are actually
//! used are kept; removal of unused ones is deliberate, not an oversight.

pub mod part;
pub mod vehicle;
