/**
 * Plain-Bun head-to-head — no vitest module runner.
 *
 * Why this file exists: the vitest bench loads Silvery's TypeScript source through
 * vitest's module runner, which proxies every export access (the "accessed module
 * export getters too many times" warning). Ink ships built JavaScript and pays none
 * of it, so that harness slows one side only. Here both frameworks are imported the
 * way a Bun user imports them, with no runner in between.
 *
 * Two flaws in the old cold comparison are also fixed:
 *   - Silvery's renderStringSync defaults to height 24 and CLIPS. Ink's renderToString
 *     has no height at all (only `columns`). The old bench passed rows to Ink, where it
 *     was ignored, and let Silvery clip to 24 rows while Ink rendered every line.
 *     Here Silvery gets a height that cannot clip, and Ink gets columns only.
 *   - The "reused renderer vs one-shot" rows (a warm Silvery against a cold Ink) are
 *     not here at all.
 *
 * Run: NODE_ENV=production bun benchmarks/plain-bun.ts
 */
import React from "react"
import { Writable } from "node:stream"

// SILVERY_DIST=1 loads the built package (`dist/*.mjs`) instead of the TypeScript
// source: that is what npm publishes, and what a Node consumer installs.
const DIST = process.env.SILVERY_DIST === "1"
const silvery = await import(DIST ? "../dist/index.mjs" : "silvery")
const silveryTest = await import(DIST ? "../dist/test.mjs" : "silvery/test")
const ink = await import("ink")
const { Box: SBox, Text: SText, renderStringSync } = silvery as typeof import("silvery")
const { createRenderer } = silveryTest as typeof import("silvery/test")
const { render: inkRender, renderToString: inkRenderToString, Box: IBox, Text: IText } = ink

type Pair = { label: string; s: () => void; i: () => void; cold: boolean }

const flat = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ key: i, text: `Item ${i}`, active: i === 0 }))
const styled = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    key: i,
    text: `Item ${i}: Some content`,
    active: i % 2 === 0,
  }))
const kanban = (cols: number, rows: number) =>
  Array.from({ length: cols * rows }, (_, i) => ({ key: i, text: `Card ${i}`, active: i === 2 }))
const deep = (depth: number) => depth

// Module-level component types: a component defined inside the loop body gets a new
// identity every call, so React remounts the whole subtree and React.memo can never bail
// out. That alone made a "memo" row 20x slower than reality.
const SItem = ({ text, active }: any) => React.createElement(SText, { inverse: active }, text)
const IItem = ({ text, active }: any) => React.createElement(IText, { inverse: active }, text)
const SMemoItem = React.memo(SItem)
const IMemoItem = React.memo(IItem)

function sFlat(items: { key: number; text: string; active?: boolean }[], memo = false) {
  const Item: any = memo ? SMemoItem : SItem
  return React.createElement(
    SBox,
    { flexDirection: "column" },
    ...items.map((it) =>
      React.createElement(
        SBox,
        { key: it.key },
        React.createElement(Item, { text: it.text, active: it.active }),
      ),
    ),
  )
}
function iFlat(items: { key: number; text: string; active?: boolean }[], memo = false) {
  const Item: any = memo ? IMemoItem : IItem
  return React.createElement(
    IBox,
    { flexDirection: "column" },
    ...items.map((it) =>
      React.createElement(
        IBox,
        { key: it.key },
        React.createElement(Item, { text: it.text, active: it.active }),
      ),
    ),
  )
}
const sKanban = (cells: { key: number; text: string; active?: boolean }[]) =>
  React.createElement(
    SBox,
    { flexDirection: "row", flexWrap: "wrap" },
    ...cells.map((c) =>
      React.createElement(
        SBox,
        { key: c.key, width: 18, borderStyle: "round", borderColor: c.active ? "cyan" : "gray" },
        React.createElement(SText, null, c.text),
      ),
    ),
  )
const iKanban = (cells: { key: number; text: string; active?: boolean }[]) =>
  React.createElement(
    IBox,
    { flexDirection: "row", flexWrap: "wrap" },
    ...cells.map((c) =>
      React.createElement(
        IBox,
        { key: c.key, width: 18, borderStyle: "round", borderColor: c.active ? "cyan" : "gray" },
        React.createElement(IText, null, c.text),
      ),
    ),
  )
const sDeep = (d: number): any =>
  d === 0
    ? React.createElement(SText, null, "leaf")
    : React.createElement(SBox, { borderStyle: "round" }, sDeep(d - 1))
const iDeep = (d: number): any =>
  d === 0
    ? React.createElement(IText, null, "leaf")
    : React.createElement(IBox, { borderStyle: "round" }, iDeep(d - 1))
const sIndent = (d: number): any =>
  d === 0
    ? React.createElement(SText, null, "leaf")
    : React.createElement(SBox, { paddingLeft: 1 }, sIndent(d - 1))
const iIndent = (d: number): any =>
  d === 0
    ? React.createElement(IText, null, "leaf")
    : React.createElement(IBox, { paddingLeft: 1 }, iIndent(d - 1))

function mockStdout(cols: number, rows: number) {
  const s: any = new Writable({
    write(_c: any, _e: any, cb: any) {
      cb()
    },
  })
  Object.assign(s, { columns: cols, rows, isTTY: true, getWindowSize: () => [cols, rows] })
  return s
}

/** Time `fn` for a fixed wall budget; returns mean/min/p75 in ms. */
function measure(
  fn: () => void,
  budgetMs = 400,
): { mean: number; min: number; p75: number; n: number } {
  for (let i = 0; i < 20; i++) fn()
  const times: number[] = []
  const t0 = performance.now()
  while (performance.now() - t0 < budgetMs) {
    const a = performance.now()
    fn()
    times.push(performance.now() - a)
  }
  times.sort((x, y) => x - y)
  const sum = times.reduce((x, y) => x + y, 0)
  return {
    mean: sum / times.length,
    min: times[0]!,
    p75: times[Math.floor(times.length * 0.75)]!,
    n: times.length,
  }
}

const pairs: Pair[] = []
function cold(label: string, cols: number, se: any, ie: any, heightGuess: number) {
  pairs.push({
    label: label + " [cold]",
    cold: true,
    s: () => renderStringSync(se, { width: cols, height: heightGuess }),
    i: () => inkRenderToString(ie, { columns: cols }),
  })
}
function mounted(
  label: string,
  cols: number,
  rows: number,
  sel: any,
  iel: any,
  srerender: () => void,
  irerender: () => void,
) {
  pairs.push({ label: label + " [mounted]", cold: false, s: srerender, i: irerender })
}

// ---- cold cases -----------------------------------------------------------------
cold("flat 10, 80 cols", 80, sFlat(flat(10)), iFlat(flat(10)), 40)
cold("flat 100, 80 cols", 80, sFlat(flat(100)), iFlat(flat(100)), 140)
cold("flat 100, 200 cols", 200, sFlat(flat(100)), iFlat(flat(100)), 140)
cold("styled 100, 80 cols", 80, sFlat(styled(100)), iFlat(styled(100)), 140)
cold("kanban 5x10, 80 cols", 80, sKanban(kanban(5, 10)), iKanban(kanban(5, 10)), 140)
cold("kanban 5x20, 200 cols", 200, sKanban(kanban(5, 20)), iKanban(kanban(5, 20)), 140)
cold("deep 20", 80, sDeep(20), iDeep(20), 60)
cold("deep 50", 80, sDeep(50), iDeep(50), 140)
cold("indent 20", 80, sIndent(20), iIndent(20), 24)
cold("indent 50", 80, sIndent(50), iIndent(50), 24)

// ---- mounted cases --------------------------------------------------------------
function mountedCase(
  label: string,
  cols: number,
  rows: number,
  sTree: (a: number) => any,
  iTree: (a: number) => any,
) {
  const sRender = createRenderer({ cols, rows })
  const sApp = sRender(sTree(0))
  const iApp = inkRender(iTree(0), { stdout: mockStdout(cols, rows), debug: true })
  let a = 0
  pairs.push({
    label: label + " [mounted]",
    cold: false,
    s: () => {
      a = (a + 1) % 1000
      sApp.rerender(sTree(a))
    },
    i: () => {
      a = (a + 1) % 1000
      iApp.rerender(iTree(a))
    },
  })
}
const cursorItems = (a: number) => flat(100).map((it) => ({ ...it, active: it.key === a % 100 }))
mountedCase(
  "cursor 100",
  80,
  24,
  (a) => sFlat(cursorItems(a)),
  (a) => iFlat(cursorItems(a)),
)
const cursor20 = (a: number) => flat(20).map((it) => ({ ...it, active: it.key === a % 20 }))
mountedCase(
  "cursor 20 (all visible)",
  80,
  24,
  (a) => sFlat(cursor20(a)),
  (a) => iFlat(cursor20(a)),
)
const memo1000 = (a: number) => flat(1000).map((it) => ({ ...it, active: it.key === a % 1000 }))
mountedCase(
  "memo cursor 1000",
  120,
  40,
  (a) => sFlat(memo1000(a), true),
  (a) => iFlat(memo1000(a), true),
)
const memo100 = (a: number) => flat(100).map((it) => ({ ...it, active: it.key === a % 100 }))
mountedCase(
  "memo cursor 100",
  120,
  40,
  (a) => sFlat(memo100(a), true),
  (a) => iFlat(memo100(a), true),
)
const kb = (a: number) => kanban(5, 20).map((c) => ({ ...c, active: c.key === a % 100 }))
mountedCase(
  "kanban 5x20 marker",
  200,
  60,
  (a) => sKanban(kb(a)),
  (a) => iKanban(kb(a)),
)

for (const p of pairs) {
  const s = measure(p.s)
  const i = measure(p.i)
  const ratio = i.mean / s.mean
  console.log(
    `MEASURED ${p.label.padEnd(34)} silvery ${s.mean.toFixed(3)} ms (min ${s.min.toFixed(3)}, n=${s.n})  ink ${i.mean.toFixed(3)} ms (min ${i.min.toFixed(3)}, n=${i.n})  ink/silvery ${ratio.toFixed(2)}x`,
  )
}
console.log("\nratio > 1 means Silvery is faster; < 1 means Ink is faster")
