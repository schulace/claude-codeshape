// Checks the example comments above every regex in hooks/reshape.ts:
//   // ✓ "matches" "also matches"   ✗ "no match" "nor this"
//   const NAME = /.../
// Each ✓ example must contain a match and each ✗ example must not. Examples are JSON strings.
// Run from the mod folder: node scripts/check-regex-examples.mjs (Node 22.6+, for type stripping)
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"

const source = fs.readFileSync(new URL("../hooks/reshape.ts", import.meta.url), "utf8")
const lines = source.split("\n")
const STRING = /"((?:[^"\\]|\\.)*)"/g
const strings = (text) => [...text.matchAll(STRING)].map(([, s]) => JSON.parse(`"${s}"`))

const cases = lines.flatMap((line, i) => {
  const comment = line.match(/^\s*\/\/ ✓ (.*?)\s+✗ (.*)$/)
  const decl = (lines[i + 1] ?? "").match(/^\s*(?:export )?const (\w+) =/)
  return comment && decl ? [{ name: decl[1], line: i + 1, yes: strings(comment[1]), no: strings(comment[2]) }] : []
})
const missing = lines.flatMap((line, i) =>
  /^\s*(?:export )?const \w+ = (?:\/|new RegExp\()/.test(line) && !/^\s*\/\/ ✓/.test(lines[i - 1] ?? "") ? [`line ${i + 1}: ${line.trim().slice(0, 60)}`] : [])

const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "regex-check-")), "reshape.mts")
fs.writeFileSync(tmp, `${source}\nexport const __regexes = { ${cases.map((c) => c.name).join(", ")} }\n`)
const { __regexes } = await import(pathToFileURL(tmp).href)

const failures = cases.flatMap(({ name, line, yes, no }) => {
  const re = __regexes[name], probe = new RegExp(re.source, re.flags.replace("g", ""))
  return [
    ...yes.filter((s) => !probe.test(s)).map((s) => `${name} (line ${line}): ✓ ${JSON.stringify(s)} has no match`),
    ...no.filter((s) => probe.test(s)).map((s) => `${name} (line ${line}): ✗ ${JSON.stringify(s)} has a match`),
  ]
})
const total = cases.reduce((n, c) => n + c.yes.length + c.no.length, 0)
console.log(`${cases.length} regexes, ${total} examples, ${failures.length} wrong`)
missing.forEach((m) => console.log(`no examples: ${m}`))
failures.forEach((f) => console.log(f))
process.exit(failures.length || missing.length ? 1 : 0)
