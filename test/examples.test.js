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
