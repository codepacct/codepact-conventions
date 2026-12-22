# Validator Rule Reference

This page documents every finding `rule` id emitted by `bin/validate-config.js`
(`src/rules.js`), its severity, the [`SPEC.md`](../SPEC.md) rule it enforces,
and an example message matching the validator output.

Findings have one of two severities:

- **`error`**: always fails validation with exit code `1`.
- **`advice`**: reported as a warning; fails with exit code `1` only when
  `--strict` is passed.

## Summary

| Rule id | Severity | SPEC rule | Description |
| --- | --- | --- | --- |
| `reserved-range` | `error` | `2` | Block starts inside the reserved `0-99` range. |
| `inverted-block` | `error` | `3` | Block has `low > high`. |
| `range-overlap` | `error` | `4` | Two allocated blocks overlap. |
| `gapless-allocation` | `advice` | `5` | Two blocks are immediately adjacent with no growth gap. |
| `malformed` | `error` | `-` / `3` | Invalid JSON structure, non-object `ranges`, bad block shape/bound, or invalid `ignore` value. |
| `unknown-key` | `error` | `-` | Unexpected top-level key in `codepact.config.json`. |
| `unknown-rule` | `error` | `-` | Unrecognized rule id inside `ignore`. |
| `duplicate-ignore` | `advice` | `-` | Rule id listed more than once in `ignore`. |
| `suppressed-error-rule` | `advice` | `-` | Workspace-wide suppression of an error-severity analyzer rule. |

## Rules

### `reserved-range`

- **Severity:** `error`
- **SPEC rule:** `2` (Codes 0-99 are reserved)
- **Example message:**
  ```text
  ScaffoldError begins at 1, inside the reserved 0-99 block. Low numbers collide with host and SDK conventions and with scaffolding that returns 1 for any failure.
  ```

### `inverted-block`

- **Severity:** `error`
- **SPEC rule:** `3` (Each `#[contracterror]` enum MUST own exactly one block)
- **Example message:**
  ```text
  RouterError declares 300-200, which is inverted. Blocks are [low, high].
  ```

### `range-overlap`

- **Severity:** `error`
- **SPEC rule:** `4` (Blocks MUST NOT overlap)
- **Example message:**
  ```text
  RouterError owns 200-320 and FactoryError owns 300-399. Overlapping blocks make every other allocation rule unenforceable.
  ```

### `gapless-allocation`

- **Severity:** `advice`
- **SPEC rule:** `5` (Blocks SHOULD be allocated with gaps)
- **Example message:**
  ```text
  PairError ends at 449 and StakingError begins at 450 with no gap. The first contract to outgrow its block will force a renumbering, and renumbering a published code is a breaking change.
  ```

### `malformed`

- **Severity:** `error`
- **SPEC rule:** `-` (top-level / `ignore` structure) or `3` (`ranges` / block shape and `u32` bounds)
- **Example messages:**
  ```text
  The configuration must be a JSON object.
  "ranges" must be an object mapping enum names to blocks.
  TokenError must be a two element array of the form [low, high].
  TokenError has bound -1, which is not a u32 integer.
  "ignore" must be an array of rule ids.
  Every entry of "ignore" must be a rule id string.
  ```

### `unknown-key`

- **Severity:** `error`
- **SPEC rule:** `-` (schema hygiene; only `ranges`, `ignore`, and `$schema` are allowed)
- **Example message:**
  ```text
  Unknown top-level key "range". A misspelled key is silently ignored by the analyzer, so it is rejected here instead.
  ```

### `unknown-rule`

- **Severity:** `error`
- **SPEC rule:** `-` (`ignore` validation against `KNOWN_RULES`: `duplicate-discriminant`, `code-collision`, `range-violation`, `range-overlap`, `implicit-discriminant`)
- **Example message:**
  ```text
  "not-a-rule" is not a known rule id. An ignore entry that matches nothing looks like suppression but silently does nothing. Known ids: duplicate-discriminant, code-collision, range-violation, range-overlap, implicit-discriminant.
  ```

### `duplicate-ignore`

- **Severity:** `advice`
- **SPEC rule:** `-` (`ignore` hygiene)
- **Example message:**
  ```text
  "implicit-discriminant" is listed more than once.
  ```

### `suppressed-error-rule`

- **Severity:** `advice`
- **SPEC rule:** `-` (flags suppression of error-severity analyzer rules: `duplicate-discriminant`, `code-collision`, `range-violation`, `range-overlap`)
- **Example message:**
  ```text
  "code-collision" reports genuine collisions rather than style. Suppressing it workspace-wide hides the exact class of bug this tooling exists to catch.
  ```
