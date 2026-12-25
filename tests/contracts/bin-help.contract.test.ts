/**
 * @failure The published silvery bin answers --help and -h with "the examples ship with the repository" and exit 1, so an
 * npm consumer cannot read the usage of the CLI it just installed. The Node row of the same check is verify-publishable's
 * bin-help phase, which the release runs; this case pins the runtime-independent error path.
 * @level l1
 * @consumer Everyone who installs silvery from npm and types `silvery --help`
 * @testonly none
 * @reach fs-read bin/silvery.ts package.json
 */
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const silveryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const source = JSON.parse(readFileSync(join(silveryRoot, "package.json"), "utf8")) as {
  name: string
  version: string
  type: string
  bin: Record<string, string>
  engines: Record<string, string>
  publishConfig: { bin: Record<string, string> }
}

// A consumer shaped like npm's install of the packed tarball: the manifest's published bin path, nothing beside it.
function installedConsumer(): { root: string; binPath: string; link: string } {
  const consumer = mkdtempSync(join(tmpdir(), "silvery-bin-help-"))
  const packageRoot = join(consumer, "node_modules", source.name)
  const binPath = join(packageRoot, source.publishConfig.bin.silvery!)
  mkdirSync(dirname(binPath), { recursive: true })
  writeFileSync(
    join(packageRoot, "package.json"),
    `${JSON.stringify(
      {
        name: source.name,
        version: source.version,
        type: source.type,
        bin: source.publishConfig.bin,
        engines: source.engines,
      },
      null,
      2,
    )}\n`,
  )
  // The prepack bin step (`bun build ./bin/silvery.ts --target=node`), producing the file npm installs.
  const built = spawnSync(
    process.execPath,
    ["build", join(silveryRoot, "bin/silvery.ts"), "--target=node", "--outfile", binPath],
    { encoding: "utf8" },
  )
  expect(built.status, built.stderr).toBe(0)
  chmodSync(binPath, 0o755)
  const link = join(consumer, "node_modules", ".bin", "silvery")
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(binPath, link)
  return { root: consumer, binPath, link }
}

function run(
  args: string[],
  cwd: string,
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8" })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

describe("contract: the published bin answers --help without the examples", () => {
  const { root, binPath, link } = installedConsumer()

  test("--help and -h answer on stdout with the version and where the examples are", () => {
    for (const arg of ["--help", "-h"]) {
      const result = run([binPath, arg], root)
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain(`silvery ${source.version}`)
      expect(result.stdout).toContain("bun examples/bin/cli.ts")
      expect(result.stdout).toContain("https://silvery.dev")
      expect(result.stderr).toBe("")
    }
  })

  test("the installed link runs the same help the direct path does", () => {
    const result = run([link, "--help"], root)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain(`silvery ${source.version}`)
  })

  test("--version still names the version alone", () => {
    const result = run([binPath, "--version"], root)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe(`silvery ${source.version}`)
    expect(result.stderr).toBe("")
  })

  test("an example's name keeps the sentence that says where the examples are, and exit 1", () => {
    const result = run([binPath, "counter"], root)
    expect(result.status).toBe(1)
    expect(result.stdout).toBe("")
    expect(result.stderr).toContain("the examples ship with the repository, not with this package")
    expect(result.stderr).toContain("bun examples/bin/cli.ts counter")
  })
})
