import { afterEach, expect, test, vi } from "vitest"

const loader = "@silvery/ag-term/strict-terminal-backends"

afterEach(() => {
  vi.doUnmock(loader)
  vi.resetModules()
})

test.each([
  [
    "Node",
    { code: "ERR_MODULE_NOT_FOUND" },
    "Cannot find package '@termless/xtermjs' imported from /app/test.mjs",
  ],
  [
    "Yarn Plug'n'Play",
    { code: "MODULE_NOT_FOUND", pnpCode: "UNDECLARED_DEPENDENCY" },
    "silvery tried to access @termless/xtermjs, but it isn't declared in its dependencies",
  ],
])("createTermless names a package %s can't find, with the command", async (_, codes, words) => {
  vi.resetModules()
  vi.doMock(loader, async () => ({
    ...(await vi.importActual<object>(loader)),
    preloadStrictTerminalBackends: () => Promise.reject(Object.assign(new Error(words), codes)),
  }))
  const { createTermless } = await import("@silvery/test")
  expect(() => createTermless({ cols: 20, rows: 3, backend: "xterm" })).toThrow(
    `@termless/xtermjs isn't installed. Run: npm install -D "@termless/xtermjs@>=0.12.0 <1.0.0"`,
  )
})
