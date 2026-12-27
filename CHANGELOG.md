# Changelog

## [Unreleased]

### Changed

- SPEC rule 3 now allocates one block per `#[contracterror]` enum and
  permits a shared enum in one designated, non-overlapping shared block,
  with the warning that shared-block codes do not identify the producing
  contract. Examples and migration docs updated to match.

### Added

- `--version --json` prints the version as `{"version":"..."}`.
- `--quiet` suppresses findings and the summary when validating a config. Exit
  codes and `--json` output are unchanged.
- `docs/RULES.md` documents every validator rule id with its severity, SPEC
  rule and an example message.
- `examples/shared-workspace/` fixture (`shared/`, `token/`, `router/`)
  with a committed shared-example config, covered by tests proving
  scanning/init discovers `CommonError` once with exactly one range.

## [0.2.0] - 2026-11-29

### Added

- `--json` output for the configuration validator.
- `--init <dir>` generates a starter `codepact.config.json` from the
  `#[contracterror]` enums found under a directory.
- `--version` and `-v`.
- `docs/EXAMPLES.md` with allocation patterns for single-contract, AMM-shaped,
  shared-error and migration cases.
- Repository governance files, issue templates and pull request template.

### Changed

- The validator has explicit argument parsing and a single usage message.
- The README now documents JSON output, starter config generation and the
  migration path.

## [0.1.0] - 2026-08-05

### Added

- The seven-rule allocation specification.
- JSON Schema for `codepact.config.json`.
- Validator for reserved ranges, overlapping blocks, gapless allocations,
  inverted blocks and unknown rule ids.
- MIT license.
