const test = require("node:test")
const assert = require("node:assert/strict")

const { findErrorEnums } = require("../src/scan.js")

test("finds bare and qualified contracterror enums", () => {
	const source = [
		"#[contracterror]",
		"pub enum TokenError { NotInit = 100 }",
		"#[soroban_sdk::contracterror]",
		"enum RouterError { Bad = 200 }",
	].join("\n")
	assert.deepEqual(findErrorEnums(source), ["TokenError", "RouterError"])
})

test("finds path-qualified attributes with whitespace inside brackets once", () => {
	const source = [
		"#[soroban_sdk::contracterror]",
		"pub enum VaultError { Locked = 100 }",
		"#[ soroban_sdk :: contracterror ]",
		"pub enum PoolError { Empty = 200 }",
		"#[ soroban_sdk::contracterror ]",
		"pub enum VaultError { StillLocked = 101 }",
	].join("\n")
	assert.deepEqual(findErrorEnums(source), ["VaultError", "PoolError"])
})

test("ignores commented and quoted attributes", () => {
	const source = [
		"// #[contracterror]",
		"// enum Commented { A = 1 }",
		"const TEXT: &str = \"#[contracterror] enum Quoted { A = 1 }\";",
		"#[contracterror]",
		"enum Real { A = 100 }",
	].join("\n")
	assert.deepEqual(findErrorEnums(source), ["Real"])
})

test("ignores attributes in doc comments and string literals", () => {
	const source = [
		"/// #[contracterror]",
		"/// pub enum Documented { A = 1 }",
		"const TEXT: &str = \"#[contracterror] enum Quoted { A = 1 }\";",
		"#[contracterror]",
		"pub enum Real { A = 100 }",
	].join("\n")
	assert.deepEqual(findErrorEnums(source), ["Real"])
})

test("deduplicates repeated enum names", () => {
	const source = [
		"#[contracterror]",
		"enum Same { A = 100 }",
		"#[contracterror]",
		"enum Same { B = 101 }",
	].join("\n")
	assert.deepEqual(findErrorEnums(source), ["Same"])
})

test("returns an empty list when there is no attribute", () => {
	assert.deepEqual(findErrorEnums("pub enum Plain { A = 1 }"), [])
})


test("only scans enums attached to the attribute", () => {
	assert.deepEqual(findErrorEnums("#[contracterror]\nstruct NotAnEnum;\nenum Unrelated { A }\n#[contracterror]\n#[derive(Debug)]\npub(crate) enum Real { A }"), ["Real"])
})
