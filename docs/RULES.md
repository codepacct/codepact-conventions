# Validator rules

Every finding from `bin/validate-config.js` carries a rule id. This page lists
each id, its severity, the [SPEC.md](../SPEC.md) rule it enforces and an example
message.

- **`error`**: the config or allocation is unworkable. The validator exits `1`.
- **`advice`**: legal, but likely to hurt later. The validator exits `1` only
  with `--strict`.

| Rule id | Severity | SPEC rule |
| --- | --- | --- |
| [`malformed`](#malformed) | error | 3 for `ranges`, otherwise none |
| [`unknown-key`](#unknown-key) | error | none |
| [`invalid-enum-name`](#invalid-enum-name) | error | 3 |
| [`inverted-block`](#inverted-block) | error | 3 |
| [`reserved-range`](#reserved-range) | error | 2 |
| [`range-overlap`](#range-overlap) | error | 4 |
| [`gapless-allocation`](#gapless-allocation) | advice | 5 |
| [`unknown-rule`](#unknown-rule) | error | none |
| [`duplicate-ignore`](#duplicate-ignore) | advice | none |
| [`suppressed-error-rule`](#suppressed-error-rule) | advice | none |
| [`missing-allocation`](#missing-allocation) | error | none |
| [`missing-enum`](#missing-enum) | error | none |

"None" means the finding protects the config file itself or its match with the
source, rather than a numbered SPEC rule. The validator reports these with
`"spec": "-"` in `--json` output and no `[SPEC rule N]` label in text output.

## Allocation rules

### `malformed`

**Severity:** error. **SPEC rule:** 3 when `ranges` or one of its blocks has the
wrong shape; none when the config itself or `ignore` does.

```text
error: malformed [SPEC rule 3]
  TokenError must be a two element array of the form [low, high].
```

### `invalid-enum-name`

**Severity:** error. **SPEC rule:** 3, blocks are declared by enum name.

```text
error: invalid-enum-name [SPEC rule 3]
  "token-error" is not a supported Rust enum identifier. Use a name such as TokenError; raw identifiers (r#...) are not supported as config keys.
```

### `inverted-block`

**Severity:** error. **SPEC rule:** 3, each enum owns one contiguous block.

```text
error: inverted-block [SPEC rule 3]
  TokenError declares 199-100, which is inverted. Blocks are [low, high].
```

### `reserved-range`

**Severity:** error. **SPEC rule:** 2, codes 0-99 are reserved.

```text
error: reserved-range [SPEC rule 2]
  TokenError begins at 1, inside the reserved 0-99 block. Low numbers collide with host and SDK conventions and with scaffolding that returns 1 for any failure.
```

### `range-overlap`

**Severity:** error. **SPEC rule:** 4, blocks must not overlap.

```text
error: range-overlap [SPEC rule 4]
  RouterError owns 200-320 and FactoryError owns 300-399. Overlapping blocks make every other allocation rule unenforceable.
```

### `gapless-allocation`

**Severity:** advice. **SPEC rule:** 5, blocks should be allocated with gaps.

```text
advice: gapless-allocation [SPEC rule 5]
  PairError ends at 449 and StakingError begins at 450 with no gap. The first contract to outgrow its block will force a renumbering, and renumbering a published code is a breaking change.
```

## Config rules

### `unknown-key`

**Severity:** error. **SPEC rule:** none. Only `ranges`, `ignore` and `$schema`
are accepted at the top level.

```text
error: unknown-key
  Unknown top-level key "rangs". A misspelled key is silently ignored by the analyzer, so it is rejected here instead.
```

### `unknown-rule`

**Severity:** error. **SPEC rule:** none. `ignore` accepts the analyzer's rule
ids listed in the message, not every id on this page.

```text
error: unknown-rule
  "colision" is not a known rule id. An ignore entry that matches nothing looks like suppression but silently does nothing. Known ids: duplicate-discriminant, code-collision, range-violation, range-overlap, implicit-discriminant.
```

### `duplicate-ignore`

**Severity:** advice. **SPEC rule:** none.

```text
advice: duplicate-ignore
  "implicit-discriminant" is listed more than once.
```

### `suppressed-error-rule`

**Severity:** advice. **SPEC rule:** none. Reported when `ignore` contains
`duplicate-discriminant`, `code-collision`, `range-violation` or
`range-overlap`.

```text
advice: suppressed-error-rule
  "code-collision" reports genuine collisions rather than style. Suppressing it workspace-wide hides the exact class of bug this tooling exists to catch.
```

## Source comparison rules

These are reported only with `--check <dir>`.

### `missing-allocation`

**Severity:** error. **SPEC rule:** none.

```text
error: missing-allocation
  RouterError is defined in source but has no allocated block.
```

### `missing-enum`

**Severity:** error. **SPEC rule:** none.

```text
error: missing-enum
  TokenError has an allocated block but no enum was found in source.
```
