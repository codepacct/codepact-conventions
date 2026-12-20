// Minimal offline evaluator for the keywords used by the committed config schema.
const { readFileSync } = require("node:fs")
const { join } = require("node:path")
const schema = JSON.parse(readFileSync(join(__dirname, "../schema/codepact.config.schema.json"), "utf8"))

function validateAgainstLocalSchema(value) {
	const errors = []
	function check(spec, data, location) {
		const supported = new Set(["$schema", "$id", "title", "description", "type", "properties", "required", "additionalProperties", "propertyNames", "pattern", "minItems", "maxItems", "items", "minimum", "maximum", "uniqueItems", "enum"])
		for (const keyword of Object.keys(spec)) {
			if (!supported.has(keyword)) throw new Error(`Unsupported schema keyword ${keyword} at ${location}`)
		}
		const typeMatches = {
			object: () => data !== null && typeof data === "object" && !Array.isArray(data),
			array: () => Array.isArray(data),
			string: () => typeof data === "string",
			integer: () => Number.isInteger(data),
		}
		if (spec.type && (!typeMatches[spec.type] || !typeMatches[spec.type]())) {
			errors.push(`${location}: expected ${spec.type}`)
			return
		}
		if (spec.enum && !spec.enum.some((option) => JSON.stringify(option) === JSON.stringify(data))) {
			errors.push(`${location}: ${JSON.stringify(data)} is not an allowed value`)
		}
		if (typeof data === "string" && spec.pattern && !new RegExp(spec.pattern).test(data)) errors.push(`${location}: invalid name ${JSON.stringify(data)}`)
		if (typeof data === "number") {
			if (spec.minimum !== undefined && data < spec.minimum) errors.push(`${location}: below minimum`)
			if (spec.maximum !== undefined && data > spec.maximum) errors.push(`${location}: above maximum`)
		}
		if (Array.isArray(data)) {
			if (spec.minItems !== undefined && data.length < spec.minItems) errors.push(`${location}: too few items`)
			if (spec.maxItems !== undefined && data.length > spec.maxItems) errors.push(`${location}: too many items`)
			if (spec.uniqueItems && new Set(data.map((item) => JSON.stringify(item))).size !== data.length) errors.push(`${location}: duplicate items`)
			if (spec.items) data.forEach((item, index) => check(spec.items, item, `${location}[${index}]`))
		} else if (data !== null && typeof data === "object") {
			for (const key of spec.required || []) {
				if (!Object.hasOwn(data, key)) errors.push(`${location}: missing property ${key}`)
			}
			for (const [key, item] of Object.entries(data)) {
				if (spec.propertyNames) check(spec.propertyNames, key, `${location} key`)
				if (spec.properties && Object.hasOwn(spec.properties, key)) check(spec.properties[key], item, `${location}.${key}`)
				else if (spec.additionalProperties === false) errors.push(`${location}: unexpected property ${key}`)
				else if (typeof spec.additionalProperties === "object") check(spec.additionalProperties, item, `${location}.${key}`)
			}
		}
	}
	check(schema, value, "$root")
	return errors
}

module.exports = { validateAgainstLocalSchema }
