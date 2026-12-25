/**
 * Silvery vs Ink — Head-to-Head Render Benchmark
 *
 * Same React tree structures rendered by both frameworks.
 *
 * Categories:
 * 1. Cold render: Silvery renderString (one-shot) vs Ink renderToString (one-shot)
 * 2. Mounted synchronous rerender: Both frameworks mounted with rerender()
 * 3. Memo'd selective update: React.memo skips unchanged children, tests pipeline efficiency
 *
 * Methodology:
 * - Both use their native Box/Text components (no compat layer)
 * - Mounted tests use the same prop changes on both sides
 * - Ink uses debug: true (synchronous — every rerender() does full work, no throttle)
 * - Cold cases: Silvery uses renderString, which builds and releases a container per call; mounted cases use
 *   silvery/test createRenderer (same production render core, headless), which is what a mounted rerender needs
 * - Both use mocked stdout — no real terminal I/O
 * - Same terminal dimensions
 * - Ink's Yoga WASM init happens once at import (not measured per-render)
 *
 * Run: SILVERY_STRICT=0 bun vitest bench benchmarks/silvery-vs-ink.bench.ts
 */

import React from "react"
import { test, describe } from "vitest"
import { Writable } from "node:stream"
import { createRenderer } from "silvery/test"
import { Box as SBox, Text as SText, renderStringSync } from "silvery"
import {
  render as inkRender,
  renderToString as inkRenderToString,
  Box as IBox,
  Text as IText,
} from "ink"

// Tinybench 2's defaults (what vitest 4 ran): time 500ms, iterations 10, warmupTime 100ms,
// warmupIterations 5. vitest 5 ships tinybench 6 (1000/64/250/64) — pin the v4 values (29257).
const BENCH_V4 = { time: 500, iterations: 10, warmupTime: 100, warmupIterations: 5 }

// ============================================================================
// Mock stdout for Ink mounted-app benchmarks (synchronous rerender path)
// ============================================================================

function createMockStdout(
  cols: number,
  rows: number,
): NodeJS.WriteStream & { bytesWritten: number; resetBytes(): void } {
  const stream = new Writable({
    write(chunk, _encoding, cb) {
      ;(stream as any).bytesWritten +=
        typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length
      cb()
    },
  })
  Object.assign(stream, {
    columns: cols,
    rows,
    isTTY: true,
    bytesWritten: 0,
    resetBytes() {
      ;(stream as any).bytesWritten = 0
    },
    getWindowSize: () => [cols, rows],
  })
  return stream as unknown as NodeJS.WriteStream & { bytesWritten: number; resetBytes(): void }
}

// ============================================================================
// Shared fixture generators — identical structure, different component imports
// ============================================================================

function silveryFlatList(count: number) {
  return React.createElement(
    SBox,
    { flexDirection: "column" },
    ...Array.from({ length: count }, (_, i) =>
      React.createElement(SBox, { key: i }, React.createElement(SText, null, `Item ${i}`)),
    ),
  )
}

function inkFlatList(count: number) {
  return React.createElement(
    IBox,
    { flexDirection: "column" },
    ...Array.from({ length: count }, (_, i) =>
      React.createElement(IBox, { key: i }, React.createElement(IText, null, `Item ${i}`)),
    ),
  )
}

function silveryStyledList(count: number) {
  return React.createElement(
    SBox,
    { flexDirection: "column" },
    ...Array.from({ length: count }, (_, i) =>
      React.createElement(
        SBox,
        { key: i, paddingLeft: 1, borderStyle: i % 3 === 0 ? "single" : undefined },
        React.createElement(
          SText,
          { bold: i % 2 === 0, color: i % 4 === 0 ? "green" : undefined },
          `Item ${i}`,
        ),
      ),
    ),
  )
}

function inkStyledList(count: number) {
  return React.createElement(
    IBox,
    { flexDirection: "column" },
    ...Array.from({ length: count }, (_, i) =>
      React.createElement(
        IBox,
        { key: i, paddingLeft: 1, borderStyle: i % 3 === 0 ? "single" : undefined },
        React.createElement(
          IText,
          { bold: i % 2 === 0, color: i % 4 === 0 ? "green" : undefined },
          `Item ${i}`,
        ),
      ),
    ),
  )
}

function silveryKanban(cols: number, cards: number) {
  return React.createElement(
    SBox,
    { flexDirection: "row", gap: 1 },
    ...Array.from({ length: cols }, (_, col) =>
      React.createElement(
        SBox,
        { key: col, flexDirection: "column", flexGrow: 1 },
        React.createElement(
          SBox,
          { borderStyle: "single" },
          React.createElement(SText, { bold: true }, `Col ${col}`),
        ),
        ...Array.from({ length: cards }, (_, card) =>
          React.createElement(
            SBox,
            { key: card, paddingLeft: 1, borderStyle: "round" },
            React.createElement(SText, null, `Card ${col}-${card}`),
          ),
        ),
      ),
    ),
  )
}

function inkKanban(cols: number, cards: number) {
  return React.createElement(
    IBox,
    { flexDirection: "row", gap: 1 },
    ...Array.from({ length: cols }, (_, col) =>
      React.createElement(
        IBox,
        { key: col, flexDirection: "column", flexGrow: 1 },
        React.createElement(
          IBox,
          { borderStyle: "single" },
          React.createElement(IText, { bold: true }, `Col ${col}`),
        ),
        ...Array.from({ length: cards }, (_, card) =>
          React.createElement(
            IBox,
            { key: card, paddingLeft: 1, borderStyle: "round" },
            React.createElement(IText, null, `Card ${col}-${card}`),
          ),
        ),
      ),
    ),
  )
}

function silveryKanbanEdit(cols: number, cards: number, editCol: number, editCard: number) {
  return React.createElement(
    SBox,
    { flexDirection: "row", gap: 1 },
    ...Array.from({ length: cols }, (_, col) =>
      React.createElement(
        SBox,
        { key: col, flexDirection: "column", flexGrow: 1 },
        React.createElement(
          SBox,
          { borderStyle: "single" },
          React.createElement(SText, { bold: true }, `Col ${col}`),
        ),
        ...Array.from({ length: cards }, (_, card) => {
          const text =
            col === editCol && card === editCard
              ? `Card ${col}-${card} [EDITING]`
              : `Card ${col}-${card}`
          return React.createElement(
            SBox,
            { key: card, paddingLeft: 1, borderStyle: "round" },
            React.createElement(SText, null, text),
          )
        }),
      ),
    ),
  )
}

function inkKanbanEdit(cols: number, cards: number, editCol: number, editCard: number) {
  return React.createElement(
    IBox,
    { flexDirection: "row", gap: 1 },
    ...Array.from({ length: cols }, (_, col) =>
      React.createElement(
        IBox,
        { key: col, flexDirection: "column", flexGrow: 1 },
        React.createElement(
          IBox,
          { borderStyle: "single" },
          React.createElement(IText, { bold: true }, `Col ${col}`),
        ),
        ...Array.from({ length: cards }, (_, card) => {
          const text =
            col === editCol && card === editCard
              ? `Card ${col}-${card} [EDITING]`
              : `Card ${col}-${card}`
          return React.createElement(
            IBox,
            { key: card, paddingLeft: 1, borderStyle: "round" },
            React.createElement(IText, null, text),
          )
        }),
      ),
    ),
  )
}

function silveryDeepTree(depth: number): React.ReactElement {
  if (depth === 0) return React.createElement(SText, null, "Leaf")
  return React.createElement(SBox, { paddingLeft: 1 }, silveryDeepTree(depth - 1))
}

function inkDeepTree(depth: number): React.ReactElement {
  if (depth === 0) return React.createElement(IText, null, "Leaf")
  return React.createElement(IBox, { paddingLeft: 1 }, inkDeepTree(depth - 1))
}

// ============================================================================
// Benchmarks
// ============================================================================

// Cold means one-shot on BOTH sides: renderStringSync builds and releases a container per call, the counterpart of
// Ink's renderToString. A shared createRenderer is not cold — its fast path reuses the live instance through
// rerender() (packages/ag-term/src/renderer.ts, a9e10f2b5) — and until 2026-12-25 these eight cases used one.
const cold80 = (el: React.ReactElement) => renderStringSync(el, { width: 80, height: 24 })
const cold200 = (el: React.ReactElement) => renderStringSync(el, { width: 200, height: 60 })
// renderStringSync needs an initialised layout engine; this renderer is never timed.
const engineInit = createRenderer({ cols: 80, rows: 24 })
void engineInit

describe("Flat list — 10 items (80x24)", () => {
  test("Silvery", async ({ bench }) => {
    await bench("Silvery", () => {
      cold80(silveryFlatList(10))
    }).run(BENCH_V4)
  })
  test("Ink", async ({ bench }) => {
    await bench("Ink", () => {
      inkRenderToString(inkFlatList(10))
    }).run(BENCH_V4)
  })
})

describe("Flat list — 100 items (80x24)", () => {
  test("Silvery", async ({ bench }) => {
    await bench("Silvery", () => {
      cold80(silveryFlatList(100))
    }).run(BENCH_V4)
  })
  test("Ink", async ({ bench }) => {
    await bench("Ink", () => {
      inkRenderToString(inkFlatList(100))
    }).run(BENCH_V4)
  })
})

describe("Flat list — 100 items (200x60)", () => {
  test("Silvery", async ({ bench }) => {
    await bench("Silvery", () => {
      cold200(silveryFlatList(100))
    }).run(BENCH_V4)
  })
  test("Ink", async ({ bench }) => {
    await bench("Ink", () => {
      inkRenderToString(inkFlatList(100), { columns: 200, rows: 60 })
    }).run(BENCH_V4)
  })
})

describe("Styled list — 100 items (80x24)", () => {
  test("Silvery", async ({ bench }) => {
    await bench("Silvery", () => {
      cold80(silveryStyledList(100))
    }).run(BENCH_V4)
  })
  test("Ink", async ({ bench }) => {
    await bench("Ink", () => {
      inkRenderToString(inkStyledList(100))
    }).run(BENCH_V4)
  })
})

describe("Kanban board — 5×10 (80x24)", () => {
  test("Silvery", async ({ bench }) => {
    await bench("Silvery", () => {
      cold80(silveryKanban(5, 10))
    }).run(BENCH_V4)
  })
  test("Ink", async ({ bench }) => {
    await bench("Ink", () => {
      inkRenderToString(inkKanban(5, 10))
    }).run(BENCH_V4)
  })
})

describe("Kanban board — 5×20 (200x60)", () => {
  test("Silvery", async ({ bench }) => {
    await bench("Silvery", () => {
      cold200(silveryKanban(5, 20))
    }).run(BENCH_V4)
  })
  test("Ink", async ({ bench }) => {
    await bench("Ink", () => {
      inkRenderToString(inkKanban(5, 20), { columns: 200, rows: 60 })
    }).run(BENCH_V4)
  })
})

describe("Deep tree — 20 levels", () => {
  test("Silvery", async ({ bench }) => {
    await bench("Silvery", () => {
      cold80(silveryDeepTree(20))
    }).run(BENCH_V4)
  })
  test("Ink", async ({ bench }) => {
    await bench("Ink", () => {
      inkRenderToString(inkDeepTree(20))
    }).run(BENCH_V4)
  })
})

describe("Deep tree — 50 levels", () => {
  test("Silvery", async ({ bench }) => {
    await bench("Silvery", () => {
      cold80(silveryDeepTree(50))
    }).run(BENCH_V4)
  })
  test("Ink", async ({ bench }) => {
    await bench("Ink", () => {
      inkRenderToString(inkDeepTree(50))
    }).run(BENCH_V4)
  })
})

// ============================================================================
// Render-to-string (reused renderer vs one-shot)
// Silvery reuses createRenderer (amortizes buffer allocation), Ink uses
// one-shot renderToString. This measures render throughput, not cold-start cost.
// ============================================================================

// Silvery: warm app with rerender() — dirty tracking kicks in
const warmRender100 = createRenderer({ cols: 80, rows: 24 })
const warmApp100 = warmRender100(
  React.createElement(
    SBox,
    { flexDirection: "column" },
    ...Array.from({ length: 100 }, (_, i) =>
      React.createElement(SBox, { key: i }, React.createElement(SText, null, `Item ${i}`)),
    ),
  ),
)

const warmRender1000 = createRenderer({ cols: 120, rows: 40 })
const warmApp1000 = warmRender1000(
  React.createElement(
    SBox,
    { flexDirection: "column" },
    ...Array.from({ length: 1000 }, (_, i) =>
      React.createElement(SBox, { key: i }, React.createElement(SText, null, `Item ${i}`)),
    ),
  ),
)

describe("Reused renderer rerender vs one-shot — cursor move in 100-item list", () => {
  let sCursor = 0
  test("Silvery (dirty tracking)", async ({ bench }) => {
    await bench("Silvery (dirty tracking)", () => {
      sCursor = (sCursor + 1) % 100
      warmApp100.rerender(
        React.createElement(
          SBox,
          { flexDirection: "column" },
          ...Array.from({ length: 100 }, (_, i) =>
            React.createElement(
              SBox,
              { key: i },
              React.createElement(
                SText,
                { inverse: i === sCursor, bold: i === sCursor },
                `Item ${i}`,
              ),
            ),
          ),
        ),
      )
    }).run(BENCH_V4)
  })

  let iCursor = 0
  test("Ink (one-shot renderToString)", async ({ bench }) => {
    await bench("Ink (one-shot renderToString)", () => {
      iCursor = (iCursor + 1) % 100
      inkRenderToString(
        React.createElement(
          IBox,
          { flexDirection: "column" },
          ...Array.from({ length: 100 }, (_, i) =>
            React.createElement(
              IBox,
              { key: i },
              React.createElement(
                IText,
                { inverse: i === iCursor, bold: i === iCursor },
                `Item ${i}`,
              ),
            ),
          ),
        ),
      )
    }).run(BENCH_V4)
  })
})

describe("Reused renderer rerender vs one-shot — cursor move in 1000-item list", () => {
  let sCursor = 0
  test("Silvery (dirty tracking)", async ({ bench }) => {
    await bench("Silvery (dirty tracking)", () => {
      sCursor = (sCursor + 1) % 1000
      warmApp1000.rerender(
        React.createElement(
          SBox,
          { flexDirection: "column" },
          ...Array.from({ length: 1000 }, (_, i) =>
            React.createElement(
              SBox,
              { key: i },
              React.createElement(
                SText,
                { inverse: i === sCursor, bold: i === sCursor },
                `Item ${i}`,
              ),
            ),
          ),
        ),
      )
    }).run(BENCH_V4)
  })

  let iCursor = 0
  test("Ink (one-shot renderToString)", async ({ bench }) => {
    await bench("Ink (one-shot renderToString)", () => {
      iCursor = (iCursor + 1) % 1000
      inkRenderToString(
        React.createElement(
          IBox,
          { flexDirection: "column" },
          ...Array.from({ length: 1000 }, (_, i) =>
            React.createElement(
              IBox,
              { key: i },
              React.createElement(
                IText,
                { inverse: i === iCursor, bold: i === iCursor },
                `Item ${i}`,
              ),
            ),
          ),
        ),
      )
    }).run(BENCH_V4)
  })
})

describe("Reused renderer vs one-shot — move editing marker in kanban 5×20", () => {
  const warmKanban = createRenderer({ cols: 200, rows: 60 })
  const kanbanApp = warmKanban(silveryKanbanEdit(5, 20, 2, 0))

  let sEdit = 0
  test("Silvery (dirty tracking)", async ({ bench }) => {
    await bench("Silvery (dirty tracking)", () => {
      sEdit = (sEdit + 1) % 20
      kanbanApp.rerender(silveryKanbanEdit(5, 20, 2, sEdit))
    }).run(BENCH_V4)
  })

  let iEdit = 0
  test("Ink (one-shot renderToString)", async ({ bench }) => {
    await bench("Ink (one-shot renderToString)", () => {
      iEdit = (iEdit + 1) % 20
      inkRenderToString(inkKanbanEdit(5, 20, 2, iEdit), { columns: 200, rows: 60 })
    }).run(BENCH_V4)
  })
})

// ============================================================================
// Mounted-app comparison — synchronous rerender throughput
// Both frameworks keep a mounted React tree and call rerender() synchronously.
// Ink uses debug:true (no throttle — every call does full work).
// ============================================================================

describe("Mounted rerender — cursor move in 100-item list", () => {
  // Silvery mounted app
  const sRender = createRenderer({ cols: 80, rows: 24 })
  const sApp = sRender(
    React.createElement(
      SBox,
      { flexDirection: "column" },
      ...Array.from({ length: 100 }, (_, i) =>
        React.createElement(SBox, { key: i }, React.createElement(SText, null, `Item ${i}`)),
      ),
    ),
  )

  // Ink mounted app with incrementalRendering enabled
  const inkStdout = createMockStdout(80, 24)
  const inkInstance = inkRender(
    React.createElement(
      IBox,
      { flexDirection: "column" },
      ...Array.from({ length: 100 }, (_, i) =>
        React.createElement(IBox, { key: i }, React.createElement(IText, null, `Item ${i}`)),
      ),
    ),
    {
      stdout: inkStdout,
      debug: true,
      incrementalRendering: true,
      maxFps: 10000,
    },
  )

  let sCursor = 0
  test("Silvery (mounted, dirty tracking)", async ({ bench }) => {
    await bench("Silvery (mounted, dirty tracking)", () => {
      sCursor = (sCursor + 1) % 100
      sApp.rerender(
        React.createElement(
          SBox,
          { flexDirection: "column" },
          ...Array.from({ length: 100 }, (_, i) =>
            React.createElement(
              SBox,
              { key: i },
              React.createElement(
                SText,
                { inverse: i === sCursor, bold: i === sCursor },
                `Item ${i}`,
              ),
            ),
          ),
        ),
      )
    }).run(BENCH_V4)
  })

  let iCursor = 0
  test("Ink (mounted, synchronous rerender)", async ({ bench }) => {
    await bench("Ink (mounted, synchronous rerender)", () => {
      iCursor = (iCursor + 1) % 100
      inkInstance.rerender(
        React.createElement(
          IBox,
          { flexDirection: "column" },
          ...Array.from({ length: 100 }, (_, i) =>
            React.createElement(
              IBox,
              { key: i },
              React.createElement(
                IText,
                { inverse: i === iCursor, bold: i === iCursor },
                `Item ${i}`,
              ),
            ),
          ),
        ),
      )
    }).run(BENCH_V4)
  })
})

// All-visible mounted benchmark — 20 items fit in 24 rows (no overflow)
// This tests fixed overhead when all content is visible, no clipping asymmetry.
describe("Mounted rerender — cursor move in 20-item list (all visible)", () => {
  const sRender = createRenderer({ cols: 80, rows: 24 })
  const sApp = sRender(
    React.createElement(
      SBox,
      { flexDirection: "column" },
      ...Array.from({ length: 20 }, (_, i) =>
        React.createElement(SBox, { key: i }, React.createElement(SText, null, `Item ${i}`)),
      ),
    ),
  )

  const inkStdout = createMockStdout(80, 24)
  const inkInstance = inkRender(
    React.createElement(
      IBox,
      { flexDirection: "column" },
      ...Array.from({ length: 20 }, (_, i) =>
        React.createElement(IBox, { key: i }, React.createElement(IText, null, `Item ${i}`)),
      ),
    ),
    {
      stdout: inkStdout,
      debug: true,
      incrementalRendering: true,
      maxFps: 10000,
    },
  )

  let sCursor = 0
  test("Silvery (mounted, dirty tracking)", async ({ bench }) => {
    await bench("Silvery (mounted, dirty tracking)", () => {
      sCursor = (sCursor + 1) % 20
      sApp.rerender(
        React.createElement(
          SBox,
          { flexDirection: "column" },
          ...Array.from({ length: 20 }, (_, i) =>
            React.createElement(
              SBox,
              { key: i },
              React.createElement(
                SText,
                { inverse: i === sCursor, bold: i === sCursor },
                `Item ${i}`,
              ),
            ),
          ),
        ),
      )
    }).run(BENCH_V4)
  })

  let iCursor = 0
  test("Ink (mounted, synchronous rerender)", async ({ bench }) => {
    await bench("Ink (mounted, synchronous rerender)", () => {
      iCursor = (iCursor + 1) % 20
      inkInstance.rerender(
        React.createElement(
          IBox,
          { flexDirection: "column" },
          ...Array.from({ length: 20 }, (_, i) =>
            React.createElement(
              IBox,
              { key: i },
              React.createElement(
                IText,
                { inverse: i === iCursor, bold: i === iCursor },
                `Item ${i}`,
              ),
            ),
          ),
        ),
      )
    }).run(BENCH_V4)
  })
})

// Memo'd item for cursor highlight benchmarks — React skips unchanged children,
// only 2 items change per cycle (old cursor + new cursor). Both use `inverse`.
const SStyleItem = React.memo(
  ({ index, selected }: { index: number; selected: boolean }) =>
    React.createElement(
      SBox,
      { key: index },
      React.createElement(SText, { inverse: selected }, `Item ${index}`),
    ),
  (prev, next) => prev.index === next.index && prev.selected === next.selected,
)

const IStyleItem = React.memo(
  ({ index, selected }: { index: number; selected: boolean }) =>
    React.createElement(
      IBox,
      { key: index },
      React.createElement(IText, { inverse: selected }, `Item ${index}`),
    ),
  (prev, next) => prev.index === next.index && prev.selected === next.selected,
)

describe("Mounted memo'd cursor highlight (inverse) — 100 items", () => {
  // The realistic pattern: memo'd children, only 2 items change (old cursor + new cursor).
  const sRender = createRenderer({ cols: 80, rows: 24 })
  const sApp = sRender(
    React.createElement(
      SBox,
      { flexDirection: "column" },
      ...Array.from({ length: 100 }, (_, i) =>
        React.createElement(SStyleItem, { key: i, index: i, selected: i === 0 }),
      ),
    ),
  )

  const inkStdout = createMockStdout(80, 24)
  const inkInstance = inkRender(
    React.createElement(
      IBox,
      { flexDirection: "column" },
      ...Array.from({ length: 100 }, (_, i) =>
        React.createElement(IStyleItem, { key: i, index: i, selected: i === 0 }),
      ),
    ),
    {
      stdout: inkStdout,
      debug: true,
      incrementalRendering: true,
      maxFps: 10000,
    },
  )

  let sCursor = 0
  test("Silvery (memo + dirty tracking)", async ({ bench }) => {
    await bench("Silvery (memo + dirty tracking)", () => {
      sCursor = (sCursor + 1) % 100
      sApp.rerender(
        React.createElement(
          SBox,
          { flexDirection: "column" },
          ...Array.from({ length: 100 }, (_, i) =>
            React.createElement(SStyleItem, { key: i, index: i, selected: i === sCursor }),
          ),
        ),
      )
    }).run(BENCH_V4)
  })

  let iCursor = 0
  test("Ink (memo + synchronous rerender)", async ({ bench }) => {
    await bench("Ink (memo + synchronous rerender)", () => {
      iCursor = (iCursor + 1) % 100
      inkInstance.rerender(
        React.createElement(
          IBox,
          { flexDirection: "column" },
          ...Array.from({ length: 100 }, (_, i) =>
            React.createElement(IStyleItem, { key: i, index: i, selected: i === iCursor }),
          ),
        ),
      )
    }).run(BENCH_V4)
  })
})

describe("Mounted memo'd cursor highlight (inverse) — 1000 items", () => {
  const sRender = createRenderer({ cols: 80, rows: 24 })
  const sApp = sRender(
    React.createElement(
      SBox,
      { flexDirection: "column" },
      ...Array.from({ length: 1000 }, (_, i) =>
        React.createElement(SStyleItem, { key: i, index: i, selected: i === 0 }),
      ),
    ),
  )

  const inkStdout = createMockStdout(80, 24)
  const inkInstance = inkRender(
    React.createElement(
      IBox,
      { flexDirection: "column" },
      ...Array.from({ length: 1000 }, (_, i) =>
        React.createElement(IStyleItem, { key: i, index: i, selected: i === 0 }),
      ),
    ),
    {
      stdout: inkStdout,
      debug: true,
      incrementalRendering: true,
      maxFps: 10000,
    },
  )

  let sCursor = 0
  test("Silvery (memo + dirty tracking)", async ({ bench }) => {
    await bench("Silvery (memo + dirty tracking)", () => {
      sCursor = (sCursor + 1) % 1000
      sApp.rerender(
        React.createElement(
          SBox,
          { flexDirection: "column" },
          ...Array.from({ length: 1000 }, (_, i) =>
            React.createElement(SStyleItem, { key: i, index: i, selected: i === sCursor }),
          ),
        ),
      )
    }).run(BENCH_V4)
  })

  let iCursor = 0
  test("Ink (memo + synchronous rerender)", async ({ bench }) => {
    await bench("Ink (memo + synchronous rerender)", () => {
      iCursor = (iCursor + 1) % 1000
      inkInstance.rerender(
        React.createElement(
          IBox,
          { flexDirection: "column" },
          ...Array.from({ length: 1000 }, (_, i) =>
            React.createElement(IStyleItem, { key: i, index: i, selected: i === iCursor }),
          ),
        ),
      )
    }).run(BENCH_V4)
  })
})

describe("Mounted rerender — move editing marker in kanban 5×20", () => {
  const sRender = createRenderer({ cols: 200, rows: 60 })
  const sApp = sRender(silveryKanbanEdit(5, 20, 2, 0))

  const inkStdout = createMockStdout(200, 60)
  const inkInstance = inkRender(inkKanbanEdit(5, 20, 2, 0), {
    stdout: inkStdout,
    debug: true,
    incrementalRendering: true,
  })

  let sEdit = 0
  test("Silvery (mounted, dirty tracking)", async ({ bench }) => {
    await bench("Silvery (mounted, dirty tracking)", () => {
      sEdit = (sEdit + 1) % 20
      sApp.rerender(silveryKanbanEdit(5, 20, 2, sEdit))
    }).run(BENCH_V4)
  })

  let iEdit = 0
  test("Ink (mounted, synchronous rerender)", async ({ bench }) => {
    await bench("Ink (mounted, synchronous rerender)", () => {
      iEdit = (iEdit + 1) % 20
      inkInstance.rerender(inkKanbanEdit(5, 20, 2, iEdit))
    }).run(BENCH_V4)
  })
})

// ============================================================================
// useState-pattern benchmarks — selective state updates
// This is the workload silvery was designed for: only the changed component's
// cells get re-emitted. React.memo() prevents reconciliation of unchanged
// siblings; silvery's dirty tracking prevents layout + render of clean nodes.
// ============================================================================

// Memo'd item components — React skips reconciliation entirely for unchanged items
const SMemoItem = React.memo(
  ({ index, active }: { index: number; active: boolean }) =>
    React.createElement(
      SBox,
      { paddingLeft: 1, borderStyle: active ? "double" : "single" },
      React.createElement(
        SText,
        { bold: active, inverse: active },
        `Task ${index}: ${active ? "ACTIVE" : "idle"}`,
      ),
    ),
  (prev, next) => prev.index === next.index && prev.active === next.active,
)

const IMemoItem = React.memo(
  ({ index, active }: { index: number; active: boolean }) =>
    React.createElement(
      IBox,
      { paddingLeft: 1, borderStyle: active ? "double" : "single" },
      React.createElement(
        IText,
        { bold: active, inverse: active },
        `Task ${index}: ${active ? "ACTIVE" : "idle"}`,
      ),
    ),
  (prev, next) => prev.index === next.index && prev.active === next.active,
)

function silveryMemoList(count: number, activeIdx: number) {
  return React.createElement(
    SBox,
    { flexDirection: "column" },
    ...Array.from({ length: count }, (_, i) =>
      React.createElement(SMemoItem, { key: i, index: i, active: i === activeIdx }),
    ),
  )
}

function inkMemoList(count: number, activeIdx: number) {
  return React.createElement(
    IBox,
    { flexDirection: "column" },
    ...Array.from({ length: count }, (_, i) =>
      React.createElement(IMemoItem, { key: i, index: i, active: i === activeIdx }),
    ),
  )
}

describe("useState pattern — memo'd 100-item list, single active toggle", () => {
  const sRender = createRenderer({ cols: 80, rows: 24 })
  const sApp = sRender(silveryMemoList(100, 0))

  const inkStdout = createMockStdout(80, 24)
  const inkInstance = inkRender(inkMemoList(100, 0), {
    stdout: inkStdout,
    debug: true,
    incrementalRendering: true,
  })

  let sActive = 0
  test("Silvery (memo + dirty tracking)", async ({ bench }) => {
    await bench("Silvery (memo + dirty tracking)", () => {
      sActive = (sActive + 1) % 100
      sApp.rerender(silveryMemoList(100, sActive))
    }).run(BENCH_V4)
  })

  let iActive = 0
  test("Ink (memo + synchronous rerender)", async ({ bench }) => {
    await bench("Ink (memo + synchronous rerender)", () => {
      iActive = (iActive + 1) % 100
      inkInstance.rerender(inkMemoList(100, iActive))
    }).run(BENCH_V4)
  })
})

describe("useState pattern — memo'd 500-item list, single active toggle", () => {
  const sRender = createRenderer({ cols: 120, rows: 40 })
  const sApp = sRender(silveryMemoList(500, 0))

  const inkStdout = createMockStdout(120, 40)
  const inkInstance = inkRender(inkMemoList(500, 0), {
    stdout: inkStdout,
    debug: true,
    incrementalRendering: true,
  })

  let sActive = 0
  test("Silvery (memo + dirty tracking)", async ({ bench }) => {
    await bench("Silvery (memo + dirty tracking)", () => {
      sActive = (sActive + 1) % 500
      sApp.rerender(silveryMemoList(500, sActive))
    }).run(BENCH_V4)
  })

  let iActive = 0
  test("Ink (memo + synchronous rerender)", async ({ bench }) => {
    await bench("Ink (memo + synchronous rerender)", () => {
      iActive = (iActive + 1) % 500
      inkInstance.rerender(inkMemoList(500, iActive))
    }).run(BENCH_V4)
  })
})

// Memo'd kanban — change one card's text in a 5×20 board
const SMemoCard = React.memo(
  ({ col, card, text }: { col: number; card: number; text: string }) =>
    React.createElement(
      SBox,
      { paddingLeft: 1, borderStyle: "round" },
      React.createElement(SText, null, text),
    ),
  (prev, next) => prev.text === next.text,
)

const IMemoCard = React.memo(
  ({ col, card, text }: { col: number; card: number; text: string }) =>
    React.createElement(
      IBox,
      { paddingLeft: 1, borderStyle: "round" },
      React.createElement(IText, null, text),
    ),
  (prev, next) => prev.text === next.text,
)

function silveryMemoKanban(cols: number, cards: number, editCol: number, editCard: number) {
  return React.createElement(
    SBox,
    { flexDirection: "row", gap: 1 },
    ...Array.from({ length: cols }, (_, col) =>
      React.createElement(
        SBox,
        { key: col, flexDirection: "column", flexGrow: 1 },
        React.createElement(
          SBox,
          { borderStyle: "single" },
          React.createElement(SText, { bold: true }, `Col ${col}`),
        ),
        ...Array.from({ length: cards }, (_, card) => {
          const text =
            col === editCol && card === editCard
              ? `Card ${col}-${card} [EDITING]`
              : `Card ${col}-${card}`
          return React.createElement(SMemoCard, { key: card, col, card, text })
        }),
      ),
    ),
  )
}

function inkMemoKanban(cols: number, cards: number, editCol: number, editCard: number) {
  return React.createElement(
    IBox,
    { flexDirection: "row", gap: 1 },
    ...Array.from({ length: cols }, (_, col) =>
      React.createElement(
        IBox,
        { key: col, flexDirection: "column", flexGrow: 1 },
        React.createElement(
          IBox,
          { borderStyle: "single" },
          React.createElement(IText, { bold: true }, `Col ${col}`),
        ),
        ...Array.from({ length: cards }, (_, card) => {
          const text =
            col === editCol && card === editCard
              ? `Card ${col}-${card} [EDITING]`
              : `Card ${col}-${card}`
          return React.createElement(IMemoCard, { key: card, col, card, text })
        }),
      ),
    ),
  )
}

describe("useState pattern — memo'd kanban 5×20, move editing marker", () => {
  const sRender = createRenderer({ cols: 200, rows: 60 })
  const sApp = sRender(silveryMemoKanban(5, 20, 0, 0))

  const inkStdout = createMockStdout(200, 60)
  const inkInstance = inkRender(inkMemoKanban(5, 20, 0, 0), {
    stdout: inkStdout,
    debug: true,
    incrementalRendering: true,
  })

  let sCard = 0
  test("Silvery (memo + dirty tracking)", async ({ bench }) => {
    await bench("Silvery (memo + dirty tracking)", () => {
      sCard = (sCard + 1) % 20
      sApp.rerender(silveryMemoKanban(5, 20, 2, sCard))
    }).run(BENCH_V4)
  })

  let iCard = 0
  test("Ink (memo + synchronous rerender)", async ({ bench }) => {
    await bench("Ink (memo + synchronous rerender)", () => {
      iCard = (iCard + 1) % 20
      inkInstance.rerender(inkMemoKanban(5, 20, 2, iCard))
    }).run(BENCH_V4)
  })
})
