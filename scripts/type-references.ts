import { readFileSync, writeFileSync } from "node:fs"

const LINES = '/// <reference types="node" />\n/// <reference lib="esnext.disposable" />\n'

let count = 0
for (const file of new Bun.Glob("dist/**/*.d.mts").scanSync(".")) {
  const text = readFileSync(file, "utf8")
  if (!text.startsWith(LINES)) writeFileSync(file, LINES + text)
  count++
}
if (count === 0) throw new Error("type-references: no dist/**/*.d.mts; run it after the build")
console.log(`type-references: ${count} type files ask for node's types`)
