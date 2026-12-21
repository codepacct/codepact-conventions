# The Codepact error-code allocation convention

Version 0.1. Status: draft.

## The problem this solves

A deployed Soroban contract that rejects a call hands the caller a number.

That number arrives with no contract identity attached. If the router returns
`300` and the factory also returns `300`, an integrator staring at a failed
transaction cannot tell which contract refused, and neither can your own
frontend. The number is the entire error surface of your protocol, and by
default nothing in the toolchain stops two contracts from claiming the same one.

`rustc` will catch two variants of *one* enum sharing a discriminant, as E0081.
It has nothing to say about two different enums in the same workspace, which is
where the damaging collisions actually happen.

This document defines how a workspace allocates codes so that collisions are
structurally impossible rather than caught by luck.

## Terms

- **Code**: the `u32` discriminant of a `#[contracterror]` enum variant.
- **Block**: a contiguous inclusive range of codes reserved for one
  `#[contracterror]` enum.
- **Contract enum**: a `#[contracterror]` enum used by one contract.
- **Shared enum**: a `#[contracterror]` enum used by more than one contract,
  allocated one designated shared block (rule 3).
- **Registry**: the full set of codes a workspace defines, and their meanings.

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as in RFC
2119.

## Rules

### 1. Every variant MUST have an explicit discriminant — `implicit-discriminant`

**Why it matters:** An implicit discriminant can silently renumber deployed errors when a variant is inserted.
**Fix:** Assign an explicit numeric discriminant to every variant.

```rust
pub enum TokenError {
    NotInitialized = 100,   // correct
    AlreadyInitialized,     // wrong
}
```

An implicit discriminant is assigned by declaration order. Inserting a variant
above it renumbers everything below, silently, with no compiler error and no
diff on the affected lines. Every client already deployed against the old
numbering now misreads your errors.

This is the single most consequential rule in this document. A variant without
an explicit code is a breaking change waiting for an unrelated pull request.

### 2. Codes 0-99 are reserved — `reserved-range`

**Why it matters:** Low numbers can collide with host, SDK, and scaffolding error conventions.
**Fix:** Start every contract error block at code 100 or higher.

A workspace MUST NOT allocate contract error codes below 100. Low numbers
collide with host and SDK conventions and with the reflexive habit of returning
`1` for "something went wrong" from example code and test scaffolding.

### 3. Each `#[contracterror]` enum MUST own exactly one block

One enum, one contiguous block, declared in `codepact.config.json` by enum
name:

```json
{
  "ranges": {
    "TokenError": [100, 199],
    "RouterError": [210, 309],
    "CommonError": [900, 999]
  }
}
```

An enum that outgrows its block MUST be given a larger block, not a second
one. Two disjoint blocks for one enum make the registry harder to read and
audit, for no benefit: codes are free, so size the one block generously.

#### Shared enums

A `#[contracterror]` enum shared by more than one contract is permitted, in
one designated, non-overlapping shared block — `CommonError: [900, 999]`
above. This is the approved policy for genuinely common failures (for
example `Unauthorized` or `Paused`) that would otherwise be duplicated, with
different codes, in every contract enum. One shared definition keeps the
meaning of each shared code identical everywhere it is raised.

> **Warning:** shared-block codes do not identify the producing contract.
> A code in the shared block says *what* failed, not *which* contract
> failed. Origin MUST come from transaction/call context — the invoked
> contract, the call stack, or event data — never from the code itself.
> Do not build tooling, indexers, or user-facing messages that infer the
> producing contract from a shared-block code.

For contract-specific enums, the block still identifies the enum, and so
the contract that defines it. Only the shared block gives that up, which is
why it MUST be designated as shared in the registry, with the contracts
that use the shared enum named (see the reference allocation below).
Reserved-range (rule 2), overlap (rule 4), and gap (rule 5) rules apply to
the shared block exactly as to any other block.

### 4. Blocks MUST NOT overlap — `range-overlap`

**Why it matters:** Overlapping blocks make a code's owning enum ambiguous.
**Fix:** Move one enum's block to a distinct, non-overlapping range.

Overlapping blocks make the other rules unenforceable. This is the one rule with
no exceptions and no configuration to disable it.

### 5. Blocks SHOULD be allocated with gaps — `gapless-allocation`

**Why it matters:** A contract that outgrows an adjacent block can force published codes to be renumbered.
**Fix:** Allocate aligned 100-code blocks with at least one unused block between related groups.

Blocks SHOULD be 100 codes wide, aligned to 100, and allocated in order with at
least one empty block between groups of related contracts.

Allocating `[100, 149]` then `[150, 199]` is legal and unwise. The first
contract to add a fiftieth error forces a renumbering, and renumbering a
deployed error code is a breaking change for every integrator.

Codes are free. Gaps cost nothing. Leave them.

### 6. A published code MUST NOT be reused or repurposed

Once a code has shipped to a public network it is part of your API.

- Removing a variant: the code MUST be left unallocated, not backfilled by the
  next variant added.
- Renaming a variant: allowed, the number is the contract.
- Changing what a variant *means*: this is a new code. Deprecate the old one.

The convention is that a code, once published, means one thing forever. A
reserved-but-dead code costs one line of a table. A recycled code costs an
integrator a wrong error message in production, and they will never suspect the
number.

### 7. The registry SHOULD be committed

A generated Markdown table of every code, in the repository, updated by CI.
Integrators need something to read that is not your source tree, and a committed
registry makes a code change visible in review as a diff.

`codepact-action` writes this with `markdown-out`.

## Reference allocation

For a typical AMM-shaped workspace:

| Block | Enum | Notes |
| --- | --- | --- |
| 0-99 | _reserved_ | Host, SDK, scaffolding. Never allocate. |
| 100-199 | `TokenError` | Token contract only. |
| 210-309 | `RouterError` | Router contract only. |
| 320-419 | `FactoryError` | Factory contract only. |
| 430-529 | `PairError` | Pair / Pool contracts only. |
| 540-649 | _gap_ | Room for a core contract added later. |
| 650-749 | `GovernanceError` | Governance contract only. |
| 760-859 | `StakingError` | Staking / Rewards contracts only. |
| 860-899 | _gap_ | |
| 900-999 | `CommonError` (shared) | Shared block, used by the Token and Router contracts in this example. Codes here do not identify the producing contract; origin comes from transaction/call context. |

Nothing here is mandatory. The mandatory part is that you write *your* version
down and let CI enforce it.

## Enforcement

| Rule | Enforced by | Severity |
| --- | --- | --- |
| 1. Explicit discriminants | `implicit-discriminant` | warning, error under `strict` |
| 2. Reserved 0-99 | `validate-config` in this repo | error |
| 3. One block per `#[contracterror]` enum, shared block designated | `validate-config` (one range per enum name); shared designation and origin caveat by review and the committed registry | error |
| 4. No overlap | `validate-config`, `range-overlap` | error |
| 5. Gaps | `validate-config` | advice |
| 6. No reuse | Not automatable. Review, and the committed registry. | n/a |
| 7. Committed registry | `markdown-out` plus a diff check in CI | n/a |

Rule 6 is the one that will eventually bite, and no tool can catch it, because
only a human knows whether a meaning changed. This is what the committed
registry is for.

## Changes to this document

The spec is versioned. A change that would make a previously valid workspace
invalid requires a major version bump and a migration note.
