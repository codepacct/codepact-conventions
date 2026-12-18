const test = require("node:test")
const assert = require("node:assert/strict")
const { readFileSync, readdirSync } = require("node:fs")
const { join } = require("node:path")
const { validateAgainstLocalSchema } = require("./schema-validator.js")
const { validateConfig } = require("../src/rules.js")

// JSON Schema checks shape only; overlapping allocations require semantic rules.
// Explicit expectations ensure a new example cannot silently escape review.
const examples = {
	"adjacent.codepact.config.json": { schemaValid: true, allocationValid: true },
	"invalid.codepact.config.json": { schemaValid: false, allocationValid: false },
	"overlap.codepact.config.json": { schemaValid: true, allocationValid: false },
	"valid.codepact.config.json": { schemaValid: true, allocationValid: true },
}

test("every committed JSON example matches its schema and allocation expectations", () => {
	const dir = join(__dirname, "../examples")
	const files = readdirSync(dir).filter((name) => name.endsWith(".json")).sort()
	assert.deepEqual(files, Object.keys(examples).sort(), "classify every example, including new files")
	for (const file of files) {
		const config = JSON.parse(readFileSync(join(dir, file), "utf8"))
		const schemaErrors = validateAgainstLocalSchema(config)
		assert.equal(schemaErrors.length === 0, examples[file].schemaValid, file + ": " + schemaErrors.join(", "))
		const errors = validateConfig(config).filter((finding) => finding.severity === "error")
		assert.equal(errors.length === 0, examples[file].allocationValid, file + ": " + JSON.stringify(errors))
	}
})

test("local schema validator rejects invalid shapes offline", () => {
	for (const value of [null, [], { extra: true }, { ranges: { Invalid: [1] } }, { ignore: ["not-a-rule"] }]) {
		assert.notEqual(validateAgainstLocalSchema(value).length, 0, JSON.stringify(value))
	}
	assert.deepEqual(validateAgainstLocalSchema({ ranges: { Error: [100, 199] }, ignore: [] }), [])
})
