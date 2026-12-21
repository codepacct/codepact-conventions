# Shared-workspace example

Two contracts (`token/`, `router/`) sharing one `#[contracterror]` enum
(`CommonError`, defined once in `shared/`), per SPEC rule 3.

| Enum | Block | Used by |
| --- | --- | --- |
| `TokenError` | 100-199 | token |
| `RouterError` | 210-309 | router |
| `CommonError` (shared) | 900-999 | token and router |

Shared-block codes do not identify the producing contract; origin must
come from transaction/call context.

`codepact.config.json` in this directory is the committed allocation. It
passes schema and allocation validation:

```bash
node ../../bin/validate-config.js codepact.config.json --strict
```

Scanning this workspace with `--init` discovers `CommonError` once and
emits exactly one non-overlapping range for it; that behaviour is covered
by `test/examples.test.js`.
