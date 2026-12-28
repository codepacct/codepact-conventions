const test = require("node:test")
const assert = require("node:assert/strict")
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs")
const { tmpdir } = require("node:os")
const { join } = require("node:path")
const { spawnSync } = require("node:child_process")

const cli = require.resolve("../bin/validate-config.js")

function runCli(args, options = {}) {
	return spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", ...options })
}

test("invalid enum names produce actionable errors", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-names-"))
	try {
		const file = join(dir, "config.json")
		for (const name of ["Token Error", "token-error", "12Error", "", "_", "enum", "r#TokenError"]) {
			writeFileSync(file, JSON.stringify({ ranges: { [name]: [100, 199] } }))
			const result = runCli([file, "--json"])
			assert.equal(result.status, 1, name)
			const finding = JSON.parse(result.stdout).findings.find((entry) => entry.rule === "invalid-enum-name")
			assert.ok(finding, name)
			assert.match(finding.message, /TokenError/)
			assert.match(finding.message, /raw identifiers/)
		}
		for (const name of ["TokenError", "_Private", "Échec", "Error2"]) {
			writeFileSync(file, JSON.stringify({ ranges: { [name]: [100, 199] } }))
			const result = runCli([file, "--json"])
			assert.equal(result.status, 0, name + ": " + result.stdout)
		}
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--help prints usage and exits 0", () => {
	for (const flag of ["--help", "-h"]) {
		const result = runCli([flag])
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /Usage: validate-config/)
		assert.match(result.stdout, /validate-config --explain <rule>/)
		assert.equal(result.stderr, "")
	}
})

test("--explain prints a rule explanation from the spec", () => {
	const result = runCli(["--explain", "gapless-allocation"])
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /Title: Blocks SHOULD be allocated with gaps/)
	assert.match(result.stdout, /Spec section: 5/)
	assert.match(result.stdout, /Why it matters: A contract that outgrows an adjacent block/)
	assert.match(result.stdout, /Fix: Allocate aligned 100-code blocks/)
})

test("--explain accepts the documented range-overlap rule id", () => {
	const result = runCli(["--explain", "range-overlap"])
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /Rule: range-overlap/)
	assert.match(result.stdout, /Title: Blocks MUST NOT overlap/)
	assert.match(result.stdout, /Spec section: 4/)
	assert.match(result.stdout, /Why it matters: Overlapping blocks make a code's owning enum ambiguous/)
	assert.match(result.stdout, /Fix: Move one enum's block to a distinct, non-overlapping range/)
})

test("--explain unknown rule ids exit 2 and list valid ids", () => {
	const result = runCli(["--explain", "not-a-rule"])
	assert.equal(result.status, 2)
	assert.match(result.stderr, /Unknown rule id: not-a-rule/)
	assert.match(
		result.stderr,
		/Valid rule ids: gapless-allocation, implicit-discriminant, range-overlap, reserved-range/,
	)
})

test("missing arguments, unknown flags, and extra positional args exit 2 with usage", () => {
	const missing = runCli([])
	assert.equal(missing.status, 2)
	assert.match(missing.stderr, /No config file given/)
	assert.match(missing.stderr, /Usage: validate-config/)

	const unknownFlag = runCli(["examples/valid.codepact.config.json", "--bogus"])
	assert.equal(unknownFlag.status, 2)
	assert.match(unknownFlag.stderr, /Unknown option: --bogus/)
	assert.match(unknownFlag.stderr, /Usage: validate-config/)

	const extraPositional = runCli([
		"examples/valid.codepact.config.json",
		"examples/invalid.codepact.config.json",
	])
	assert.equal(extraPositional.status, 2)
	assert.match(extraPositional.stderr, /Expected a single config file/)
	assert.match(extraPositional.stderr, /Usage: validate-config/)
})

test("valid config exits 0, advice exits 0 without --strict and 1 with --strict", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-"))
	try {
		const cleanFile = join(dir, "clean.json")
		writeFileSync(
			cleanFile,
			JSON.stringify({ ranges: { TokenError: [100, 199], RouterError: [300, 399] } }),
		)
		const clean = runCli([cleanFile, "--strict"])
		assert.equal(clean.status, 0, clean.stderr)
		assert.match(clean.stdout, /conforms to the allocation convention/)

		const adviceFile = join(dir, "advice.json")
		for (const [config, rule] of [
			[{ ranges: { TokenError: [100, 149], RouterError: [150, 199] } }, "gapless-allocation"],
			[{ ignore: ["implicit-discriminant", "implicit-discriminant"] }, "duplicate-ignore"],
		]) {
			writeFileSync(adviceFile, JSON.stringify(config))

			const nonStrict = runCli([adviceFile])
			assert.equal(nonStrict.status, 0, nonStrict.stderr)
			assert.ok(nonStrict.stdout.includes("advice: " + rule))

			const strict = runCli([adviceFile, "--strict"])
			assert.equal(strict.status, 1, strict.stderr)
			assert.match(strict.stdout, /0 error\(s\), 1 advisory note\(s\)/)
		}
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CRLF and LF configs produce identical findings without stray carriage returns", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-crlf-"))
	try {
		function checkConfig(name, contents) {
			const file = join(dir, name)
			writeFileSync(file, contents)

			const json = runCli([file, "--json"])
			assert.equal(json.status, 1, json.stderr)
			assert.doesNotMatch(json.stderr, /\r/)
			const { findings } = JSON.parse(json.stdout)
			assert.equal(findings.length, 1)
			assert.equal(findings[0].rule, "reserved-range")
			assert.match(findings[0].message, /TokenError/)
			assert.doesNotMatch(findings[0].message, /\r/)

			const text = runCli([file])
			assert.equal(text.status, 1, text.stderr)
			assert.doesNotMatch(text.stderr, /\r/)
			assert.match(text.stdout, /error: reserved-range/)
			assert.ok(text.stdout.includes(findings[0].message), text.stdout)
			assert.doesNotMatch(text.stdout, /\r/)
			return findings
		}

		const config = JSON.stringify({ ranges: { TokenError: [10, 199] } }, null, 2) + "\n"
		const lf = checkConfig("lf.json", config)
		const crlf = checkConfig("crlf.json", config.replaceAll("\n", "\r\n"))
		assert.deepEqual(crlf, lf)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--quiet suppresses findings and the summary without changing exit codes", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-quiet-"))
	try {
		const configs = {
			clean: { ranges: { TokenError: [100, 199], RouterError: [300, 399] } },
			advice: { ranges: { TokenError: [100, 149], RouterError: [150, 199] } },
			errors: { ranges: { TokenError: [100, 199], RouterError: [150, 249] } },
		}
		for (const [name, flags, status] of [
			["clean", [], 0],
			["advice", [], 0],
			["advice", ["--strict"], 1],
			["errors", [], 1],
		]) {
			const label = [name, ...flags].join(" ")
			const file = join(dir, name + ".json")
			writeFileSync(file, JSON.stringify(configs[name]))

			const loud = runCli([file, ...flags])
			assert.equal(loud.status, status, label)
			assert.notEqual(loud.stdout, "", label)

			const quiet = runCli([file, ...flags, "--quiet"])
			assert.equal(quiet.status, status, label)
			assert.equal(quiet.stdout, "", label)
			assert.equal(quiet.stderr, "", label)

			const json = runCli([file, ...flags, "--json"])
			const quietJson = runCli([file, ...flags, "--json", "--quiet"])
			assert.equal(quietJson.status, status, label)
			assert.equal(quietJson.stdout, json.stdout, label)
		}
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--quiet still reports problems that exit 2 and is rejected with --init", () => {
	const missing = runCli(["does-not-exist.json", "--quiet"])
	assert.equal(missing.status, 2)
	assert.equal(missing.stdout, "")
	assert.match(missing.stderr, /Could not read "does-not-exist.json"/)

	const init = runCli(["--init", "contracts/", "--quiet"])
	assert.equal(init.status, 2)
	assert.match(init.stderr, /--quiet is only supported when validating a config/)
})

test("--json returns findings and a summary", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-json-"))
	try {
		const file = join(dir, "config.json")
		writeFileSync(file, JSON.stringify({ ranges: { TokenError: [10, 199] } }))
		const result = runCli([file, "--json"])
		assert.equal(result.status, 1, result.stderr)
		const report = JSON.parse(result.stdout)
		assert.equal(report.file, file)
		assert.equal(report.summary.errors, 1)
		assert.equal(report.findings[0].rule, "reserved-range")
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})


test("--init aligns every starter block to a multiple of 100", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-align-"))
	const previous = process.cwd()
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)

		writeFileSync(
			join(contracts, "alpha.rs"),
			"#[contracterror]\npub enum AlphaError { First = 100 }\n",
		)
		writeFileSync(
			join(contracts, "beta.rs"),
			"#[contracterror]\npub enum BetaError { Second = 200 }\n",
		)
		writeFileSync(
			join(contracts, "gamma.rs"),
			"#[contracterror]\npub enum GammaError { Third = 300 }\n",
		)

		process.chdir(dir)
		const result = runCli(["--init", contracts, "--json"])
		assert.equal(result.status, 0, result.stderr)

		const report = JSON.parse(result.stdout)
		assert.equal(report.enums.length, 3)
		assert.equal(Object.keys(report.ranges).length, 3)

		const ranges = report.enums
			.map((name) => report.ranges[name])
			.sort((a, b) => a[0] - b[0])

		for (let i = 0; i < ranges.length; i++) {
			const [low] = ranges[i]
			assert.equal(
				low % 100,
				0,
				`Expected block start ${low} to be a multiple of 100`,
			)
			if (i > 0) {
				assert.ok(
					ranges[i][0] - ranges[i - 1][1] - 1 >= 100,
					`Expected at least 100 unused codes between ${ranges[i - 1]} and ${ranges[i]}`,
				)
			}
		}
		assert.deepEqual(ranges, [[100, 199], [300, 399], [500, 599]])
	} finally {
		process.chdir(previous)
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init ignores enum attributes in doc comments and strings", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-init-comments-"))
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)
		writeFileSync(
			join(contracts, "token.rs"),
			[
				"/// #[contracterror]",
				"/// pub enum Documented { A = 1 }",
				"const TEXT: &str = \"#[contracterror] enum Quoted { A = 1 }\";",
				"#[contracterror]",
				"pub enum TokenError { NotInit = 100 }",
				"",
			].join("\n"),
		)

		const result = runCli(["--init", contracts, "--json"], { cwd: dir })
		assert.equal(result.status, 0, result.stderr)
		const report = JSON.parse(result.stdout)
		assert.deepEqual(report.enums, ["TokenError"])
		assert.deepEqual(report.ranges, { TokenError: [100, 199] })
		assert.equal(Object.hasOwn(report.ranges, "Documented"), false)
		assert.equal(Object.hasOwn(report.ranges, "Quoted"), false)

		const config = JSON.parse(readFileSync(join(dir, "codepact.config.json"), "utf8"))
		assert.deepEqual(Object.keys(config.ranges), ["TokenError"])
		assert.deepEqual(config.ranges.TokenError, [100, 199])
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init writes a starter config and keeps existing allocations", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-init-"))
	const previous = process.cwd()
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)
		writeFileSync(
			join(contracts, "token.rs"),
			"#[contracterror]\npub enum TokenError { NotInit = 100 }\n",
		)
		writeFileSync(
			join(contracts, "router.rs"),
			"// #[contracterror]\n#[soroban_sdk::contracterror]\npub enum RouterError { Bad = 200 }\n",
		)
		process.chdir(dir)
		const first = runCli(["--init", contracts, "--json"])
		assert.equal(first.status, 0, first.stderr)
		const report = JSON.parse(first.stdout)
		assert.deepEqual(report.enums, ["RouterError", "TokenError"])
		assert.deepEqual(report.ranges.RouterError, [100, 199])
		assert.deepEqual(report.ranges.TokenError, [300, 399])
		assert.ok(existsSync(join(dir, "codepact.config.json")))

		const config = JSON.parse(readFileSync(join(dir, "codepact.config.json"), "utf8"))
		assert.deepEqual(Object.keys(config.ranges), ["RouterError", "TokenError"])

		const second = runCli(["--init", contracts])
		assert.equal(second.status, 0, second.stderr)
		assert.match(second.stdout, /kept RouterError/)
	} finally {
		process.chdir(previous)
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init --start sets the first low bound and rejects values below 100", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-start-"))
	const previous = process.cwd()
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)
		writeFileSync(
			join(contracts, "token.rs"),
			"#[contracterror]\npub enum TokenError { NotInit = 1000 }\n",
		)
		writeFileSync(
			join(contracts, "router.rs"),
			"#[contracterror]\npub enum RouterError { Bad = 1110 }\n",
		)
		process.chdir(dir)

		for (const badStart of ["99", "0", "-10", "abc"]) {
			const invalid = runCli(["--init", contracts, "--start", badStart])
			assert.equal(invalid.status, 2)
			assert.match(invalid.stderr, /--start (must be|requires) an integer >= 100/)
			assert.ok(!existsSync(join(dir, "codepact.config.json")))
		}

		const missingValue = runCli(["--init", contracts, "--start"])
		assert.equal(missingValue.status, 2)
		assert.match(missingValue.stderr, /--start requires an integer >= 100/)

		const custom = runCli(["--init", contracts, "--start", "1001", "--json"])
		assert.equal(custom.status, 0, custom.stderr)
		const report = JSON.parse(custom.stdout)
		assert.deepEqual(report.enums, ["RouterError", "TokenError"])
		assert.deepEqual(report.ranges.RouterError, [1100, 1199])
		assert.deepEqual(report.ranges.TokenError, [1300, 1399])
	} finally {
		process.chdir(previous)
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init ignores attributes in doc comments and string literals", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-init-ignore-"))
	const previous = process.cwd()
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)
		writeFileSync(
			join(contracts, "sample.rs"),
			[
				"/// Example: #[contracterror] pub enum DocCommentError { A = 1 }",
				"/* #[contracterror] pub enum BlockCommentError { B = 2 } */",
				'const EXAMPLE: &str = "#[contracterror] pub enum StringError { C = 3 }";',
				"#[contracterror]",
				"pub enum RealError { D = 100 }",
			].join("\n"),
		)
		process.chdir(dir)
		const result = runCli(["--init", contracts, "--json"])
		assert.equal(result.status, 0, result.stderr)
		const report = JSON.parse(result.stdout)
		assert.deepEqual(report.enums, ["RealError"])
		assert.deepEqual(Object.keys(report.ranges), ["RealError"])
	} finally {
		process.chdir(previous)
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init reports a directory with no error enums", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-empty-"))
	const previous = process.cwd()
	try {
		process.chdir(dir)
		const result = runCli(["--init", dir])
		assert.equal(result.status, 2)
		assert.match(result.stderr, /No #\[contracterror\] enums found/)
	} finally {
		process.chdir(previous)
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init rejects --strict instead of silently ignoring it", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-init-strict-"))
	try {
		writeFileSync(
			join(dir, "token.rs"),
			"#[contracterror]\npub enum TokenError { NotInit = 100 }\n",
		)
		const result = spawnSync(process.execPath, [cli, "--init", dir, "--strict"], {
			cwd: dir,
			encoding: "utf8",
		})
		assert.equal(result.status, 2, result.stderr)
		assert.match(result.stderr, /--strict is only supported when validating a config/)
		assert.equal(existsSync(join(dir, "codepact.config.json")), false)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("error findings exit 1, and malformed JSON or missing files exit 2", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-err-"))
	try {
		const errorFile = join(dir, "error.json")
		writeFileSync(errorFile, JSON.stringify({ ranges: { TokenError: [10, 199] } }))
		const failed = runCli([errorFile])
		assert.equal(failed.status, 1, failed.stderr)
		assert.match(failed.stdout, /error: reserved-range/)

		const malformedFile = join(dir, "broken.json")
		writeFileSync(malformedFile, "{ not valid json")
		const malformed = runCli([malformedFile])
		assert.equal(malformed.status, 2)
		assert.match(malformed.stderr, /Could not read/)

		const missingFile = runCli([join(dir, "does-not-exist.json")])
		assert.equal(missingFile.status, 2)
		assert.match(missingFile.stderr, /Could not read/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("non-object config roots exit 1 with malformed rule", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-root-"))
	try {
		const cases = [
			["array.json", "[]"],
			["string.json", JSON.stringify("{}")],
			["null.json", "null"],
		]
		for (const [name, contents] of cases) {
			const file = join(dir, name)
			writeFileSync(file, contents)
			const result = runCli([file])
			assert.equal(result.status, 1, `${name}: ${result.stderr}`)
			assert.match(result.stdout, /error: malformed/)
			assert.match(result.stdout, /configuration must be a JSON object/)
		}
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

function assertMatchesSchema(value, schema, path = "$") {
  if (schema.enum) {
    assert.ok(schema.enum.includes(value), `${path}: expected one of ${JSON.stringify(schema.enum)}, got ${JSON.stringify(value)}`);
  }
  if (schema.type === "object") {
    assert.equal(typeof value, "object", `${path}: expected object`);
    assert.ok(value !== null && !Array.isArray(value), `${path}: expected non-null object`);
    for (const key of schema.required ?? []) {
      assert.ok(Object.prototype.hasOwnProperty.call(value, key), `${path}: missing required key "${key}"`);
    }
    if (schema.additionalProperties === false && schema.properties) {
      for (const key of Object.keys(value)) {
        assert.ok(Object.prototype.hasOwnProperty.call(schema.properties, key), `${path}: unexpected key "${key}"`);
      }
    }
    for (const [key, propSchema] of Object.entries(schema.properties ?? {})) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        assertMatchesSchema(value[key], propSchema, `${path}.${key}`);
      }
    }
  } else if (schema.type === "array") {
    assert.ok(Array.isArray(value), `${path}: expected array`);
    if (schema.items) {
      value.forEach((item, index) => assertMatchesSchema(item, schema.items, `${path}[${index}]`));
    }
  } else if (schema.type === "string") {
    assert.equal(typeof value, "string", `${path}: expected string`);
    if (typeof schema.minLength === "number") {
      assert.ok(value.length >= schema.minLength, `${path}: expected length >= ${schema.minLength}`);
    }
  } else if (schema.type === "integer") {
    assert.equal(typeof value, "number", `${path}: expected integer`);
    assert.ok(Number.isInteger(value), `${path}: expected integer`);
    if (typeof schema.minimum === "number") {
      assert.ok(value >= schema.minimum, `${path}: expected >= ${schema.minimum}`);
    }
  } else if (schema.type === "boolean") {
    assert.equal(typeof value, "boolean", `${path}: expected boolean`);
  }
}

test("--json output validates against schema/validate-output.schema.json and detects schema drift", () => {
  const outputSchema = JSON.parse(
    require("node:fs").readFileSync(join(__dirname, "..", "schema", "validate-output.schema.json"), "utf8")
  );

  assert.equal(outputSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.match(
    outputSchema.$id,
    /^https:\/\/raw\.githubusercontent\.com\/codepacct\/codepact-conventions\/main\/schema\/validate-output\.schema\.json$/
  );

  const validRes = runCli(["--json", join(__dirname, "..", "examples", "valid.codepact.config.json")]);
  assert.equal(validRes.status, 0, validRes.stderr);
  assertMatchesSchema(JSON.parse(validRes.stdout), outputSchema);

  const invalidRes = runCli(["--json", "--strict", join(__dirname, "..", "examples", "invalid.codepact.config.json")]);
  assert.equal(invalidRes.status, 1);
  const sampleOutput = JSON.parse(invalidRes.stdout);
  assertMatchesSchema(sampleOutput, outputSchema);

  assert.throws(() => {
    assertMatchesSchema({ ...sampleOutput, renamedField: true }, outputSchema);
  });
  assert.throws(() => {
    assertMatchesSchema(
      {
        ...sampleOutput,
        findings: [{ severity: "warning", rule: "range-overlap", spec: "4", message: "drift" }],
      },
      outputSchema
    );
  });
});

test("--init sorts generated ranges by enum name regardless of source order", () => {
  const dir = mkdtempSync(join(tmpdir(), "codepact-init-sort-"));
  const work = mkdtempSync(join(tmpdir(), "codepact-init-sort-work-"));
  try {
    // Source order in a_first.rs has Zeta before Alpha; b_second.rs has Beta.
    writeFileSync(
      join(dir, "a_first.rs"),
      "#[contracterror]\npub enum ZetaError { A = 100 }\n\n#[contracterror]\npub enum AlphaError { B = 200 }\n"
    );
    writeFileSync(
      join(dir, "b_second.rs"),
      "#[contracterror]\npub enum BetaError { C = 300 }\n"
    );

    const first = runCli(["--init", dir, "--json"], { cwd: work });
    assert.equal(first.status, 0, first.stderr);
    const parsedFirst = JSON.parse(first.stdout);
    assert.deepEqual(Object.keys(parsedFirst.ranges), ["AlphaError", "BetaError", "ZetaError"]);
    assert.deepEqual(parsedFirst.enums, ["AlphaError", "BetaError", "ZetaError"]);

    // Repeated run over the same tree produces identical config.
    const secondWork = mkdtempSync(join(tmpdir(), "codepact-init-sort-work2-"));
    try {
      const second = runCli(["--init", dir, "--json"], { cwd: secondWork });
      assert.equal(second.status, 0, second.stderr);
      const parsedSecond = JSON.parse(second.stdout);
      assert.deepEqual(parsedSecond.ranges, parsedFirst.ranges);
    } finally {
      rmSync(secondWork, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("--init preserves existing blocks and config, adds after the highest block and previews safely", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-preserve-"))
	try {
		writeFileSync(join(dir, "e.rs"), "#[contracterror]\nenum Kept { A = 1 }\n#[contracterror]\nenum Added { A = 2 }\n")
		const file = join(dir, "codepact.config.json")
		const original = JSON.stringify({ $schema: "schema.json", ignore: ["implicit-discriminant"], ranges: { Kept: [300, 399], NotScanned: [900, 999] } })
		writeFileSync(file, original)
		const preview = runCli(["--init", dir, "--dry-run", "--json"], { cwd: dir })
		assert.equal(preview.status, 0, preview.stderr)
		const plan = JSON.parse(preview.stdout)
		assert.deepEqual(plan.kept, ["Kept"])
		assert.deepEqual(plan.added, ["Added"])
		assert.deepEqual(plan.ranges, { Kept: [300, 399], NotScanned: [900, 999], Added: [1100, 1199] })
		assert.equal(readFileSync(file, "utf8"), original)
		const result = runCli(["--init", dir], { cwd: dir })
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /added Added/)
		assert.match(result.stdout, /kept Kept/)
		const saved = JSON.parse(readFileSync(file, "utf8"))
		assert.equal(saved.$schema, "schema.json")
		assert.deepEqual(saved.ignore, ["implicit-discriminant"])
		assert.deepEqual(saved.ranges, plan.ranges)
		const force = runCli(["--init", dir, "--force", "--json"], { cwd: dir })
		assert.equal(force.status, 0, force.stderr)
		assert.deepEqual(JSON.parse(force.stdout).ranges, { Added: [100, 199], Kept: [300, 399] })
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test("--init rejects broken existing files and overflow without overwriting", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-protect-"))
	try {
		writeFileSync(join(dir, "e.rs"), "#[contracterror]\nenum Added { A = 1 }\n")
		const file = join(dir, "codepact.config.json")
		for (const content of ["{", JSON.stringify({ ranges: { Bad: [200, 100] } }), JSON.stringify({ ranges: { Full: [4294967200, 4294967295] } })]) {
			writeFileSync(file, content)
			const result = runCli(["--init", dir], { cwd: dir })
			assert.equal(result.status, 2)
			assert.equal(readFileSync(file, "utf8"), content)
		}
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test("--init dry-run creates no file and handles prototype-like enum names", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-preview-"))
	try {
		writeFileSync(join(dir, "e.rs"), "#[contracterror]\nenum __proto__ { A = 1 }\n")
		const args = ["--init", dir, "--start", "1000", "--json"]
		const preview = runCli([...args, "--dry-run"], { cwd: dir })
		assert.equal(preview.status, 0, preview.stderr)
		assert.deepEqual(JSON.parse(preview.stdout).ranges.__proto__, [1000, 1099])
		assert.equal(existsSync(join(dir, "codepact.config.json")), false)
		const run = runCli(args, { cwd: dir })
		assert.equal(run.status, 0, run.stderr)
		assert.deepEqual(JSON.parse(readFileSync(join(dir, "codepact.config.json"), "utf8")).ranges.__proto__, [1000, 1099])
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test("--init --force --dry-run previews regeneration without replacing an existing file", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-force-preview-"))
	try {
		writeFileSync(join(dir, "e.rs"), "#[contracterror]\nenum Fresh { A = 1 }\n")
		const file = join(dir, "codepact.config.json")
		const original = JSON.stringify({ ranges: { Fresh: [900, 999] } })
		writeFileSync(file, original)
		const result = runCli(["--init", dir, "--force", "--dry-run", "--json"], { cwd: dir })
		assert.equal(result.status, 0, result.stderr)
		const report = JSON.parse(result.stdout)
		assert.deepEqual(report.ranges.Fresh, [100, 199])
		assert.deepEqual(report.added, ["Fresh"])
		assert.deepEqual(report.kept, [])
		assert.equal(readFileSync(file, "utf8"), original)
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test("--init --output writes to a nested path, validates parent dir, and protects existing targets", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-output-"))
	try {
		const contracts = join(dir, "contracts")
		const nestedDir = join(dir, "config", "ci")
		mkdirSync(contracts)
		mkdirSync(nestedDir, { recursive: true })
		writeFileSync(
			join(contracts, "token.rs"),
			"#[contracterror]\npub enum TokenError { NotInit = 100 }\n",
		)

		const nestedTarget = join(nestedDir, "custom.config.json")
		const created = runCli(["--init", contracts, "--output", nestedTarget, "--json"], { cwd: dir })
		assert.equal(created.status, 0, created.stderr)
		const report = JSON.parse(created.stdout)
		assert.equal(report.written, nestedTarget)
		assert.deepEqual(report.ranges, { TokenError: [100, 199] })
		assert.equal(existsSync(nestedTarget), true)
		assert.equal(existsSync(join(dir, "codepact.config.json")), false)

		const missingParent = join(dir, "does-not-exist", "codepact.config.json")
		const missingRes = runCli(["--init", contracts, "--output", missingParent], { cwd: dir })
		assert.equal(missingRes.status, 2)
		assert.match(missingRes.stderr, /Output directory does not exist/)
		assert.equal(existsSync(missingParent), false)

		const broken = "{"
		writeFileSync(nestedTarget, broken)
		const refused = runCli(["--init", contracts, "--output", nestedTarget], { cwd: dir })
		assert.equal(refused.status, 2)
		assert.equal(readFileSync(nestedTarget, "utf8"), broken)

		const missingArg = runCli(["--init", contracts, "--output"], { cwd: dir })
		assert.equal(missingArg.status, 2)
		assert.match(missingArg.stderr, /--output requires a file path/)

		const withoutInit = runCli(["examples/valid.codepact.config.json", "--output", nestedTarget])
		assert.equal(withoutInit.status, 2)
		assert.match(withoutInit.stderr, /--output can only be used with --init/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init --dry-run prints text preview, writes nothing, combines with --json, and requires --init", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-dry-run-"))
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)
		writeFileSync(
			join(contracts, "token.rs"),
			"#[contracterror]\npub enum TokenError { NotInit = 100 }\n",
		)
		writeFileSync(
			join(contracts, "router.rs"),
			"#[contracterror]\npub enum RouterError { Bad = 200 }\n",
		)

		const textPreview = runCli(["--init", contracts, "--dry-run"], { cwd: dir })
		assert.equal(textPreview.status, 0, textPreview.stderr)
		assert.match(textPreview.stdout, /Would write .*codepact\.config\.json with 2 scanned block\(s\)\./)
		assert.match(textPreview.stdout, /added RouterError 100-199/)
		assert.match(textPreview.stdout, /added TokenError 300-399/)
		assert.equal(existsSync(join(dir, "codepact.config.json")), false)

		const jsonPreview = runCli(["--init", contracts, "--dry-run", "--json"], { cwd: dir })
		assert.equal(jsonPreview.status, 0, jsonPreview.stderr)
		const report = JSON.parse(jsonPreview.stdout)
		assert.equal(report.written, null)
		assert.equal(report.dryRun, true)
		assert.deepEqual(report.ranges, { RouterError: [100, 199], TokenError: [300, 399] })
		assert.equal(existsSync(join(dir, "codepact.config.json")), false)

		const withoutInit = runCli(["examples/valid.codepact.config.json", "--dry-run"])
		assert.equal(withoutInit.status, 2)
		assert.match(withoutInit.stderr, /--force and --dry-run can only be used with --init/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("unknown top-level key exits 1 and reports unknown-key in text and JSON output", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-unknown-key-"))
	try {
		const file = join(dir, "unknown-key.json")
		writeFileSync(file, JSON.stringify({ range: { TokenError: [100, 199] } }))

		const textResult = runCli([file])
		assert.equal(textResult.status, 1, textResult.stderr)
		assert.match(textResult.stdout, /error: unknown-key/)
		assert.match(textResult.stdout, /"range"/)

		const jsonResult = runCli([file, "--json"])
		assert.equal(jsonResult.status, 1, jsonResult.stderr)
		const report = JSON.parse(jsonResult.stdout)
		assert.equal(report.file, file)
		assert.equal(report.summary.errors, 1)
		assert.equal(report.findings.length, 1)
		assert.equal(report.findings[0].severity, "error")
		assert.equal(report.findings[0].rule, "unknown-key")
		assert.match(report.findings[0].message, /"range"/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})


test("--check compares source enums and allocations and retains config checks", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-check-"))
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)
		mkdirSync(join(contracts, "nested"))
		writeFileSync(join(contracts, "nested", "errors.rs"), "#[contracterror]\npub enum TokenError { A = 100 }\n#[contracterror]\nenum ExtraError { B = 300 }\n")
		const config = join(dir, "config.json")
		writeFileSync(config, JSON.stringify({ ranges: { TokenError: [1, 99], GoneError: [300, 399] } }))
		const result = runCli([config, "--check", contracts, "--json"])
		assert.equal(result.status, 1, result.stderr)
		const report = JSON.parse(result.stdout)
		assert.deepEqual(report.findings.map((f) => f.rule).sort(), ["missing-allocation", "missing-enum", "reserved-range"])
		assert.equal(report.summary.errors, 3)
		writeFileSync(config, JSON.stringify({ ranges: { TokenError: [100, 199], ExtraError: [300, 399] } }))
		assert.equal(runCli(["--check", contracts, config, "--strict"]).status, 0)
		for (const args of [[config, "--check"], [config, "--check", join(dir, "missing")], [config, "--check", config], ["--init", contracts, "--check", contracts], [config, "--check", contracts, "--check", contracts]]) {
			assert.equal(runCli(args).status, 2, args.join(" "))
		}
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test("--init refuses a directory with no Rust files, names it, and writes no config", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-conv-no-rust-"))
	try {
		const contracts = join(dir, "no-rust-dir")
		mkdirSync(contracts)
		writeFileSync(join(contracts, "README.md"), "# not rust\n")

		const result = runCli(["--init", contracts], { cwd: dir })
		assert.equal(result.status, 2)
		assert.ok(result.stderr.includes(contracts), `expected directory in stderr: ${result.stderr}`)
		assert.match(result.stderr, /No #\[contracterror\] enums found/)
		assert.equal(existsSync(join(dir, "codepact.config.json")), false)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--version --json prints the package version as JSON and --version stays plain text", () => {
	const { version } = require("../package.json")
	for (const args of [["--version", "--json"], ["--json", "--version"], ["-v", "--json"]]) {
		const result = runCli(args)
		assert.equal(result.status, 0, result.stderr)
		assert.equal(result.stdout, JSON.stringify({ version }) + "\n")
		assert.equal(result.stderr, "")
	}
	for (const flag of ["--version", "-v"]) {
		const result = runCli([flag])
		assert.equal(result.status, 0, result.stderr)
		assert.equal(result.stdout, version + "\n")
	}
})
