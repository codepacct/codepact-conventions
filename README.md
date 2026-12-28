<p align="center">
  <img src="https://raw.githubusercontent.com/codepacct/codepact-core/main/assets/codepact-banner.svg" alt="Codepact" width="860">
</p>

<p align="center">
  <a href="https://github.com/codepacct/codepact-conventions/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/codepacct/codepact-conventions/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Node 20 or newer" src="https://img.shields.io/badge/node-%3E%3D20-brightgreen">
</p>

# Codepact Conventions

The written convention behind the tooling: how a Soroban workspace should
allocate error codes so that collisions are structurally impossible instead of
caught by luck.

- **[SPEC.md](SPEC.md)**: seven rules, with the reasoning for each.
- **[schema/codepact.config.schema.json](schema/codepact.config.schema.json)**:
  JSON Schema for `codepact.config.json`, so your editor completes and validates
  it as you type.
- **[schema/validate-output.schema.json](schema/validate-output.schema.json)**:
  JSON Schema for the validator's `--json` output.
- **`bin/validate-config.js`**: checks the things a schema cannot express.
- **[docs/RULES.md](docs/RULES.md)**: every validator rule id, with its
  severity, SPEC rule and an example message.
- **[docs/EXAMPLES.md](docs/EXAMPLES.md)**: worked allocations for common
  workspace shapes.
- **[docs/MIGRATION.md](docs/MIGRATION.md)**: step-by-step adoption for an
  existing workspace, from no config to a green CI run.

## Why a separate repository

[`codepact-core`](https://github.com/codepacct/codepact-core) answers *"do two
codes collide?"* That is a question about the code you already wrote.

This repository answers the earlier question: *"which contract should own this
code in the first place?"* That is an allocation decision, and no analyzer can
make it for you. It has to be written down before a tool can enforce it.

## Use the schema

Add one line to your config and your editor will validate it:

```json
{
  "$schema": "https://raw.githubusercontent.com/codepacct/codepact-conventions/main/schema/codepact.config.schema.json",
  "ranges": {
    "TokenError": [100, 199],
    "RouterError": [300, 399]
  }
}
```

## Generate a starter config

If you already have `#[contracterror]` enums, the validator can produce a first
allocation for you:

```bash
node bin/validate-config.js --init contracts/ [--start <n>] [--output <file>] [--force] [--dry-run] [--json]
```

This scans `.rs` files under the directory, finds bare and qualified
`#[contracterror]` attributes, and writes `codepact.config.json` in the current
directory (or the path given to `--output <file>`, whose parent directory must
already exist). Blocks are 100 codes wide, starting at 100 by default. Pass
`--start <n>` (with `n >= 100`) to set a different minimum start; generated
starts are rounded up to a multiple of 100. Existing
allocations and other configuration are preserved, including ranges for enums
not found in the scan; new blocks follow the highest existing range. The output
reports added and kept enums. Use `--dry-run` to preview the generated config
without writing (combine with `--json` for machine-readable output), or
`--force` to regenerate from scratch. Generated blocks are separated by at
least one unused 100-code block, for example `100-199`, `300-399`, `500-599`.
Review the allocations before committing.

## Validate the allocation itself

```bash
node bin/validate-config.js codepact.config.json [--strict] [--json] [--quiet] [--check <dir>]
node bin/validate-config.js --help
```

Pass exactly one config file path, optionally with `--strict` (treat advisory
notes as failures), `--json` (machine readable output), or `-h` / `--help`.
Use `--quiet` when only the exit code matters: it prints no findings or summary.
Exit codes and `--json` output are unchanged, and problems that exit with code
`2` are still reported on stderr.
Use `--check contracts/` to also compare scanned `#[contracterror]` enum names
with `ranges`: an enum without an allocation or an allocation without an enum
is an error. The scan covers Rust files recursively and skips build directories.
The config-only validation still runs.

Unknown flags, missing paths, extra positional arguments, unreadable files, and
malformed JSON exit with code `2`.

See [`examples/README.md`](examples/README.md) for documented configurations covering valid spaced allocations, overlapping blocks, and adjacent blocks with no growth gap, and run `npm test` to exercise every example offline against both the local JSON Schema and the validator.

Range keys must be Rust enum identifiers, such as `TokenError`. Raw identifiers
with an `r#` prefix are rejected as config keys because the scanner and analyzer
use unprefixed names.

A JSON Schema can say a block is two integers. It cannot say that two blocks
overlap, that a block sits in the reserved `0-99` range, or that you allocated
`[100,149]` and `[150,199]` back to back and left the first contract nowhere to
grow. Those are the mistakes that cause a collision six months later, so they
are checked here.

```text
error: reserved-range [SPEC rule 2]
  ScaffoldError begins at 1, inside the reserved 0-99 block.
error: range-overlap [SPEC rule 4]
  RouterError owns 200-320 and FactoryError owns 300-399.
advice: gapless-allocation [SPEC rule 5]
  PairError ends at 449 and StakingError begins at 450 with no gap.
```

Exit codes: `0` clean, `1` findings, `2` could not run.

## JSON output

```bash
node bin/validate-config.js codepact.config.json --json
```

```json
{
  "file": "codepact.config.json",
  "findings": [],
  "summary": { "errors": 0, "advice": 0 },
  "strict": false
}
```

This is intended for a CI step that wants to render its own report. The exit
code is still the source of truth.

To record which validator version ran, combine `--version` with `--json`:

```bash
node bin/validate-config.js --version --json
```

```json
{"version":"0.2.0"}
```

## The rule no tool can enforce

Spec rule 6: a published code must never be reused or repurposed. Renaming a
variant is fine, the number is the contract. Changing what a variant *means* is
a new code.

No analyzer can catch that, because only a human knows whether a meaning
changed. This is why rule 7 asks you to commit the generated registry: it turns
a silent semantic change into a visible diff in review.

## Related

- [`codepact-core`](https://github.com/codepacct/codepact-core): the analyzer.
- [`codepact-action`](https://github.com/codepacct/codepact-action): enforcement
  in CI, annotated on the diff.

## Status

The spec is at `0.2.0` and remains a draft. The schema, validator, JSON output
and starter config generator are usable today. The next milestone is a check
that compares a config against the enums that actually exist.

See [`ROADMAP.md`](ROADMAP.md) and the [open issues](https://github.com/codepacct/codepact-conventions/issues).

## Contributing

The spec is a draft and disagreement is useful, particularly on the reserved
range and the reference allocation. See [CONTRIBUTING.md](CONTRIBUTING.md).

Every change lands through a pull request, including the maintainer's own.

We are exploring what is possible on Stellar, and we are happy to share the
journey. The project is open to contributions: fixes, tests, documentation and
ideas are all welcome. Every contribution is reviewed with care, and we
appreciate the time and thought behind it.

## License

[MIT](LICENSE)
