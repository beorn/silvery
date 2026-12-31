import { expect, test } from "vitest"
import React from "react"
import { Writable } from "node:stream"
import { createTerm, render, Text } from "../../src/index.ts"
import { createStdin, emitReadable } from "../compat/ink/helpers/create-stdin"

test.each([
  ["the plain byte", "\x03"],
  ["Kitty's form", "\x1b[99;5u"],
])("Ctrl+C as %s ends render(…).run(), letting go of it doesn't", async (_, bytes) => {
  const stdin = Object.assign(createStdin(), { destroy: () => {} })
  const sink = new Writable({ write: (_chunk, _encoding, done) => done() })
  const stdout = Object.assign(sink, { isTTY: true, columns: 40, rows: 5 }) as never
  let ended = false
  using term = createTerm({ stdin: stdin as never, stdout })
  const run = render(<Text>hi</Text>, term, { stdin: stdin as never, stdout })
    .run()
    .then(() => (ended = true))
  await expect.poll(() => stdin.listenerCount("readable")).toBeGreaterThan(0)
  emitReadable(stdin, "\x1b[99;5:3u")
  await new Promise((done) => setTimeout(done, 100))
  expect(ended).toBe(false)
  emitReadable(stdin, bytes)
  await expect.poll(() => ended, { timeout: 2000 }).toBe(true)
  await run
})
