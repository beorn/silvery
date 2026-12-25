/**
 * Output Bytes Measurement — Silvery vs Ink 7.1.1
 *
 * Measures bytes emitted for ONE incremental update (moving a row highlight),
 * counted on a mock stdout. Not a throughput benchmark — this is output size,
 * which matters for SSH, tmux, mosh, screen recorders and tiling WMs.
 *
 * Three things this harness got wrong before, all fixed here:
 *   - Ink was rendered with `debug: true`, which makes Ink write the full frame
 *     and skip its own diff (ink/build/ink.js). The Ink column was a full frame,
 *     not an update. This runs Ink with `debug: false` and waits for the frame.
 *   - With `debug: false` Ink defers the frame, so a synchronous read sees 0
 *     bytes. Every Ink measurement here waits for the throttled write.
 *   - Only documents TALLER than the terminal were measured, which is where
 *     Silvery cuts rows Ink prints. The fits-in-viewport rows are here too, with
 *     both Ink settings (incrementalRendering is off by default).
 *
 * Byte counts are deterministic: each scenario runs three times and the script
 * exits non-zero if any repeat disagrees.
 *
 * Run: NODE_ENV=production bun benchmarks/output-bytes.ts
 */
import React from "react"
import { Writable } from "node:stream"
import { createRenderer } from "silvery/test"
import { Box as SBox, Text as SText } from "silvery"
import { render as inkRender, Box as IBox, Text as IText } from "ink"

const REPEATS = 3
const LINE = "Item"

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function countingStdout(cols: number, rows: number) {
  let total = 0
  const stream = new Writable({
    write(chunk, _encoding, cb) {
      total += typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length
      cb()
    },
  })
  Object.assign(stream, {
    columns: cols,
    rows,
    isTTY: true,
    getWindowSize: () => [cols, rows],
  })
  return {
    stream: stream as unknown as NodeJS.WriteStream,
    get bytes() {
      return total
    },
    reset() {
      total = 0
    },
  }
}

const sTree = (items: number, hot: number) =>
  React.createElement(
    SBox,
    { flexDirection: "column" },
    ...Array.from({ length: items }, (_, i) =>
      React.createElement(
        SBox,
        { key: i, backgroundColor: i === hot ? "#334155" : undefined },
        React.createElement(SText, null, `${LINE} ${i}: Some content here for a realistic line`),
      ),
    ),
  )

const iTree = (items: number, hot: number) =>
  React.createElement(
    IBox,
    { flexDirection: "column" },
    ...Array.from({ length: items }, (_, i) =>
      React.createElement(
        IBox,
        { key: i },
        React.createElement(
          IText,
          { inverse: i === hot },
          `${LINE} ${i}: Some content here for a realistic line`,
        ),
      ),
    ),
  )

/** Bytes Silvery actually emits for the update: the last paint frame, not the full buffer. */
function measureSilvery(cols: number, rows: number, items: number) {
  const render = createRenderer({ cols, rows })
  const app = render(sTree(items, 0))
  app.rerender(sTree(items, 1))
  const frames = (app as any).frames as string[]
  const update = frames[frames.length - 1] ?? ""
  app.unmount()
  return Buffer.byteLength(update)
}

/** Bytes Ink actually emits for the update, with its default throttle (debug: false). */
async function measureInk(
  cols: number,
  rows: number,
  items: number,
  incrementalRendering: boolean,
) {
  const stdout = countingStdout(cols, rows)
  const instance = inkRender(iTree(items, 0), {
    stdout: stdout.stream,
    debug: false,
    interactive: true,
    incrementalRendering,
  })
  await sleep(150)
  stdout.reset()
  instance.rerender(iTree(items, 1))
  await sleep(150)
  const update = stdout.bytes
  instance.unmount()
  return update
}

type Row = {
  label: string
  fits: boolean
  cols: number
  rows: number
  items: number
  silvery: number
  inkDefault: number
  inkIncremental: number
}

const scenarios: Array<[string, boolean, number, number, number]> = [
  ["10 items, 80×24", true, 80, 24, 10],
  ["20 items, 80×24", true, 80, 24, 20],
  ["50 items, 200×60", true, 200, 60, 50],
  ["100 items, 80×24", false, 80, 24, 100],
  ["100 items, 200×60", false, 200, 60, 100],
  ["1000 items, 80×24", false, 80, 24, 1000],
  ["1000 items, 200×60", false, 200, 60, 1000],
  ["1000 items, 80×1000 (nothing clipped)", false, 80, 1000, 1000],
]

const rows: Row[] = []
for (const [label, fits, cols, rowsN, items] of scenarios) {
  rows.push({ label, fits, cols, rows: rowsN, items, silvery: 0, inkDefault: 0, inkIncremental: 0 })
}

for (let run = 1; run <= REPEATS; run++) {
  for (const row of rows) {
    const s = measureSilvery(row.cols, row.rows, row.items)
    const d = await measureInk(row.cols, row.rows, row.items, false)
    const i = await measureInk(row.cols, row.rows, row.items, true)
    if (run === 1) {
      row.silvery = s
      row.inkDefault = d
      row.inkIncremental = i
    } else if (s !== row.silvery || d !== row.inkDefault || i !== row.inkIncremental) {
      console.error(
        `NOT DETERMINISTIC: ${row.label} run ${run}: ${s}/${d}/${i} vs ${row.silvery}/${row.inkDefault}/${row.inkIncremental}`,
      )
      process.exit(1)
    }
  }
  console.error(`run ${run}/${REPEATS} done`)
}

const fmt = (n: number) => n.toLocaleString("en-US")
const ratio = (ink: number, s: number) => (s === 0 ? "n/a" : `${(ink / s).toFixed(1)}×`)

console.log(
  `\nOutput bytes for one incremental update (row highlight moves), ${REPEATS} runs, identical\n`,
)
console.log("| Scenario | Silvery | Ink 7.1 default | Ink 7.1 incrementalRendering |")
console.log("| --- | --- | --- | --- |")
for (const row of rows) {
  console.log(
    `| ${row.label} | ${fmt(row.silvery)} B | ${fmt(row.inkDefault)} B | ${fmt(row.inkIncremental)} B |`,
  )
}
console.log("\nSilvery vs Ink, same rows:\n")
console.log("| Scenario | vs Ink default | vs Ink incrementalRendering |")
console.log("| --- | --- | --- |")
for (const row of rows) {
  console.log(
    `| ${row.label} | ${ratio(row.inkDefault, row.silvery)} | ${ratio(row.inkIncremental, row.silvery)} |`,
  )
}
console.log("")
