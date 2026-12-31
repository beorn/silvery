/**
 * Pictures from an <Island> guest, read back from the terminal's own output.
 *
 * @failure A guest's picture doesn't show, or a packet that is no picture with inline data is projected.
 * @level l2
 * @consumer Hosts of <Island>, and guests that hand over `output.artifacts`.
 * @testonly none
 */
import React from "react"
import { expect, test, vi } from "vitest"
import { createTermless } from "@silvery/test"
import "@termless/test/matchers"
import { Box, Island, Text } from "@silvery/ag-react"
import { run } from "@silvery/ag-term/runtime"
import { createCellBuffer } from "@silvery/ag/viewport-buffer"
import type { IslandGuest, IslandOutputArtifact } from "@silvery/ag/island-types"

const kitty = (...commands: string[]) => commands.map((c) => `\x1b_G${c}\x1b\\`).join("")
const sixel = (body: string) => `\x1bP${body}\x1b\\`

/** A guest that hands over the given packets once it is ready. */
const pictureGuest = (packets: IslandOutputArtifact[]): IslandGuest => ({
  init: async (ctx) => ({
    size: { cols: ctx.cols, rows: ctx.rows, subscribe: () => () => {}, requestResize() {} },
    output: {
      buffer: createCellBuffer(ctx.cols, ctx.rows),
      cursor: null,
      cursorVisible: false,
      subscribe: () => () => {},
      writeCells() {},
      invalidateAll() {},
      artifacts: { subscribe: () => () => {}, drain: () => packets.splice(0) },
    },
    dispose() {},
  }),
})

async function written(protocol: "kitty" | "sixel", sequence: string) {
  using term = createTermless({ cols: 40, rows: 10, caps: { kittyGraphics: true, sixel: true } })
  const refused = vi.spyOn(console, "error").mockImplementation(() => {})
  const last = protocol === "kitty" ? kitty("a=T,i=99;TEFTVA==") : sixel("q~LAST~")
  const packet = (s: string) =>
    ({ kind: "terminal-sequence", protocol, sequence: s, row: 0, col: 0 }) as const
  const handle = await run(
    <Box flexDirection="column">
      <Text>host</Text>
      <Island cols={10} rows={4} guest={pictureGuest([packet(sequence), packet(last)])} />
    </Box>,
    term,
  )
  // The second packet is always a plain picture: once it is out, the first one has had its turn.
  await expect(term.out).toContainOutput(last, { timeout: 2000 })
  const out = term.out.getText()
  handle.unmount()
  const messages = refused.mock.calls
    .map(([message]) => String(message))
    .filter((message) => message.startsWith("[silvery]"))
    .join("\n")
  refused.mockRestore()
  return { shown: out.includes(sequence), messages }
}

test.each([
  ["Kitty, inline data", "kitty", kitty("a=T,f=100,i=7,z=-1;aGVsbG8=")],
  ["Kitty, inline data by name", "kitty", kitty("a=T,t=d,i=7;aGVsbG8=")],
  ["Kitty, in two chunks", "kitty", kitty("a=T,i=7,m=1;aGVs", "m=0;bG8=")],
  ["Kitty, removing a picture", "kitty", kitty("a=d,d=I,i=7")],
  ["Sixel", "sixel", sixel('0;1;0q"1;1;6;6#0;2;0;0;0#0~~~\r\n-')],
] as const)("an island shows a picture: %s", async (_, protocol, sequence) => {
  expect(await written(protocol, sequence)).toEqual({ shown: true, messages: "" })
})

test.each([
  ["Kitty, medium f", "kitty", kitty("a=T,t=f,i=7;aGVsbG8=")],
  ["Kitty, medium t", "kitty", kitty("a=T,i=7,t=t;aGVsbG8=")],
  ["Kitty, medium s", "kitty", kitty("t=s,a=T;aGVsbG8=")],
  ["Kitty, two media", "kitty", kitty("a=T,t=d,t=f;aGVsbG8=")],
  ["Kitty, medium f in the second command", "kitty", kitty("a=T,i=7;aGVsbG8=", "a=T,t=f;aGVsbG8=")],
  ["Kitty with text behind it", "kitty", kitty("a=T,i=7;aGVsbG8=") + "text"],
  ["Kitty with a line feed in the keys", "kitty", kitty("a=T,\ni=7;aGVsbG8=")],
  ["no Kitty command", "kitty", "\x1b[3C"],
  ["Sixel with an escape inside", "sixel", sixel("q~\x1b[3C~")],
  ["no Sixel", "sixel", sixel("$qm")],
] as const)("an island leaves out and reports: %s", async (_, protocol, sequence) => {
  const { shown, messages } = await written(protocol, sequence)
  expect(shown).toBe(false)
  expect(messages).toBe(
    `[silvery] refused island ${protocol} artifact: not a picture with inline data`,
  )
})
