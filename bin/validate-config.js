#!/usr/bin/env node

/**
 * Validate a codepact.config.json against SPEC.md, or generate a starter file.
 *
 *   node bin/validate-config.js path/to/codepact.config.json [--strict] [--json]
 *   node bin/validate-config.js --init contracts/ [--start <n>] [--output <file>] [--force] [--dry-run] [--json]
 *   node bin/validate-config.js --explain <rule>
 *   node bin/validate-config.js --list-rules [--json]
 *
 * Exit codes: 0 clean, 1 findings, 2 could not run.
 */

const fs = require("node:fs")
const path = require("node:path")

const { validateConfig, summarize, RULES } = require("../src/rules.js")
const { findErrorEnums } = require("../src/scan.js")

const VERSION = JSON.parse(
	fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"),
).version

const USAGE = [
	"Usage: validate-config <config.json> [--strict] [--json] [--check <dir>]",
	"       validate-config --init <dir> [--start <n>] [--output <file>] [--force] [--dry-run] [--json]",
	"       validate-config --explain <rule>",
	"       validate-config --list-rules [--json]",
	"",
	"  --strict   Treat advice as failure.",
	"  --check <dir> Compare allocations with contracterror enums in Rust sources.",
	"  --json     Emit machine readable JSON.",
	"  --init     Scan a directory for #[contracterror] enums and write",
	"             codepact.config.json in the current directory.",
	"  --start <n> First low bound for --init (default: 100, minimum: 100).",
	"  --output <file> Target path for --init (default: codepact.config.json).",
	"  --force    Replace existing allocations when initializing.",
	"  --dry-run  Show the proposed allocations without writing.",
	"  --explain  Explain a rule id from SPEC.md.",
	"  --list-rules  List every finding id, severity and SPEC rule number.",
	"  -v, --version  Print the version.",
	"  -h, --help Show this message.",
].join("\n")

function fail(message) {
	process.stderr.write(message + "\n")
	return 2
}

function getRuleExplanations() {
	const spec = fs.readFileSync(path.join(__dirname, "..", "SPEC.md"), "utf8")
	const explanations = new Map()
	const sections = spec.split(/^### /m).slice(1)

	for (const section of sections) {
		const newline = section.indexOf("\n")
		const heading = newline === -1 ? section : section.slice(0, newline)
		const match = heading.match(/^(\d+)\. (.+?) — `([^`]+)`$/)
		if (!match) continue

		const body = newline === -1 ? "" : section.slice(newline + 1)
		const why = body.match(/^\*\*Why it matters:\*\* (.+)$/m)
		const fix = body.match(/^\*\*Fix:\*\* (.+)$/m)
		if (!why || !fix) {
			throw new Error('Rule explanation in SPEC.md is missing "Why it matters" or "Fix": ' + heading)
		}

		explanations.set(match[3], {
			title: match[2],
			section: match[1],
			why: why[1],
			fix: fix[1],
		})
	}

	return explanations
}

function explain(ruleId) {
	let explanations
	try {
		explanations = getRuleExplanations()
	} catch (error) {
		return fail("Could not read rule explanations: " + error.message)
	}

	const explanation = explanations.get(ruleId)
	if (!explanation) {
		return fail(
			"Unknown rule id: " +
				ruleId +
				"\nValid rule ids: " +
				Array.from(explanations.keys()).sort().join(", "),
		)
	}

	process.stdout.write(
		"Rule: " +
			ruleId +
			"\nTitle: " +
			explanation.title +
			"\nSpec section: " +
			explanation.section +
			"\nWhy it matters: " +
			explanation.why +
			"\nFix: " +
			explanation.fix +
			"\n",
	)
	return 0
}

function listRules(json) {
	if (json) {
		process.stdout.write(JSON.stringify({ rules: RULES }) + "\n")
		return 0
	}
	const idWidth = Math.max(...RULES.map((rule) => rule.id.length))
	process.stdout.write(
		"RULE" + " ".repeat(idWidth - 4) + "  SEVERITY  SPEC\n",
	)
	for (const rule of RULES) {
		process.stdout.write(
			rule.id +
				" ".repeat(idWidth - rule.id.length) +
				"  " +
				rule.severity.padEnd(8) +
				"  " +
				rule.spec +
				"\n",
		)
	}
	return 0
}

function collectRustFiles(root) {
	const found = []
	const stack = [root]
	const skipped = new Set([".git", "node_modules", "target", "dist", "build"])

	while (stack.length > 0) {
		const current = stack.pop()
		if (current !== root && fs.lstatSync(current).isSymbolicLink()) continue
		const stats = fs.statSync(current)
		if (stats.isDirectory()) {
			for (const entry of fs.readdirSync(current)) {
				if (skipped.has(entry)) continue
				stack.push(path.join(current, entry))
			}
			continue
		}
		if (current.endsWith(".rs")) found.push(current)
	}

	return found.sort()
}

function starterRanges(names, start = 100) {
	const ranges = {}
	let low = Math.ceil(start / 100) * 100
	for (const name of names) {
		Object.defineProperty(ranges, name, {
			value: [low, low + 99],
			enumerable: true,
			writable: true,
			configurable: true,
		})
		low += 200
	}
	return ranges
}

function init(directory, json, start = 100, force = false, dryRun = false, output = "codepact.config.json") {
	let files
	try {
		files = collectRustFiles(directory)
	} catch (error) {
		return fail('Could not read "' + directory + '": ' + error.message)
	}

	const names = []
	for (const file of files) {
		let source
		try {
			source = fs.readFileSync(file, "utf8")
		} catch (error) {
			return fail('Could not read "' + file + '": ' + error.message)
		}
		for (const name of findErrorEnums(source)) {
			if (!names.includes(name)) names.push(name)
		}
	}

	if (names.length === 0) {
		return fail('No #[contracterror] enums found under "' + directory + '".')
	}

	names.sort()

	const target = path.resolve(output)
	const parentDir = path.dirname(target)
	if (!fs.existsSync(parentDir) || !fs.statSync(parentDir).isDirectory()) {
		return fail('Output directory does not exist: "' + parentDir + '".')
	}
	let config = { ranges: {} }
	if (fs.existsSync(target) && !force) {
		try {
			config = JSON.parse(fs.readFileSync(target, "utf8"))
		} catch (error) {
			return fail('Could not read existing config "' + target + '": ' + error.message)
		}
		const errors = validateConfig(config).filter((finding) => finding.severity === "error")
		if (errors.length) return fail("Existing config is invalid: " + errors.map((entry) => entry.message).join(" "))
		config.ranges = config.ranges || {}
	}
	const kept = names.filter((name) => Object.hasOwn(config.ranges, name))
	const added = names.filter((name) => !Object.hasOwn(config.ranges, name))
	let low = start
	for (const block of Object.values(config.ranges)) low = Math.max(low, block[1] + 101)
	const generatedRanges = starterRanges(added, low)
	for (const name of added) {
		const range = generatedRanges[name]
		if (range[1] > 4294967295) return fail("Not enough u32 codes remain to allocate " + name + ".")
		Object.defineProperty(config.ranges, name, { value: range, enumerable: true, writable: true, configurable: true })
	}
	if (!dryRun) {
		try {
			fs.writeFileSync(target, JSON.stringify(config, null, 2) + "\n")
		} catch (error) {
			return fail('Could not write "' + target + '": ' + error.message)
		}
	}

	if (json) {
		process.stdout.write(JSON.stringify({ written: dryRun ? null : target, dryRun, enums: names, added, kept, ranges: config.ranges }, null, 2) + "\n")
	} else {
		process.stdout.write((dryRun ? "Would write " : "Wrote ") + target + " with " + names.length + " scanned block(s).\n")
		for (const name of names) {
			const block = config.ranges[name]
			process.stdout.write("  " + (kept.includes(name) ? "kept " : "added ") + name + " " + block[0] + "-" + block[1] + "\n")
		}
	}
	return 0
}

function main(argv) {
	const args = argv.slice(2)

	if (args.length === 0) {
		process.stderr.write("No config file given.\n" + USAGE + "\n")
		return 2
	}
	if (args.includes("-h") || args.includes("--help")) {
		process.stdout.write(USAGE + "\n")
		return 0
	}
	if (args.includes("-v") || args.includes("--version")) {
		process.stdout.write(VERSION + "\n")
		return 0
	}

	const strict = args.includes("--strict")
	const json = args.includes("--json")
	const initIndex = args.indexOf("--init")
	const startIndex = args.indexOf("--start")
	const outputIndex = args.indexOf("--output")
	const force = args.includes("--force")
	const dryRun = args.includes("--dry-run")
	const explainIndex = args.indexOf("--explain")
	const listRulesIndex = args.indexOf("--list-rules")
	const checkIndex = args.indexOf("--check")
	const known = new Set([
		"--strict",
		"--json",
		"--init",
		"--start",
		"--output",
		"--force",
		"--dry-run",
		"--explain",
		"--list-rules",
		"--check",
	])

	for (let i = 0; i < args.length; i++) {
		const argument = args[i]
		if (startIndex !== -1 && i === startIndex + 1) continue
		if (outputIndex !== -1 && i === outputIndex + 1) continue
		if (argument.startsWith("-") && !known.has(argument)) {
			return fail("Unknown option: " + argument + "\n" + USAGE)
		}
	}

	let start = 100
	let output = "codepact.config.json"
	const consumedIndices = new Set()
	if (startIndex !== -1) {
		if (initIndex === -1) {
			return fail("--start can only be used with --init.\n" + USAGE)
		}
		const rawStart = args[startIndex + 1]
		if (rawStart === undefined || !/^-?\d+$/.test(rawStart)) {
			return fail("--start requires an integer >= 100.\n" + USAGE)
		}
		start = Number(rawStart)
		if (!Number.isSafeInteger(start) || start < 100) {
			return fail("--start must be an integer >= 100.\n" + USAGE)
		}
		consumedIndices.add(startIndex)
		consumedIndices.add(startIndex + 1)
	}

	if (explainIndex !== -1) {
		if (args.length !== 2 || explainIndex !== 0 || !args[1] || args[1].startsWith("-")) {
			return fail("--explain requires exactly one rule id.\n" + USAGE)
		}
		return explain(args[1])
	}

	if (listRulesIndex !== -1) {
		const others = args.filter((argument) => argument !== "--list-rules" && argument !== "--json")
		if (others.length !== 0) {
			return fail("--list-rules takes no config path or other options.\n" + USAGE)
		}
		return listRules(json)
	}

	if (outputIndex !== -1) {
		if (initIndex === -1) {
			return fail("--output can only be used with --init.\n" + USAGE)
		}
		const rawOutput = args[outputIndex + 1]
		if (!rawOutput || rawOutput.startsWith("-")) {
			return fail("--output requires a file path.\n" + USAGE)
		}
		output = rawOutput
		consumedIndices.add(outputIndex)
		consumedIndices.add(outputIndex + 1)
	}

	if (checkIndex !== -1 && initIndex !== -1) return fail("--check cannot be combined with --init.\n" + USAGE)
	let checkDir = null
	if (checkIndex !== -1) {
		if (args.lastIndexOf("--check") !== checkIndex || !args[checkIndex + 1] || args[checkIndex + 1].startsWith("-")) {
			return fail("--check requires exactly one directory.\n" + USAGE)
		}
		checkDir = args[checkIndex + 1]
		consumedIndices.add(checkIndex)
		consumedIndices.add(checkIndex + 1)
	}

	if (initIndex !== -1) {
		if (strict) return fail("--strict is only supported when validating a config.\n" + USAGE)
		const directory = args[initIndex + 1]
		if (!directory || directory.startsWith("-")) {
			return fail("--init requires a directory.\n" + USAGE)
		}
		const positional = args.filter(
			(entry, index) =>
				index !== initIndex &&
				index !== initIndex + 1 &&
				!consumedIndices.has(index) &&
				!entry.startsWith("-"),
		)
		if (positional.length > 0) {
			return fail("--init does not accept a config path.\n" + USAGE)
		}
		return init(directory, json, start, force, dryRun, output)
	}

	if (force || dryRun) return fail("--force and --dry-run can only be used with --init.\n" + USAGE)

	const positional = args.filter((entry, index) => !entry.startsWith("-") && !consumedIndices.has(index))
	if (positional.length === 0) {
		return fail("No config file given.\n" + USAGE)
	}
	if (positional.length > 1) {
		return fail("Expected a single config file.\n" + USAGE)
	}

	const target = positional[0]
	let parsed
	try {
		parsed = JSON.parse(fs.readFileSync(target, "utf8"))
	} catch (error) {
		return fail('Could not read "' + target + '": ' + error.message)
	}

	const findings = validateConfig(parsed)
	if (checkDir !== null) {
		let names
		try {
			if (!fs.statSync(checkDir).isDirectory()) throw new Error("not a directory")
			names = new Set()
			for (const file of collectRustFiles(checkDir)) {
				for (const name of findErrorEnums(fs.readFileSync(file, "utf8"))) names.add(name)
			}
		} catch (error) {
			return fail('Could not scan "' + checkDir + '": ' + error.message)
		}
		const ranges = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed.ranges : null
		if (ranges === undefined || (ranges && typeof ranges === "object" && !Array.isArray(ranges))) {
			const allocations = new Set(Object.keys(ranges || {}))
			for (const name of [...names].sort()) {
				if (!allocations.has(name)) findings.push({ severity: "error", rule: "missing-allocation", spec: "-", message: name + " is defined in source but has no allocated block." })
			}
			for (const name of [...allocations].sort()) {
				if (!names.has(name)) findings.push({ severity: "error", rule: "missing-enum", spec: "-", message: name + " has an allocated block but no enum was found in source." })
			}
		}
	}
	const counts = summarize(findings)
	const failed = counts.errors > 0 || (strict && counts.advice > 0)

	if (json) {
		process.stdout.write(
			JSON.stringify({ file: target, findings, summary: counts, strict }, null, 2) + "\n",
		)
	} else {
		for (const entry of findings) {
			const spec = entry.spec === "-" ? "" : " [SPEC rule " + entry.spec + "]"
			process.stdout.write(entry.severity + ": " + entry.rule + spec + "\n  " + entry.message + "\n")
		}

		if (findings.length === 0) {
			process.stdout.write(target + " conforms to the allocation convention.\n")
		} else {
			process.stdout.write(
				"\n" + counts.errors + " error(s), " + counts.advice + " advisory note(s).\n",
			)
		}
	}

	return failed ? 1 : 0
}

process.exitCode = main(process.argv)
