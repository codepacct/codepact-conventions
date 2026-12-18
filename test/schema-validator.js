const { readFileSync } = require("node:fs")
const { join } = require("node:path")

const schema = JSON.parse(
	readFileSync(join(__dirname, "../schema/codepact.config.schema.json"), "utf8"),
)

function validateAgainstLocalSchema(config) {
	const errors = []
	if (config === null || typeof config !== "object" || Array.isArray(config)) {
		return ["Root value must be a JSON object"]
	}

	const allowedTopKeys = new Set(Object.keys(schema.properties))
	for (const key of Object.keys(config)) {
		if (schema.additionalProperties === false && !allowedTopKeys.has(key)) {
			errors.push(`Unexpected top-level property "${key}"`)
		}
	}

	if (config.$schema !== undefined && typeof config.$schema !== "string") {
		errors.push('"$schema" must be a string')
	}

	if (config.ranges !== undefined) {
		if (config.ranges === null || typeof config.ranges !== "object" || Array.isArray(config.ranges)) {
			errors.push('"ranges" must be an object')
		} else {
			const namePattern = new RegExp(schema.properties.ranges.propertyNames.pattern)
			const itemSpec = schema.properties.ranges.additionalProperties.items
			for (const [name, bounds] of Object.entries(config.ranges)) {
				if (!namePattern.test(name)) {
					errors.push(`Invalid enum name "${name}"`)
				}
				if (!Array.isArray(bounds) || bounds.length !== 2) {
					errors.push(`Range for "${name}" must have exactly 2 items`)
					continue
				}
				for (const bound of bounds) {
					if (!Number.isInteger(bound) || bound < itemSpec.minimum || bound > itemSpec.maximum) {
						errors.push(`Range bound ${JSON.stringify(bound)} for "${name}" is out of u32 range`)
					}
				}
			}
		}
	}

	if (config.ignore !== undefined) {
		if (!Array.isArray(config.ignore)) {
			errors.push('"ignore" must be an array')
		} else {
			const allowedRules = new Set(schema.properties.ignore.items.enum)
			const seen = new Set()
			for (const entry of config.ignore) {
				if (typeof entry !== "string" || !allowedRules.has(entry)) {
					errors.push(`Unknown ignored rule "${entry}" in schema enum`)
				}
				if (seen.has(entry)) {
					errors.push(`Duplicate ignored rule "${entry}"`)
				}
				seen.add(entry)
			}
		}
	}

	return errors
}


module.exports = { validateAgainstLocalSchema }
