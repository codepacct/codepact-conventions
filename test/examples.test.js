const test = require("node:test")
const assert = require("node:assert/strict")
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs")
const { tmpdir } = require("node:os")
const { join } = require("node:path")
const { spawnSync } = require("node:child_process")

const root = join(__dirname, "..")
const cli = require.resolve("../bin/validate-config.js")
const { validateAgainstLocalSchema } = require("./schema-validator.js")

function readExample(name) {
	const file = join(root, "examples", name)
	return { file, parsed: JSON.parse(readFileSync(file, "utf8")) }
}

function runValidator(args, cwd = root) {
	return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" })
}

test("--init writes a config that satisfies the committed schema", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-schema-"))
	try {
		writeFileSync(
			join(dir, "token.rs"),
			"#[contracterror]\npub enum TokenError { NotInit = 100 }\n",
		)
		const result = runValidator(["--init", "."], dir)
		assert.equal(result.status, 0, result.stderr)

		const config = JSON.parse(readFileSync(join(dir, "codepact.config.json"), "utf8"))
		assert.deepEqual(validateAgainstLocalSchema(config), [])
		assert.ok(Object.hasOwn(config.ranges, "TokenError"))
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("valid example satisfies schema and passes strict allocation checks", () => {
	const { file, parsed } = readExample("valid.codepact.config.json")
	assert.deepEqual(validateAgainstLocalSchema(parsed), [])

	const result = runValidator([file, "--strict"])
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /conforms to the allocation convention/)
})

test("overlapping example satisfies schema shape but fails allocation validator", () => {
	const { file, parsed } = readExample("overlap.codepact.config.json")
	assert.deepEqual(validateAgainstLocalSchema(parsed), [])

	const result = runValidator([file])
	assert.equal(result.status, 1, result.stderr)
	assert.match(result.stdout, /error: range-overlap \[SPEC rule 4\]/)
})

test("adjacent and spaced gap example satisfies schema and surfaces gapless advice under --strict", () => {
	const { file, parsed } = readExample("adjacent.codepact.config.json")
	assert.deepEqual(validateAgainstLocalSchema(parsed), [])

	const relaxed = runValidator([file])
	assert.equal(relaxed.status, 0, relaxed.stderr)
	assert.match(relaxed.stdout, /advice: gapless-allocation \[SPEC rule 5\]/)

	const strict = runValidator([file, "--strict"])
	assert.equal(strict.status, 1, strict.stderr)
	assert.match(strict.stdout, /0 error\(s\), 1 advisory note\(s\)/)
})

test("invalid example fails schema ignore enum and triggers multi-rule validator errors", () => {
	const { file, parsed } = readExample("invalid.codepact.config.json")
	const schemaErrors = validateAgainstLocalSchema(parsed)
	assert.ok(schemaErrors.some((msg) => msg.includes("nonexistent-rule")))

	const result = runValidator([file])
	assert.equal(result.status, 1, result.stderr)
	assert.match(result.stdout, /reserved-range/)
	assert.match(result.stdout, /range-overlap/)
	assert.match(result.stdout, /gapless-allocation/)
})

test("shared workspace: init discovers CommonError once, committed config validates", () => {
	const fixture = join(root, "examples", "shared-workspace")

	// Committed shared-example config passes schema and allocation checks.
	const committed = JSON.parse(
		readFileSync(join(fixture, "codepact.config.json"), "utf8"),
	)
	assert.deepEqual(validateAgainstLocalSchema(committed), [])
	assert.deepEqual(committed.ranges, {
		TokenError: [100, 199],
		RouterError: [210, 309],
		CommonError: [900, 999],
	})
	const strict = runValidator([join(fixture, "codepact.config.json"), "--strict"])
	assert.equal(strict.status, 0, strict.stderr)

	// Scanning/init over shared/ + token/ + router/ finds the shared enum
	// exactly once and emits exactly one non-overlapping range for it.
	const dir = mkdtempSync(join(tmpdir(), "codepact-shared-"))
	try {
		const result = runValidator(
			["--init", fixture, "--output", join(dir, "codepact.config.json"), "--json"],
			dir,
		)
		assert.equal(result.status, 0, result.stderr)
		const generated = JSON.parse(
			readFileSync(join(dir, "codepact.config.json"), "utf8"),
		)
		assert.deepEqual(Object.keys(generated.ranges).sort(), [
			"CommonError",
			"RouterError",
			"TokenError",
		])
		const blocks = Object.values(generated.ranges).sort((a, b) => a[0] - b[0])
		for (let i = 1; i < blocks.length; i++) {
			assert.ok(blocks[i][0] > blocks[i - 1][1], "ranges must not overlap")
		}
		assert.deepEqual(validateAgainstLocalSchema(generated), [])
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})
