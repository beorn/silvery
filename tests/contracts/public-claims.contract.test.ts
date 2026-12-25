/**
 * @failure The public package claims something about itself that its code or its npm surface contradicts.
 * @level l1
 * @consumer Everyone who installs @silvery from npm and reads the README or docs
 * @testonly none
 * @reach fs-walk vendor/silvery/package.json vendor/silvery/packages/ag-react/package.json vendor/silvery/README.md vendor/silvery/docs vendor/silvery/bin vendor/silvery/src/index.ts vendor/silvery/examples/bin/cli.ts
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const root = fileURLToPath(new URL("../..", import.meta.url))

function read(path: string): string {
  return readFileSync(join(root, path), "utf8")
}

function markdownFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const rel = `${dir}/${name}`
    if (statSync(join(root, rel)).isDirectory()) markdownFiles(rel, out)
    else if (name.endsWith(".md")) out.push(rel)
  }
  return out
}

/** Every `.ts`/`.tsx` file under a source root, for the type half of the entry point's surface. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const rel = `${dir}/${name}`
    if (statSync(join(root, rel)).isDirectory()) sourceFiles(rel, out)
    else if (/\.tsx?$/u.test(name) && !name.endsWith(".d.ts")) out.push(rel)
  }
  return out
}

/**
 * Names a doc imports from the public entry point that it does not carry.
 *
 * Both shapes of import statement count: the pages this bead fixed used one line
 * (`import { VirtualList } from "silvery"`) and the reference pages used several,
 * and a doc teaches a throwing import either way. `import type` is skipped — a type
 * cannot throw — and a name imported with the `type` modifier is skipped with it.
 */
function missingEntryPointImports(
  text: string,
  exposed: { values: Set<string>; types: Set<string> },
): string[] {
  const missing: string[] = []
  const statement =
    /^[ \t]*import\s+(type\s+)?(?:\{([^}]*)\}|(\w+))(?:\s*,\s*\{([^}]*)\})?\s+from\s+["']silvery["']/gmu
  for (const m of text.matchAll(statement)) {
    if (m[1]) continue
    const names: string[] = []
    for (const group of [m[2], m[4]]) {
      for (const raw of (group ?? "").split(",")) {
        const part = raw.trim()
        if (!part || /^type\s+/u.test(part)) continue
        const name = part.split(/\s+as\s+/u)[0]!.trim()
        if (name) names.push(name)
      }
    }
    if (m[3]) names.push(m[3])
    const line = text.slice(0, m.index).split("\n").length
    for (const name of names) {
      if (exposed.values.has(name) || exposed.types.has(name)) continue
      missing.push(`line ${line}: ${name}`)
    }
  }
  return missing
}

// react-reconciler 0.34 peers on ^19.3.0: a range admitting 18.x breaks the install instead of refusing it.
function admitsReactBefore19_3(range: string): boolean {
  return range.split("||").some((branch) => {
    const m = branch.trim().match(/^(?:\^|~|>=|>|=)?\s*v?(\d+)(?:\.(\d+))?/)
    // Fail closed: a range we cannot read as a floor ("*", "latest", a tag) must not pass as if it excluded 18.x.
    if (!m) return true
    const major = Number(m[1])
    const minor = m[2] === undefined ? 0 : Number(m[2])
    return major < 19 || (major === 19 && minor < 3)
  })
}

describe("contract: the package's public claims match its code", () => {
  test.each(["package.json", "packages/ag-react/package.json"])(
    "%s peers on a React the renderer runs",
    (path) => {
      const pkg = JSON.parse(read(path)) as {
        peerDependencies?: { react?: string }
      }
      const range = pkg.peerDependencies?.react ?? ""
      expect(range, `${path} must declare a react peer`).toBeTruthy()
      expect(
        admitsReactBefore19_3(range),
        `${path} react peer "${range}" admits a React older than 19.3`,
      ).toBe(false)
    },
  )

  // The rule above must be able to fail: the range that was actually published has to be caught.
  test("the peer-range rule catches the range this bead fixed", () => {
    expect(admitsReactBefore19_3("^18.0.0 || ^19.0.0")).toBe(true)
    expect(admitsReactBefore19_3("^18.2.0")).toBe(true)
    expect(admitsReactBefore19_3(">=19.0.0 <20")).toBe(true)
    expect(admitsReactBefore19_3("^19.3.0")).toBe(false)
    expect(admitsReactBefore19_3(">=19.3.0")).toBe(false)
  })

  test("src/index.ts publishes no stale VERSION constant", () => {
    expect(read("src/index.ts")).not.toMatch(/export\s+const\s+VERSION\b/)
  })

  test("no doc advertises an npm tag the published package does not have", () => {
    const docs = ["README.md", ...markdownFiles("docs")]
    const offenders = docs.filter((path) => read(path).includes("@silvery/examples"))
    expect(offenders).toEqual([])
  })

  // The peer range is only half the claim: prose that still offers React 18 contradicts the install that refuses it.
  test("no doc offers a React the peer range refuses", () => {
    const docs = ["README.md", ...markdownFiles("docs")]
    const offenders = docs.filter((path) => {
      const text = read(path)
      return (
        text.includes("React 18 + 19") ||
        text.includes("supports both React 18") ||
        /"react":\s*"\^?18/.test(text)
      )
    })
    expect(offenders).toEqual([])
  })

  // "zero native dependencies" is true of Flexily, the pure-TypeScript engine, and of nothing else we ship.
  test("no doc claims zero native dependencies for anything but Flexily", () => {
    const docs = ["README.md", ...markdownFiles("docs")]
    const offenders: string[] = []
    for (const path of docs) {
      for (const line of read(path).split("\n")) {
        if (/(?:zero|no) native (?:dep|dependencies)/.test(line) && !line.includes("Flexily")) {
          offenders.push(`${path}: ${line}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  test("no doc promises a VERSION export the entry point does not have", () => {
    const docs = ["README.md", ...markdownFiles("docs")]
    const offenders = docs.filter((path) => read(path).includes("`VERSION` constant"))
    expect(offenders).toEqual([])
  })

  // A page that imports a name the entry point does not carry teaches code that throws on load.
  test("every name a doc imports from silvery is one the entry point carries", async () => {
    const mod = (await import(join(root, "src/index.ts"))) as Record<string, unknown>
    const values = new Set(Object.keys(mod))
    const types = new Set<string>()
    for (const path of sourceFiles("src")) {
      for (const m of read(path).matchAll(
        /export\s+(?:declare\s+)?(?:type|interface)\s+([A-Za-z_$][\w$]*)/gu,
      )) {
        types.add(m[1]!)
      }
      for (const m of read(path).matchAll(/export\s+type\s*\{([^}]*)\}/gu)) {
        for (const raw of (m[1] ?? "").split(",")) {
          const name = raw
            .trim()
            .split(/\s+as\s+/u)
            .pop()
            ?.replace(/^type\s+/u, "")
            .trim()
          if (name) types.add(name)
        }
      }
    }
    // Packages re-export into the entry point; their types are its types.
    for (const path of sourceFiles("packages/ag-react/src")) {
      for (const m of read(path).matchAll(/export\s+type\s*\{([^}]*)\}/gu)) {
        for (const raw of (m[1] ?? "").split(",")) {
          const name = raw
            .trim()
            .split(/\s+as\s+/u)
            .pop()
            ?.replace(/^type\s+/u, "")
            .trim()
          if (name) types.add(name)
        }
      }
    }
    const offenders: string[] = []
    for (const path of ["README.md", ...markdownFiles("docs")]) {
      for (const miss of missingEntryPointImports(read(path), { values, types })) {
        offenders.push(`${path} ${miss}`)
      }
    }
    expect(offenders).toEqual([])
  })

  // The rule above has to be able to fail, on the shape that shipped: a one-line import and a wrapped one.
  test("the import rule catches both shapes this bead fixed", () => {
    const exposed = { values: new Set(["ListView"]), types: new Set(["ListItemMeta"]) }
    expect(missingEntryPointImports('import { ListView } from "silvery"', exposed)).toEqual([])
    expect(missingEntryPointImports('import { ListItemMeta } from "silvery"', exposed)).toEqual([])
    expect(missingEntryPointImports('import type { Gone } from "silvery"', exposed)).toEqual([])
    expect(missingEntryPointImports('import { VirtualList } from "silvery"', exposed)).toEqual([
      "line 1: VirtualList",
    ])
    // A wrapped import is read whole; the line points at where the statement starts.
    expect(
      missingEntryPointImports(
        'import {\n  ListView,\n  ScrollbackList,\n} from "silvery"',
        exposed,
      ),
    ).toEqual(["line 1: ScrollbackList"])
  })

  test("every example path a page tells you to run exists", () => {
    const docs = ["README.md", ...markdownFiles("docs")]
    const offenders: string[] = []
    for (const path of docs) {
      for (const match of read(path).matchAll(/bun (examples\/\S+)/gu)) {
        const named = (match[1] ?? "").replace(/[`.,)]+$/u, "")
        if (!existsSync(join(root, named))) offenders.push(`${path}: ${named}`)
      }
    }
    expect(offenders).toEqual([])
  })

  test("the examples CLI names the command that runs it here", () => {
    expect(read("examples/bin/cli.ts")).not.toContain("bunx @silvery/examples")
    const binsThatLoadTheNpmExamples = readdirSync(join(root, "bin")).filter((name) =>
      read(`bin/${name}`).includes("@silvery/examples"),
    )
    expect(binsThatLoadTheNpmExamples).toEqual([])
    expect(read("bin/silvery.ts")).toContain("bun examples/bin/cli.ts")
  })
})
