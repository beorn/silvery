/**
 * Text and colors that callers pass in come out as printable text or not at all.
 *
 * @failure A title, color, link parameter, cell or paste comes out with control characters in it, or a usual one changes.
 * @level l1
 * @consumer Callers of the title and color setters, writeTextToBuffer, sanitizeAnsi, textSized and the canvas input.
 * @testonly none
 */
import { describe, expect, test } from "vitest"
import {
  deriveLinkTarget,
  setForegroundColor,
  setBackgroundColor,
  setCursorColor,
  setPaletteColor,
  setTitle,
} from "@silvery/ansi"
import { synthesizeOSCResponse } from "@silvery/ag/island-guests"
import { setWindowAndIconTitle, setWindowTitle } from "@silvery/ag-term"
import { sanitizeAnsi } from "../../packages/ag-term/src/ansi-sanitize"
import { parseBracketedPasteEnvelope } from "../../packages/ag-term/src/bracketed-paste"
import { createBuffer } from "../../packages/ag-term/src/buffer"
import { captureRegion } from "../../packages/ag-term/src/buffer-capture"
import { outputPhase } from "../../packages/ag-term/src/pipeline/output-phase"
import { textSized } from "../../packages/ag-term/src/text-sizing"
import { createMeasurer, wrapText, writeTextToBuffer } from "../../packages/ag-term/src/unicode"
import { createCanvasInput } from "../../packages/ag-react/src/ui/canvas/input"

/** One of each kind: C0 with ESC, BEL, a line break, DEL, C1. */
const MIXED = "a\x1b[3Cb\x07c\r\nd\x7fe\x9b3Cf"
const PRINTABLE = "a[3Cbcde3Cf"

const written = (write: (stdout: NodeJS.WriteStream) => void) => {
  let out = ""
  write({ write: (s: string) => ((out += s), true) } as unknown as NodeJS.WriteStream)
  return out
}

describe("titles", () => {
  test.each([
    ["setTitle", (t: string) => setTitle(t), "\x1b]2;", "\x07"],
    ["setWindowTitle", (t: string) => written((o) => setWindowTitle(o, t)), "\x1b]2;", "\x07"],
    [
      "setWindowAndIconTitle",
      (t: string) => written((o) => setWindowAndIconTitle(o, t)),
      "\x1b]0;",
      "\x07",
    ],
    [
      "an island's answer",
      (t: string) => synthesizeOSCResponse("\x1b[21t", { windowTitle: t }),
      "\x1b]l",
      "\x1b\\",
    ],
    ["textSized", (t: string) => textSized(t, 2), "\x1b]66;w=2;", "\x07"],
  ])("%s keeps the printable part", (_, build, start, end) => {
    expect(build(MIXED)).toBe(start + PRINTABLE + end)
    expect(build("café; 日本 👩‍💻")).toBe(`${start}café; 日本 👩‍💻${end}`)
  })
})

describe("colors", () => {
  const setters: [string, (color: string, write: (s: string) => void) => void, string][] = [
    ["setForegroundColor", (c, w) => setForegroundColor(w, c), "10"],
    ["setBackgroundColor", (c, w) => setBackgroundColor(w, c), "11"],
    ["setCursorColor", (c, w) => setCursorColor(w, c), "12"],
    ["setPaletteColor", (c, w) => setPaletteColor(5, c, w), "4;5"],
  ]
  test.each(setters)("%s takes every usual form and nothing else", (_, set, code) => {
    for (const color of [
      "#fff",
      "#11aaFF",
      "red",
      "light blue",
      "rgb:ff/00/7f",
      "rgbi:0.5/1/0",
      "rgb(1, 2, 3)",
      "hsl(10 20% 30%)",
    ]) {
      let out = ""
      set(color, (s) => (out += s))
      expect(out).toBe(`\x1b]${code};${color}\x07`)
    }
    for (const color of ["", "?", "red;blue", "red\x07", "red\n", "\x1b[3C", "red\x9c"]) {
      const out: string[] = []
      expect(() => set(color, (s) => out.push(s)), JSON.stringify(color)).toThrow(TypeError)
      expect(out).toEqual([])
    }
  })
})

test("cells hold the printable part of a text", () => {
  const buffer = createBuffer(16, 1)
  expect(writeTextToBuffer(buffer, 0, 0, MIXED)).toBe(PRINTABLE.length)
  const cells = Array.from({ length: PRINTABLE.length }, (_, x) => buffer.getCell(x, 0).char)
  expect(cells.join("")).toBe(PRINTABLE)
  expect(outputPhase(null, buffer)).toContain(PRINTABLE)
  // A combining mark still joins the cell before it.
  writeTextToBuffer(buffer, 0, 0, "e\u0301x")
  expect([buffer.getCell(0, 0).char, buffer.getCell(1, 0).char]).toEqual(["e\u0301", "x"])
})

describe("links", () => {
  const link = (params: string, end = "\x07") =>
    `\x1b]8;${params};https://example.com/${end}text\x1b]8;;${end}`
  test("keep their parameters", () => {
    for (const end of ["\x07", "\x1b\\"]) {
      for (const params of ["", "id=1", "id=a b:key=é"])
        expect(sanitizeAnsi(link(params, end))).toBe(link(params, end))
    }
  })
  test.each(["id=\x1b[3C", "id=\n", "id=\x7f", "id=\x85"])(
    "with %j as parameters leave their text",
    (params) => {
      expect(sanitizeAnsi(link(params))).toBe("text\x1b]8;;\x07")
    },
  )
  test("open again on the next line with a printable target", () => {
    const text = "\x1b]8;;https://example.com/a\x9c\x85b\x07one two\x1b]8;;\x07"
    expect(wrapText(text, 4)[1]).toBe("\x1b]8;;https://example.com/ab\x1b\\two\x1b]8;;\x07")
    expect(createMeasurer().sliceByWidth(text, 3)).toBe(
      "\x1b]8;;https://example.com/ab\x1b\\one\x1b]8;;\x1b\\",
    )
  })
  test("are captured with a target the terminal output would have, and close only when open", () => {
    const buffer = createBuffer(4, 1)
    const targets = [
      "https://example.com/a\x1b[3Cb",
      "javascript:x",
      undefined,
      deriveLinkTarget("file:///tmp/a"),
    ]
    targets.forEach((hyperlink, x) => buffer.setCell(x, 0, { char: "wxyz"[x]!, hyperlink }))
    const close = "\x1b]8;;\x1b\\"
    expect(captureRegion(buffer, 0, 0, 4, 1)).toEqual({
      rows: [
        `\x1b]8;;https://example.com/a[3Cb\x1b\\w${close}xy\x1b]8;;file:///tmp/a\x1b\\z${close}`,
      ],
      plainTextRows: ["wxyz"],
    })
  })
  test("always close", () => {
    expect(sanitizeAnsi("\x1b]8;id=\x1b[3C;\x07")).toBe("\x1b]8;;\x07")
  })
})

test("a canvas hands over a paste as one piece", () => {
  const listeners = new Map<string, (event: unknown) => void>()
  const element = () => ({
    style: {},
    setAttribute() {},
    appendChild() {},
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, listener)
    },
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  })
  const before = globalThis.document
  Object.assign(globalThis, { document: { createElement: element, addEventListener() {} } })
  try {
    let sent = ""
    createCanvasInput({ container: element() as never, onData: (data) => (sent += data) })
    const paste = (text: string) => {
      sent = ""
      listeners.get("paste")!({ clipboardData: { getData: () => text }, preventDefault() {} })
      const envelope = parseBracketedPasteEnvelope(sent)!
      return [envelope.result.content, sent.slice(envelope.end)]
    }
    expect(paste("one\ntwo")).toEqual(["one\ntwo", ""])
    expect(paste("one\x1b[201~two")).toEqual(["onetwo", ""])
    expect(paste("one\x1b[20\x1b[201~1~two\x1b[200~")).toEqual(["onetwo", ""])
  } finally {
    Object.assign(globalThis, { document: before })
  }
})
