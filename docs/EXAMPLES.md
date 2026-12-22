# Examples

These are starting points, not rules. The mandatory part is that a workspace
writes its allocation down and lets CI enforce it.

## A single contract

```json
{
  "ranges": {
    "TokenError": [100, 199]
  }
}
```

The reserved `0-99` block is untouched. The contract has 100 codes, which is
usually enough for a first release.

## An AMM-shaped workspace

```json
{
  "ranges": {
    "TokenError": [100, 199],
    "RouterError": [210, 309],
    "FactoryError": [320, 419],
    "PairError": [430, 529],
    "GovernanceError": [650, 749]
  }
}
```

The 10 code gaps between blocks let a contract grow without renumbering a
published code. The empty 540-649 range is deliberate room for a core contract
added later.

## Shared error types

A `#[contracterror]` enum shared by more than one contract is permitted
(SPEC rule 3): give the shared enum one designated, non-overlapping shared
block, allocated by enum name like every other block. A common layout:

```text
contracts/
  shared/    defines CommonError, used by token and router
  token/     defines TokenError, also raises CommonError
  router/    defines RouterError, also raises CommonError
```

```json
{
  "ranges": {
    "TokenError": [100, 199],
    "RouterError": [210, 309],
    "CommonError": [900, 999]
  }
}
```

Here `CommonError` is the shared enum, used by the token and router
contracts; `TokenError` and `RouterError` remain contract-specific. Name
the contracts that use the shared enum wherever the allocation is
documented, as above.

> **Warning:** shared-block codes do not identify the producing contract.
> A `CommonError` code says what failed, not which of token or router
> failed. Origin must come from transaction/call context, never from the
> code itself.

Reserved-range, overlap, and gap rules apply to the shared block exactly
as to any other block. A runnable version of this layout — `shared/`,
`token/`, and `router/` sources plus a committed config that passes schema
and allocation validation — is in
[`examples/shared-workspace/`](../examples/shared-workspace/).

## Migrating an existing workspace

See [MIGRATION.md](MIGRATION.md) for the full step-by-step guide, from a
workspace with no config to a green CI run.

Do not renumber a code that has shipped to a public network. If the existing
numbers cannot be changed, record them as they are and use a reviewed baseline
in `codepact-core` until the next breaking release.
