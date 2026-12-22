# Migrating an existing workspace

This guide takes a Soroban workspace with no Codepact config to a committed
allocation enforced in CI. It assumes your contracts live under `contracts/`;
substitute your own path in every command if they do not.

You need Node.js 20 or newer. There is no install step.

## 1. Write down what has already shipped

Before allocating anything, list the error codes that have reached a public
network. A published code is part of your API: it must never be renumbered,
reused, or repurposed (SPEC rule 6). Renaming a variant is fine; changing
what a number means is a new code.

Everything below is built around that constraint. New allocations bend around
shipped codes, never the other way round.

## 2. Clone the tooling next to your workspace

From your workspace root:

```bash
git clone https://github.com/codepacct/codepact-conventions.git ../codepact-conventions
git clone https://github.com/codepacct/codepact-core.git ../codepact-core
```

Skip a clone if you already have that repository checked out, and adjust the
paths below to match.

## 3. Generate a draft allocation

```bash
node ../codepact-conventions/bin/validate-config.js --init contracts/
```

This scans `.rs` files under `contracts/` for `#[contracterror]` enums and
writes `codepact.config.json` in the current directory. Blocks are 100 codes
wide with a 10 code gap, starting at 100. The command refuses to overwrite an
existing config, so a workspace that already has one stops here instead of
losing it.

The draft is a starting point, not a decision. Only you know which contract
should own which block.

## 4. Review the draft against your shipped codes

Open `codepact.config.json` and check every block:

- Each `#[contracterror]` enum owns exactly one block (SPEC rule 3). A
  shared enum gets one designated, non-overlapping shared block, and the
  contracts that use it are named in the registry. Shared-block codes do
  not identify the producing contract; origin must come from
  transaction/call context.
- No block starts below 100; codes `0-99` are reserved (SPEC rule 2).
- Blocks do not overlap (SPEC rule 4), and there is a gap between neighbours
  so a contract can grow without renumbering (SPEC rule 5).
- Every shipped code from step 1 still sits inside its contract's block with
  its original meaning. If the draft moved a shipped code, fix the draft, not
  the code.

Add the schema line so your editor validates the file as you type:

```json
{
  "$schema": "https://raw.githubusercontent.com/codepacct/codepact-conventions/main/schema/codepact.config.schema.json",
  "ranges": {
    "TokenError": [100, 199],
    "RouterError": [210, 309]
  }
}
```

## 5. Validate the allocation

```bash
node ../codepact-conventions/bin/validate-config.js codepact.config.json --strict
```

`--strict` treats advisory notes, such as gapless blocks, as failures. Exit
code `0` means the allocation itself is clean; `1` means findings to fix; `2`
means the tool could not run.

## 6. Check the codes against the allocation

```bash
node ../codepact-core/bin/codepact.js contracts/ --config codepact.config.json --strict
```

This scans the actual enums: duplicate codes, collisions between contracts,
codes outside their allocated block, and implicit discriminants that would
silently renumber when a variant is inserted above them.

Fix what you can now. In particular, give every variant an explicit
discriminant (SPEC rule 1) before the next release, because an implicit one
is a renumbering waiting for an unrelated pull request.

## 7. When a shipped code cannot move

Some findings cannot be fixed without renumbering a code that has already
shipped. Do not renumber it. Record the finding in a reviewed baseline
instead, so CI fails only on new findings:

```bash
node ../codepact-core/bin/codepact.js contracts/ --config codepact.config.json --write-baseline codepact.baseline.json
node ../codepact-core/bin/codepact.js contracts/ --config codepact.config.json --baseline codepact.baseline.json --strict
```

Review `codepact.baseline.json` before committing it. A baseline is a list of
findings you intentionally accept today; it is not a fix and must not be used
to hide new problems. Use the same working directory, scan paths, and config
in both commands so finding paths stay stable. The full workflow is documented
in the [codepact-core adoption path](https://github.com/codepacct/codepact-core#adoption-path).

Keep the baseline shrinking: when a breaking release finally lets you retire
a shipped code, remove its baseline entry in the same pull request. Entries
that no longer match a finding are reported as stale, which is your signal to
delete them.

## 8. Commit the registry

Generate the Markdown registry of every code and commit it, so integrators
have something to read and a code change shows up as a diff in review (SPEC
rule 7):

```bash
node ../codepact-core/bin/codepact.js contracts/ --config codepact.config.json --markdown --out docs/ERROR_CODES.md
```

## 9. Enforce it in CI

Add the check to your pull request workflow. This example also passes the
baseline from step 7; drop the `baseline` line if you did not need one:

```yaml
name: Contract error codes

on: [pull_request]

jobs:
  codepact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: codepacct/codepact-action@v1
        with:
          paths: contracts/
          config: codepact.config.json
          baseline: codepact.baseline.json
          strict: true
```

Pin a commit or a release tag in production. From here the build fails on a
new collision, a code outside its block, or an implicit discriminant, instead
of an integrator finding out after deployment.

## Checklist

- [ ] Shipped codes listed, and none of them renumbered or repurposed
- [ ] `codepact.config.json` reviewed by a human and committed
- [ ] Allocation validates clean under `--strict`
- [ ] Workspace scan is clean, or remaining findings are in a reviewed,
      committed baseline
- [ ] `docs/ERROR_CODES.md` generated and committed
- [ ] CI runs the check on every pull request
