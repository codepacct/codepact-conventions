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

test("--help prints usage and exits 0", () => {
	for (const flag of ["--help", "-h"]) {
		const result = runCli([flag])
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /Usage: validate-config/)
		assert.equal(result.stderr, "")
	}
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

		for (const [low] of ranges) {
			assert.equal(
				low % 100,
				0,
				`Expected block start ${low} to be a multiple of 100`,
			)
		}

		for (let i = 1; i < ranges.length; i++) {
			assert.ok(
				ranges[i][0] - ranges[i - 1][1] - 1 >= 100,
				`Expected at least 100 unused codes between ${ranges[i - 1]} and ${ranges[i]}`,
			)
		}
	} finally {
		process.chdir(previous)
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init writes a starter config and refuses to overwrite it", () => {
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
		assert.equal(second.status, 2)
		assert.match(second.stderr, /Refusing to overwrite/)
	} finally {
		process.chdir(previous)
		rmSync(dir, { recursive: true, force: true })
	}
})

test("--init --start sets the first low bound and rejects values below 100 or non-multiples of 100", () => {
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
			"#[contracterror]\npub enum RouterError { Bad = 1200 }\n",
		)
		process.chdir(dir)

		for (const badStart of ["99", "0", "-10", "150", "1001", "abc"]) {
			const invalid = runCli(["--init", contracts, "--start", badStart])
			assert.equal(invalid.status, 2)
			assert.match(invalid.stderr, /--start (must be|requires) a multiple of 100 >= 100/)
			assert.ok(!existsSync(join(dir, "codepact.config.json")))
		}

		const missingValue = runCli(["--init", contracts, "--start"])
		assert.equal(missingValue.status, 2)
		assert.match(missingValue.stderr, /--start requires a multiple of 100 >= 100/)

		const custom = runCli(["--init", contracts, "--start", "1000", "--json"])
		assert.equal(custom.status, 0, custom.stderr)
		const report = JSON.parse(custom.stdout)
		assert.deepEqual(report.enums, ["RouterError", "TokenError"])
		assert.deepEqual(report.ranges.RouterError, [1000, 1099])
		assert.deepEqual(report.ranges.TokenError, [1200, 1299])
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
        findings: [{ severity: "warning", rule: "block-overlap", spec: "4", message: "drift" }],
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
