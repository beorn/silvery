/**
 * Silvery Testing Library
 *
 * Unified App-based API for testing Silvery components. // seam-allow: @silvery/test is the testing package
 * Uses the actual silvery render pipeline for accurate ANSI output.
 *
 * ## Import Syntax
 *
 * ```tsx
 * import { createRenderer, bufferToText, stripAnsi } from '@silvery/test';
 * ```
 *
 * ## Auto-cleanup
 *
 * Each render() call from createRenderer automatically unmounts the previous render,
 * so you don't need explicit cleanup.
 *
 * ## Basic Testing
 *
 * @example
 * ```tsx
 * import { createRenderer } from '@silvery/test';
 * import { Text, Box } from '@silvery/ag-react';
 *
 * const render = createRenderer({ cols: 80, rows: 24 });
 *
 * test('renders text', () => {
 *   const app = render(<Text>Hello</Text>);
 *
 *   // Plain text (no ANSI)
 *   expect(app.text).toContain('Hello');
 *
 *   // Auto-refreshing locators
 *   expect(app.getByText('Hello').count()).toBe(1);
 * });
 * ```
 *
 * ## Keyboard Input Testing
 *
 * @example
 * ```tsx
 * test('handles keyboard', () => {
 *   const app = render(<MyComponent />);
 *
 *   await app.press('j');           // Letter key
 *   await app.press('ArrowUp');     // Arrow keys
 *   await app.press('Escape');      // Special keys
 *   await app.press('Enter');       // Enter
 *
 *   expect(app.text).toContain('expected result');
 * });
 * ```
 *
 * ## Auto-refreshing Locators
 *
 * @example
 * ```tsx
 * test('locators auto-refresh', () => {
 *   const app = render(<Board />);
 *   const cursor = app.locator('[data-cursor]');
 *
 *   expect(cursor.textContent()).toBe('item1');
 *   await app.press('j');
 *   expect(cursor.textContent()).toBe('item2');  // Same locator, fresh result!
 * });
 * ```
 *
 * ## Querying by ID
 *
 * Two equivalent approaches for identifying components:
 *
 * @example
 * ```tsx
 * // Option 1: id prop with #id selector (CSS-style, preferred)
 * const app = render(<Box id="sidebar">Content</Box>);
 * expect(app.locator('#sidebar').textContent()).toBe('Content');
 *
 * // Option 2: testID prop with getByTestId (React Testing Library style)
 * const app = render(<Box testID="sidebar">Content</Box>);
 * expect(app.getByTestId('sidebar').textContent()).toBe('Content');
 * ```
 */

import { ensureDefaultLayoutEngine } from "@silvery/ag-term/layout-engine"

// Re-export App for type usage
export type { App } from "@silvery/ag-term/app"
export { createAutoLocator, type AutoLocator, type FilterOptions } from "./auto-locator"
export type { BoundTerm } from "@silvery/ag-term/bound-term"

// Re-export buffer utilities for testing convenience // seam-allow: @silvery/test is the testing package
export { bufferToText, bufferToStyledText, bufferToHTML } from "@silvery/ag-term/buffer"
export type { TerminalBuffer } from "@silvery/ag-term/buffer"

export type { Rect } from "@silvery/ag/types"

// CLS (Cumulative Layout Shift) types — re-exported so tests can import
// from @silvery/test rather than reaching across @silvery/ag and
// @silvery/ag-term. Bead: km-silvery.cls-instrumentation-primitive
export type { CLSReport, LayoutShift, ReflowReason } from "@silvery/ag/cls"
export type { ReasonClassifier } from "@silvery/ag/cls"
export {
  CLS_STRICT_MIN_TIER,
  CLS_STRICT_SLUG,
  UnexpectedLayoutShiftError,
  isClsStrictEnabled,
} from "@silvery/ag-term/strict-cls"

// Re-export keyboard utilities
export { keyToAnsi, keyToKittyAnsi, CODE_TO_KEY } from "@silvery/ag/keys"

// Re-export debug utilities
export { debugTree, type DebugTreeOptions } from "./debug"

// Diagnostic theme for pipeline regression tests — every distinct token
// resolves to a distinct visible color. Use to catch phantom bg paints
// that would be invisible under themes where tokens collapse to canvas.
export { diagnosticTheme, diagnosticScheme } from "./diagnostic-theme"

// Re-export buffer comparison utilities
export { compareBuffers, formatMismatch, type BufferMismatch } from "./compare-buffers"
export {
  readCellSnapshot,
  readCellRow,
  formatSelectableCells,
  type TestCellSnapshot,
} from "./cell-inspector"

// Re-export frame-recorder API (per-paint TextFrame snapshots over time).
export {
  recordFrames,
  type FrameRecording,
  type FrameRecordable,
  type CellChange,
  type TransientPredicate,
} from "./frame-recorder"

// Re-export render API
export {
  render,
  createRenderer,
  createStore,
  run,
  ensureEngine,
  getActiveRenderCount,
  type RenderOptions,
  type PerRenderOptions,
  type Store,
  type StoreOptions,
} from "@silvery/ag-term/renderer"

// ============================================================================
// Module Initialization
// ============================================================================

// Configure React to recognize this as a testing environment for act() support
// This suppresses the "testing environment not configured" warning
;(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

// Initialize default layout engine via top-level await.
// This ensures render()/createRenderer() work immediately after import.
await ensureDefaultLayoutEngine()

// ============================================================================
// Termless — in-process terminal emulation for full ANSI testing
// ============================================================================

import {
  createTerm,
  type Term,
  type TerminalCaps,
  type TermEmulatorBackend,
} from "@silvery/ag-term"
import {
  createTermlessBackend,
  preloadStrictTerminalBackends,
} from "@silvery/ag-term/strict-terminal-backends"
import { warnOnce } from "@silvery/ansi"
import { micros, type OutputEvent } from "@termless/core/io"
// ┌─ WHY xterm.js IS STILL HERE, for anyone sweeping xterm references ────────────┐
// │ createTermless("xterm") reaches @termless/xtermjs through ag-term's loader    │
// │ (strict-terminal-backends.ts, `createTermlessBackend("xterm")`), preloaded   │
// │ just below. This is NOT a production xterm dependency and NOT a leftover.     │
// │ createTermless IS silvery's ANSI-fidelity harness, and xterm.js is the        │
// │ differential REFERENCE it measures against — including the STRICT terminal   │
// │ cross-check. Retiring it does not retire xterm; it deletes the oracle that    │
// │ proves vterm correct, and every backend divergence becomes undetectable.      │
// │ Production shell guest = vterm (@si/vterm/21016). Reference = xterm. Both     │
// │ are load-bearing, for different reasons. @pm/22783 Track 2, class 2.          │
// └──────────────────────────────────────────────────────────────────────────────┘

function missingOptionalPeer(error: unknown, name: string): boolean {
  if (error === null || typeof error !== "object") return false
  const message = error instanceof Error ? error.message : String(error)
  if ("pnpCode" in error) return message.includes(`tried to access ${name}`)
  if (!("code" in error) || error.code !== "ERR_MODULE_NOT_FOUND") return false
  return (
    message.includes(`Cannot find package '${name}'`) ||
    message.includes(`Cannot find module '${name}'`)
  )
}

const notInstalled = new Set<string>()

function requireInstalled(...names: string[]): void {
  const name = names.find((candidate) => notInstalled.has(candidate))
  if (name === undefined) return
  throw new Error(
    `[silvery/test] ${name} isn't installed. Run: npm install -D "${name}@>=0.12.0 <1.0.0"`,
  )
}

let nativeBackend: typeof import("@termless/ghostty-native").createGhosttyNativeBackend | undefined
try {
  nativeBackend = (await import("@termless/ghostty-native")).createGhosttyNativeBackend
} catch (error) {
  if (!missingOptionalPeer(error, "@termless/ghostty-native")) throw error
  notInstalled.add("@termless/ghostty-native")
}

// Preload the available @termless emulator backends into ag-term's loader cache: it is the
// one place that names a backend factory (unterm A2), and the SYNCHRONOUS
// SILVERY_STRICT_TERMINAL / cursor verifiers (output-verify.ts,
// cursor-diagnostics.ts) resolve them mid-frame WITHOUT createRequire — the
// 2026-07-02 Ghostty-WASM singleton-split fix. Ghostty WASM init stays deferred
// to each ghostty test's own `await initGhostty()` (initGhosttyWasm: false) so
// non-ghostty suites don't pay the WASM load.
try {
  await preloadStrictTerminalBackends({ ghostty: true, initGhosttyWasm: false })
} catch (error) {
  const name = ["@termless/xtermjs", "@termless/ghostty"].find((candidate) =>
    missingOptionalPeer(error, candidate),
  )
  if (name === undefined) throw error
  notInstalled.add(name)
}

/**
 * Live-termless tracker. Each `createTermless()` registers a WeakRef to the
 * returned Term, and disposing the Term (Symbol.dispose → emulator.close
 * → backend.destroy → xterm Terminal.dispose) removes it at once; a ref the GC
 * cleared is pruned too. The count is therefore the UN-DISPOSED terminals: a
 * large number typically means a test forgot to use
 * `using term = createTermless(...)` — the xterm Terminal (1000-line scrollback
 * buffer) stays resident until the worker exits. Counting disposed-but-uncollected
 * terminals made a sweep that disposes every one warn on GC timing (29585).
 *
 * See bead km-silvery.termless-memleak.
 */
const liveTermlessInstances = new Set<WeakRef<Term>>()

/** Tunable guard threshold — print a warning when we exceed this many live Terms. */
const TERMLESS_LEAK_WARN_THRESHOLD = 128

/** Warning ID for the shared warnOnce latch. */
const TERMLESS_LEAK_WARNING_ID = "silvery/test:termless-leak"

/**
 * Prune GC'd entries from the tracker and return the count of still-live
 * instances. Cheap O(n) scan; n is small in practice.
 */
function pruneLiveTermless(): number {
  let live = 0
  for (const ref of liveTermlessInstances) {
    if (ref.deref() === undefined) {
      liveTermlessInstances.delete(ref)
    } else {
      live++
    }
  }
  return live
}

/**
 * Return the count of termless Term instances not yet disposed (or collected).
 * Exported for tests that want to assert cleanup happened.
 */
export function getActiveTermlessCount(): number {
  return pruneLiveTermless()
}

// ============================================================================
// Mouse + clipboard ergonomic surface
//
// `createTermless()` returns a Term augmented with `.mouse` and `.clipboard`.
// These remove the need for hand-rolled SGR byte strings and `(term as any)`
// casts in tests — the first-class ergonomic API for mouse interactions.
//
// Tracking bead: km-silvery.expose-termless-mouse.
// ============================================================================

/** Modifier keys for synthetic mouse events (matches termless MouseModifiers). */
export interface TermlessMouseModifiers {
  ctrl?: boolean
  shift?: boolean
  alt?: boolean
  /** SGR mouse uses the same modifier bit for Meta and Alt. */
  meta?: boolean
}

/** Options for a mouse event (button + modifiers). */
export interface TermlessMouseOptions extends TermlessMouseModifiers {
  /** 0=left (default), 1=middle, 2=right */
  button?: 0 | 1 | 2
}

/** Pixel-coordinate pair, 0-indexed. */
export type TermlessPoint = [x: number, y: number]

export type TermlessMouseCoordinateMode = "auto" | "cell" | "pixel"
export type TermlessWheelDirection = "up" | "down"

export interface TermlessMouseCellSize {
  width: number
  height: number
}

export interface TermlessTrackpadFlickPacket {
  /** Relative delivery time from gesture start. Packets with the same value are one stdin chunk. */
  atMs: number
  /** Number of identical wheel reports in this packet. Preferred spelling for new tests. */
  count?: number
  /** Compatibility alias for older gesture fixtures. */
  events?: number
  /** Wheel delta sign; negative = up, positive = down. Also supplies count when count/events are omitted. */
  delta?: number
  /** Exact SGR wheel button byte for terminal captures: 64 up, 65 down, 66 left, 67 right. */
  button?: number
  /** Direction override for this packet. */
  direction?: TermlessWheelDirection
  /** Cell coordinate override for this packet. */
  x?: number
  /** Cell coordinate override for this packet. */
  y?: number
}

export interface TermlessTrackpadFlickProfile {
  /** Cell coordinate under the pointer. Pixel mode converts this through cellSize. */
  x: number
  /** Cell coordinate under the pointer. Pixel mode converts this through cellSize. */
  y: number
  direction?: TermlessWheelDirection
  /**
   * Coordinate mode for encoded SGR reports.
   * - auto: mirror the app's negotiated SGR/SGR-Pixels mode
   * - cell: force SGR cell coordinates
   * - pixel: force SGR-Pixels coordinates using cellSize
   */
  coordinateMode?: TermlessMouseCoordinateMode
  cellSize?: TermlessMouseCellSize
  settleMs?: number
  packets: readonly TermlessTrackpadFlickPacket[]
}

export interface TermlessWheelOptions extends TermlessMouseModifiers {
  /** Horizontal wheel delta. Negative = left, positive = right. */
  deltaX?: number
  /** Vertical wheel delta. Negative = up, positive = down. */
  deltaY?: number
  /** Compatibility alias for vertical wheel delta. */
  lines?: number
  /** Delay between repeated reports. Default: 8ms, matching ~120Hz trackpad cadence. */
  cadenceMs?: number
  /** Coordinate mode for encoded SGR reports. Defaults to auto-detect. */
  coordinateMode?: TermlessMouseCoordinateMode
  cellSize?: TermlessMouseCellSize
}

export interface TermlessTrackpadFlickGroup {
  index: number
  atMs: number
  packetCount: number
  eventCount: number
  deltaSum: number
}

export interface TermlessTrackpadFlickResult {
  eventCount: number
  durationMs: number
  groups: readonly TermlessTrackpadFlickGroup[]
}

export interface TermlessTrackpadFlickDebugLogOptions {
  /** Default: "pixel" when SGR-Pixels cell size can be inferred, otherwise "cell". */
  coordinateMode?: TermlessMouseCoordinateMode
  /** Override inferred cell size for SGR-Pixels logs. */
  cellSize?: TermlessMouseCellSize
  /** Override profile x. Defaults to first parsed wheel event x. */
  x?: number
  /** Override profile y. Defaults to first parsed wheel event y. */
  y?: number
}

interface ParsedDebugWheelEvent {
  time: number
  x: number
  y: number
  delta: number
  button?: number
  sgrX?: number
  sgrY?: number
}

export function parseTermlessTrackpadFlickProfileFromDebugLog(
  logText: string,
  options: TermlessTrackpadFlickDebugLogOptions = {},
): TermlessTrackpadFlickProfile {
  const events: ParsedDebugWheelEvent[] = []
  for (const line of logText.split(/\r?\n/)) {
    if (!line.startsWith("{")) continue
    let record: unknown
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof record !== "object" || record === null) continue
    const obj = record as { time?: unknown; name?: unknown; msg?: unknown }
    if (obj.name !== "silvery:input-owner" || typeof obj.msg !== "string") continue
    if (!obj.msg.startsWith("parsed mouse: action=wheel")) continue
    const parsed = parseDebugWheelMessage(obj.msg, obj.time)
    if (parsed !== null) events.push(parsed)
  }

  if (events.length === 0) {
    throw new Error("No silvery input-owner wheel events found in debug log")
  }

  const first = events[0]!
  const cellSize = options.cellSize ?? inferDebugWheelCellSize(first)
  const coordinateMode = options.coordinateMode ?? (cellSize === undefined ? "cell" : "pixel")
  return {
    x: options.x ?? first.x,
    y: options.y ?? first.y,
    direction: first.delta < 0 ? "up" : "down",
    coordinateMode,
    ...(cellSize === undefined ? {} : { cellSize }),
    packets: eventsToTrackpadPackets(events),
  }
}

function parseDebugWheelMessage(msg: string, time: unknown): ParsedDebugWheelEvent | null {
  if (typeof time !== "string") return null
  const timestamp = Date.parse(time)
  if (!Number.isFinite(timestamp)) return null

  const coords = msg.match(/\bx=([-0-9.]+)\s+y=([-0-9.]+)\s+delta=([-0-9.]+)/)
  if (coords === null) return null
  const x = Number(coords[1])
  const y = Number(coords[2])
  const delta = Number(coords[3])
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(delta)) return null

  const escapedSgr = msg.match(/\\u001b\[<(\d+);(\d+);(\d+)[Mm]/)
  const sgr =
    escapedSgr ?? msg.match(new RegExp(`${String.fromCharCode(27)}\\[<(\\d+);(\\d+);(\\d+)[Mm]`))
  return {
    time: timestamp,
    x,
    y,
    delta,
    ...(sgr === null
      ? {}
      : {
          button: Number(sgr[1]),
          sgrX: Number(sgr[2]),
          sgrY: Number(sgr[3]),
        }),
  }
}

function inferDebugWheelCellSize(event: ParsedDebugWheelEvent): TermlessMouseCellSize | undefined {
  if (event.sgrX === undefined || event.sgrY === undefined || event.x <= 0 || event.y <= 0) {
    return undefined
  }
  const width = (event.sgrX - 1) / event.x
  const height = (event.sgrY - 1) / event.y
  if (!Number.isFinite(width) || !Number.isFinite(height)) return undefined
  if (width <= 1 || height <= 1) return undefined
  return {
    width: Math.round(width * 1000) / 1000,
    height: Math.round(height * 1000) / 1000,
  }
}

function eventsToTrackpadPackets(
  events: readonly ParsedDebugWheelEvent[],
): TermlessTrackpadFlickPacket[] {
  const firstTime = events[0]!.time
  const packets: TermlessTrackpadFlickPacket[] = []
  for (const event of events) {
    const atMs = Math.max(0, Math.round(event.time - firstTime))
    const last = packets[packets.length - 1]
    if (
      last?.atMs === atMs &&
      last.delta === event.delta &&
      last.button === event.button &&
      last.x === undefined &&
      last.y === undefined
    ) {
      last.count = (last.count ?? 1) + 1
      continue
    }
    packets.push({
      atMs,
      count: 1,
      delta: event.delta,
      ...(event.button === undefined ? {} : { button: event.button }),
    })
  }
  return packets
}

export interface TermlessTrackpadFlickOptions {
  /** Called after each timed stdin chunk is delivered and the event loop yields once. */
  afterGroup?: (group: TermlessTrackpadFlickGroup) => void | Promise<void>
}

export interface TermlessMouse {
  /** Fire a mousedown (press only — no release). */
  down(x: number, y: number, options?: TermlessMouseOptions): Promise<void>
  /** Fire a mouseup (release only — no press). */
  up(x: number, y: number, options?: TermlessMouseOptions): Promise<void>
  /** Fire a mouse move to (x,y). Stateless — no press implied. */
  move(x: number, y: number, options?: TermlessMouseOptions): Promise<void>
  /** Down then up at the same coordinate — a plain click, no drag. */
  click(x: number, y: number, options?: TermlessMouseOptions): Promise<void>
  /** Two consecutive clicks at the same coordinate. */
  dblclick(x: number, y: number, options?: TermlessMouseOptions): Promise<void>
  /**
   * Drag from one cell to another with N intermediate moves. Dispatches
   * `down(from)` → `move(...via)` → `move(to)` → `up(to)`. Waits briefly
   * between steps so the event loop can process each before the next.
   *
   * @example drag(from: [5, 2], to: [20, 2]) // simple drag
   * @example drag(from: [10, 0], to: [5, 0], via: [[20, 0]]) // forward then shrink back
   */
  drag(opts: {
    from: TermlessPoint
    to: TermlessPoint
    via?: TermlessPoint[]
    options?: TermlessMouseOptions
    /** ms between dispatch steps. Default: 20 */
    stepDelay?: number
  }): Promise<void>
  /** Fire mouse wheel events at (x,y). Positive vertical delta = scroll down. */
  wheel(
    x: number,
    y: number,
    deltaOrOptions: number | TermlessWheelOptions,
    options?: TermlessWheelOptions,
  ): Promise<void>
  /**
   * Replay a real trackpad-style wheel gesture: timestamped packet groups,
   * optional SGR-Pixels coordinates, and many wheel reports in one stdin chunk.
   */
  trackpadFlick(
    profile: TermlessTrackpadFlickProfile,
    options?: TermlessTrackpadFlickOptions,
  ): Promise<TermlessTrackpadFlickResult>
}

/** OSC 52 clipboard capture — every clipboard write during the Term's life. */
export interface TermlessClipboard {
  /** Last OSC 52 payload captured, or null if none. */
  readonly last: string | null
  /** All OSC 52 payloads captured, in order. */
  readonly all: readonly string[]
  /** Drop all captured payloads (useful between test phases). */
  clear(): void
}

/**
 * Everything silvery wrote to the emulator, as the harness recorded it: a log
 * of termless io `output` Events (unterm A2). `getChunks()` and `getText()`
 * are decodes over that log for the migration window; the Events are the
 * record. The shape is the harness's own (unterm A2, `@cto` b9cd4ee7 Q3), not
 * a mirror of any termless type, which is why it is not an A4c deletion
 * target (`@cto` 1f1b679d, 24172).
 */
export interface OutputLog {
  /** The recorded `output` Events, oldest first. */
  readonly events: readonly OutputEvent[]
  getText(): string
  getChunks(): readonly string[]
  containsOutput(text: string): boolean
  clear(): void
}

/** @deprecated Renamed `OutputLog` (unterm A2 remainder, 24172); the alias goes with A4c's mirror deletion. */
export type TermlessOutput = OutputLog

export interface TermlessReflowResidue {
  /** Visible marker injected by the residue simulator when an app repaints without ED2. */
  readonly marker: string
  /**
   * Arm the residue simulator for the next terminal write. Resizes arm this
   * automatically; call this to model cmux workspace/alt-screen restoration
   * that reflows the terminal without changing dimensions.
   */
  arm(): void
  /** Disarm the simulator without requiring a clear. */
  clear(): void
  /** Whether the next non-clearing write will inject the marker. */
  readonly armed: boolean
}

/**
 * Term augmented with mouse + clipboard test helpers.
 *
 * `createTermless()` always returns an emulator-backed term, so `screen`,
 * `scrollback`, and `cell()` are guaranteed defined here (the `Term`
 * interface marks them optional because non-emulator-backed Terms — Node
 * stdout, headless — don't have them). Narrowing them to required removes
 * the need for `!` non-null assertions at every test callsite.
 */
export interface TermlessTerm extends Term {
  readonly mouse: TermlessMouse
  readonly clipboard: TermlessClipboard
  readonly out: OutputLog
  readonly reflowResidue?: TermlessReflowResidue
  readonly screen: NonNullable<Term["screen"]>
  readonly scrollback: NonNullable<Term["scrollback"]>
  cell(
    row: number,
    col: number,
  ): { readonly fg: unknown; readonly bg: unknown; readonly char: string }
}

type TermlessBackendChoice = "xterm" | "ghostty" | "ghostty-native"

/** Default sleep between steps in `drag()`. Short enough to be fast, long
 * enough for async event dispatch to flush. */
const DEFAULT_DRAG_STEP_DELAY_MS = 20
const DEFAULT_WHEEL_CADENCE_MS = 8

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const DEFAULT_REFLOW_RESIDUE_MARKER = "CMUX-REFLOW-RESIDUE"

function strictTerminalRequestsGhostty(value: string | undefined): boolean {
  const normalized = value?.toLowerCase().trim()
  if (!normalized) return false
  if (normalized === "all" || normalized === "both") return true
  return normalized
    .split(",")
    .map((part) => part.trim())
    .includes("ghostty")
}

function inferBackendFromStrictTerminal(): TermlessBackendChoice | undefined {
  if (typeof process === "undefined") return undefined
  return strictTerminalRequestsGhostty(process.env.SILVERY_STRICT_TERMINAL) ? "ghostty" : undefined
}

type ResponseCapableBackend = Omit<TermEmulatorBackend, "onResponse"> & {
  onResponse?: (data: Uint8Array) => void
}

const PIXEL_CELL_W = 8
const PIXEL_CELL_H = 17
const CSI_14T_RE = /\x1b\[14t/g
const CSI_18T_RE = /\x1b\[18t/g

function withTestWindowGeometry(
  backend: TermEmulatorBackend,
  initialCols: number,
  initialRows: number,
): TermEmulatorBackend {
  let cols = initialCols
  let rows = initialRows
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const inner = backend as ResponseCapableBackend

  const wrapped = Object.create(inner) as ResponseCapableBackend
  Object.defineProperties(wrapped, {
    onResponse: {
      get(): ((data: Uint8Array) => void) | undefined {
        return inner.onResponse
      },
      set(fn: ((data: Uint8Array) => void) | undefined) {
        inner.onResponse = fn
      },
    },
    init: {
      value(opts: { cols: number; rows: number; scrollbackLimit?: number }) {
        cols = opts.cols
        rows = opts.rows
        inner.init(opts)
      },
    },
    resize: {
      value(newCols: number, newRows: number) {
        cols = newCols
        rows = newRows
        inner.resize(newCols, newRows)
      },
    },
    feed: {
      value(data: Uint8Array) {
        const text = decoder.decode(data)
        const has14t = text.includes("\x1b[14t")
        const has18t = text.includes("\x1b[18t")
        if (!has14t && !has18t) {
          inner.feed(data)
          return
        }

        let engineAnswered18t = false
        const priorOnResponse = wrapped.onResponse
        if (priorOnResponse) {
          wrapped.onResponse = (resp: Uint8Array) => {
            if (decoder.decode(resp).includes("\x1b[8;")) {
              engineAnswered18t = true
            }
            priorOnResponse(resp)
          }
        }
        try {
          inner.feed(data)
        } finally {
          wrapped.onResponse = priorOnResponse
        }

        const currentOnResponse = wrapped.onResponse
        if (currentOnResponse) {
          CSI_14T_RE.lastIndex = 0
          while (CSI_14T_RE.exec(text) !== null) {
            currentOnResponse(
              encoder.encode(`\x1b[4;${rows * PIXEL_CELL_H};${cols * PIXEL_CELL_W}t`),
            )
          }
          if (!engineAnswered18t) {
            CSI_18T_RE.lastIndex = 0
            while (CSI_18T_RE.exec(text) !== null) {
              currentOnResponse(encoder.encode(`\x1b[8;${rows};${cols}t`))
            }
          }
        }
      },
    },
  })

  return wrapped as TermEmulatorBackend
}

function withReflowResidue(
  backend: TermEmulatorBackend,
  marker = DEFAULT_REFLOW_RESIDUE_MARKER,
): { backend: TermEmulatorBackend; residue: TermlessReflowResidue } {
  let armed = false
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()

  const residue: TermlessReflowResidue = {
    marker,
    arm() {
      armed = true
    },
    clear() {
      armed = false
    },
    get armed() {
      return armed
    },
  }

  const inner = backend as ResponseCapableBackend
  const wrapped = Object.create(inner) as ResponseCapableBackend
  Object.defineProperties(wrapped, {
    onResponse: {
      get(): ((data: Uint8Array) => void) | undefined {
        return inner.onResponse
      },
      set(fn: ((data: Uint8Array) => void) | undefined) {
        inner.onResponse = fn
      },
    },
    name: {
      get() {
        return `${backend.name}+reflow-residue`
      },
    },
    init: {
      value(opts: { cols: number; rows: number; scrollbackLimit?: number }) {
        backend.init(opts)
      },
    },
    destroy: {
      value() {
        backend.destroy()
      },
    },
    feed: {
      value(data: Uint8Array) {
        const text = decoder.decode(data)
        // Reflow residue (multiplexer main-screen dump) is defeated by a
        // full-viewport repaint — a frame that homes the cursor and rewrites
        // every cell. Historically silvery did that with a destructive
        // `\x1b[2J` clear prefix; @ag/code/20297-pane-flicker-on-resize dropped
        // the `2J` (it blank-flashed on every resize) in favour of relying on
        // the homed full `bufferToAnsi` repaint, which overwrites every cell —
        // including residue — by itself. Both shapes start by homing the cursor
        // (`\x1b[H`); the bare-home sequence is the unambiguous full-render
        // signature (incremental diffs use parameterized CUP `\x1b[row;colH`,
        // never bare `\x1b[H`). So a frame that contains a destructive clear OR
        // a homed full repaint defeats the residue.
        const defeatsResidue = text.includes("\x1b[2J") || text.includes("\x1b[H")
        if (defeatsResidue) armed = false
        backend.feed(data)
        if (armed && !defeatsResidue) {
          backend.feed(encoder.encode(`\x1b[H${marker}`))
        }
      },
    },
    resize: {
      value(cols: number, rows: number) {
        backend.resize(cols, rows)
        armed = true
      },
    },
  })

  return { backend: wrapped, residue }
}

function applyMouseModifierBits(btn: number, options?: TermlessMouseModifiers): number {
  if (options?.shift) btn += 4
  if (options?.alt || options?.meta) btn += 8
  if (options?.ctrl) btn += 16
  return btn
}

function sgrButtonByte(options?: TermlessMouseOptions): number {
  return applyMouseModifierBits(options?.button ?? 0, options)
}

/**
 * Create a Term backed by a termless xterm.js emulator for full ANSI testing.
 *
 * Convenience wrapper around `createTerm(backend, dims)` (the backend from ag-term's loader) that
 * handles the xterm.js backend import. Use with `run()` to render components
 * into a real terminal emulator in-process — no PTY, no timing issues.
 *
 * The returned Term exposes two testing conveniences:
 * - `term.mouse.*` — ergonomic mouse API (click, drag, down/up/move, wheel)
 * - `term.clipboard` — OSC 52 capture (`term.clipboard.last`, `.all`)
 *
 * **Always dispose with `using` or an explicit `term[Symbol.dispose]()`.**
 * Without disposal, each call leaks the xterm.js Terminal (~1 MB scrollback
 * per instance). This accumulated to 18-28 GB per vitest worker in CI before
 * `km-silvery.termless-memleak` was fixed.
 *
 * @example Mouse drag + clipboard capture
 * ```tsx
 * using term = createTermless({ cols: 40, rows: 10 })
 * const handle = await run(<App />, term, { selection: true, mouse: true })
 *
 * await term.mouse.drag({ from: [5, 2], to: [20, 2] })
 * expect(term.clipboard.last).toContain("selected text")
 * ```
 *
 * @example Plain click
 * ```tsx
 * await term.mouse.click(10, 5)
 * await term.mouse.click(10, 5, { shift: true })
 * ```
 *
 * @example Override capabilities (defaults-contract tests)
 * ```tsx
 * using term = createTermless({ cols: 80, rows: 24, caps: { colorLevel: '256' } })
 * ```
 *
 * Without a `caps` override, `term.caps` is populated from `defaultCaps()`
 * (truecolor / unicode / mouse). Callers that want a specific terminal
 * profile for a test — Apple_Terminal's lack of `maybeWideEmojis`, Kitty's
 * `kittyKeyboard`, etc. — can pass a `Partial<TerminalCaps>` here.
 */
export function createTermless(
  dims: {
    cols: number
    rows: number
    caps?: Partial<TerminalCaps>
    backend?: TermlessBackendChoice
    reflowResidue?: boolean | { marker?: string }
  } = {
    cols: 80,
    rows: 24,
  },
): TermlessTerm {
  // Backend selection (env-overridable):
  //   xterm           — xterm.js (default; fast, well-tested)
  //   ghostty         — Ghostty WASM (closest to real Ghostty.app rendering)
  //   ghostty-native  — Ghostty via Zig native binding (truest fidelity)
  //
  // TERMLESS_BACKEND env var globally overrides; per-call `backend` arg
  // overrides the env. Unknown values throw immediately — no silent fallback
  // to xterm. `initGhostty()` MUST have been awaited before any ghostty-
  // backed `createTermless` call (preferred from a vitest setup).
  // SILVERY_STRICT_TERMINAL=ghostty/all is a lower-precedence inference:
  // strict terminal verification should exercise the same Ghostty backend
  // end-to-end unless the caller or suite explicitly chose otherwise.
  //
  // Note: this is a thin wrapper over `createTerm(backend, dims)`, which
  // already accepts any TermEmulatorBackend. Pass a custom backend by
  // calling `createTerm(myBackend, dims)` directly — the named choices
  // here are just the bundled backends.
  const envBackend = typeof process !== "undefined" ? process.env.TERMLESS_BACKEND : undefined
  const choice = dims.backend ?? envBackend ?? inferBackendFromStrictTerminal() ?? "xterm"

  let backend: import("@silvery/ag-term").TermEmulatorBackend
  if (choice === "ghostty") {
    requireInstalled("@termless/xtermjs", "@termless/ghostty")
    backend = createTermlessBackend("ghostty")
  } else if (choice === "ghostty-native") {
    requireInstalled("@termless/ghostty-native")
    backend = nativeBackend!()
  } else if (choice === "xterm") {
    requireInstalled("@termless/xtermjs")
    backend = createTermlessBackend("xterm")
  } else {
    throw new Error(
      `[silvery/test] createTermless: unknown backend "${choice}". ` +
        `Valid choices: "xterm", "ghostty", "ghostty-native". ` +
        `For a custom backend, call createTerm(backend, dims) directly.`,
    )
  }

  backend = withTestWindowGeometry(backend, dims.cols, dims.rows)

  let reflowResidue: TermlessReflowResidue | undefined
  if (dims.reflowResidue) {
    const marker = typeof dims.reflowResidue === "object" ? dims.reflowResidue.marker : undefined
    const wrapped = withReflowResidue(backend, marker)
    backend = wrapped.backend
    reflowResidue = wrapped.residue
  }

  const term = createTerm(backend, dims)

  // --- Output log (unterm A2) ---
  // Everything silvery writes reaches the emulator through `_emulator.feed`
  // (the mock stdout, write/writeLine, paint, notify). The harness records
  // each write as a termless io `output` Event; `out.getChunks()` and
  // `out.getText()` are decodes over that log. The reflow-residue marker is
  // injected below this point, inside the backend wrapper, so it never
  // enters the log: the log is what silvery wrote, not what the terminal
  // received.
  const outputEvents: OutputEvent[] = []
  const outputStarted = performance.now()
  const outputEncoder = new TextEncoder()
  const outputDecoder = new TextDecoder()
  const out: OutputLog = {
    get events() {
      return outputEvents
    },
    getChunks: () => outputEvents.map((e) => outputDecoder.decode(e.data)),
    getText: () => outputEvents.map((e) => outputDecoder.decode(e.data)).join(""),
    containsOutput: (text) => out.getText().includes(text),
    clear() {
      outputEvents.length = 0
    },
  }
  {
    const emulator = (
      term as unknown as { _emulator?: { feed: (data: Uint8Array | string) => void } }
    )._emulator
    if (!emulator) {
      throw new Error(
        "[silvery/test] createTermless: createTerm(backend, dims) returned a Term without an emulator, " +
          "so the output log has nothing to record",
      )
    }
    const origFeed = emulator.feed.bind(emulator)
    emulator.feed = (data) => {
      outputEvents.push({
        at: micros(Math.round((performance.now() - outputStarted) * 1000)),
        type: "output",
        data: typeof data === "string" ? outputEncoder.encode(data) : data,
      })
      origFeed(data)
    }
  }
  Object.defineProperty(term, "out", { value: out, enumerable: true })

  // Track this instance for leak detection until it is disposed (29585).
  const liveRef = new WeakRef(term)
  liveTermlessInstances.add(liveRef)
  const disposeTerm = term[Symbol.dispose]
  Object.defineProperty(term, Symbol.dispose, {
    value: () => {
      liveTermlessInstances.delete(liveRef)
      disposeTerm.call(term)
    },
    configurable: true,
    writable: true,
  })
  const live = pruneLiveTermless()
  if (live >= TERMLESS_LEAK_WARN_THRESHOLD) {
    warnOnce(TERMLESS_LEAK_WARNING_ID, () => {
      // eslint-disable-next-line no-console
      console.warn(
        `[silvery/test] ${live} live termless Term instances detected — likely a test forgot ` +
          "to use `using term = createTermless(...)`. Each un-disposed Term retains an " +
          "xterm.js Terminal with ~1 MB scrollback. See bead km-silvery.termless-memleak.",
      )
    })
  }

  // --- Mouse surface ---
  // Synthetic SGR mouse injection, delegated to `sendInput` on the
  // underlying Term. Test authors call `mouse.click(x, y)` etc. with CELL
  // coordinates (0-indexed, matching Silvery's internal convention); the
  // byte format is 1-indexed at the wire.
  //
  // Coordinate-mode dispatch (post @km/silvery/run-emulator-probe-mouse-mode-parity):
  //
  // silvery's emulator-branch now probes CSI 14t / 18t at boot and upgrades
  // to SGR-Pixels (1016) when the backend answers. The xterm backend
  // synthesizes a 14t response of `rows × CELL_H_PX × cols × CELL_W_PX`
  // (CELL_W_PX = 8, CELL_H_PX = 17 — typical Iosevka/JetBrains Mono cell at
  // 12pt 96 DPI). When silvery is in pixel mode the parser divides incoming
  // SGR coordinates by `cellSize` to recover cell coords. So mouse.click
  // must encode cell `(cx, cy)` as pixel `(cx * W, cy * H)` — the top-left
  // of the cell — so the parser's `rawX / cellW` lands cleanly on cell `cx`.
  //
  // Mode is detected by scanning `term.out.getText()` for the SGR-Pixels
  // enable sequence (`\x1b[?1016h`). The result is cached after the first
  // mouse call once silvery has emitted its first frame.
  const sendInput = (data: string) => {
    ;(term as unknown as { sendInput: (s: string) => void }).sendInput(data)
  }

  const SGR_PIXELS_ENABLE = "\x1b[?1016h"
  let cachedPixelMode: boolean | null = null
  // `out` is the harness's own output log, defined above.
  function isPixelMode(): boolean {
    if (cachedPixelMode !== null) return cachedPixelMode
    const written = out.getText()
    // Latches once observed — silvery enables the mode at boot and doesn't
    // toggle it during a test session.
    if (written.includes(SGR_PIXELS_ENABLE)) {
      cachedPixelMode = true
      return true
    }
    return false
  }

  function encodeCoord(
    cellX: number,
    cellY: number,
    options?: {
      coordinateMode?: TermlessMouseCoordinateMode
      cellSize?: TermlessMouseCellSize
    },
  ): { sgrX: number; sgrY: number } {
    const coordinateMode = options?.coordinateMode ?? "auto"
    const pixelMode = coordinateMode === "pixel" || (coordinateMode === "auto" && isPixelMode())
    if (pixelMode) {
      // Top-left of cell — silvery's parser computes cellX = rawX / cellW
      // as a float; downstream hit-testing floors to land on a cell. Using
      // (cellX * W, cellY * H) maps cleanly to exactly cell (cellX, cellY)
      // without fractional ambiguity at the boundary.
      const cellSize = options?.cellSize ?? { width: PIXEL_CELL_W, height: PIXEL_CELL_H }
      const pixelX = cellX * cellSize.width
      const pixelY = cellY * cellSize.height
      // SGR coordinates are 1-indexed at the wire.
      return { sgrX: Math.round(pixelX) + 1, sgrY: Math.round(pixelY) + 1 }
    }
    return { sgrX: cellX + 1, sgrY: cellY + 1 }
  }

  function packetEventCount(packet: TermlessTrackpadFlickPacket): number {
    const count = packet.count ?? packet.events ?? Math.abs(packet.delta ?? 1)
    return Math.max(0, Math.floor(count))
  }

  function packetDelta(
    packet: TermlessTrackpadFlickPacket,
    profile: TermlessTrackpadFlickProfile,
  ): number {
    if (packet.delta !== undefined) return packet.delta
    const direction = packet.direction ?? profile.direction ?? "up"
    return direction === "up" ? -1 : 1
  }

  function packetButton(
    packet: TermlessTrackpadFlickPacket,
    profile: TermlessTrackpadFlickProfile,
  ): number {
    if (packet.button !== undefined) return packet.button
    return packetDelta(packet, profile) < 0 ? 64 : 65
  }

  function groupTrackpadPackets(
    packets: readonly TermlessTrackpadFlickPacket[],
  ): { atMs: number; packets: TermlessTrackpadFlickPacket[] }[] {
    const sorted = packets
      .map((packet, order) => ({ packet, order }))
      .sort((a, b) => a.packet.atMs - b.packet.atMs || a.order - b.order)
    const groups: { atMs: number; packets: TermlessTrackpadFlickPacket[] }[] = []
    for (const { packet } of sorted) {
      const atMs = Math.max(0, Math.round(packet.atMs))
      const last = groups[groups.length - 1]
      if (last?.atMs === atMs) {
        last.packets.push(packet)
      } else {
        groups.push({ atMs, packets: [packet] })
      }
    }
    return groups
  }

  const mouse: TermlessMouse = {
    async down(x, y, options) {
      const btn = sgrButtonByte(options)
      const { sgrX, sgrY } = encodeCoord(x, y)
      sendInput(`\x1b[<${btn};${sgrX};${sgrY}M`)
      await Promise.resolve()
    },
    async up(x, y, options) {
      const btn = sgrButtonByte(options)
      const { sgrX, sgrY } = encodeCoord(x, y)
      sendInput(`\x1b[<${btn};${sgrX};${sgrY}m`)
      await Promise.resolve()
    },
    async move(x, y, options) {
      const btn = 32 + sgrButtonByte(options)
      const { sgrX, sgrY } = encodeCoord(x, y)
      sendInput(`\x1b[<${btn};${sgrX};${sgrY}M`)
      await Promise.resolve()
    },
    async click(x, y, options) {
      await mouse.down(x, y, options)
      await mouse.up(x, y, options)
    },
    async dblclick(x, y, options) {
      await mouse.click(x, y, options)
      await mouse.click(x, y, options)
    },
    async drag({ from, to, via, options, stepDelay = DEFAULT_DRAG_STEP_DELAY_MS }) {
      await mouse.down(from[0], from[1], options)
      await sleep(stepDelay)
      if (via) {
        for (const [x, y] of via) {
          await mouse.move(x, y, options)
          await sleep(stepDelay)
        }
      }
      await mouse.move(to[0], to[1], options)
      await sleep(stepDelay)
      await mouse.up(to[0], to[1], options)
    },
    async wheel(x, y, deltaOrOptions, maybeOptions) {
      const options = typeof deltaOrOptions === "number" ? maybeOptions : deltaOrOptions
      const deltaX =
        typeof deltaOrOptions === "number" ? (options?.deltaX ?? 0) : (deltaOrOptions.deltaX ?? 0)
      const deltaY =
        typeof deltaOrOptions === "number"
          ? deltaOrOptions
          : (deltaOrOptions.deltaY ?? deltaOrOptions.lines ?? 0)
      const { sgrX, sgrY } = encodeCoord(x, y, {
        coordinateMode: options?.coordinateMode,
        cellSize: options?.cellSize,
      })
      const reports: string[] = []
      const appendReports = (baseButton: number, count: number) => {
        const button = applyMouseModifierBits(baseButton, options)
        for (let i = 0; i < count; i++) reports.push(`\x1b[<${button};${sgrX};${sgrY}M`)
      }

      const horizontalCount = Math.max(0, Math.floor(Math.abs(deltaX)))
      if (horizontalCount > 0) appendReports(deltaX < 0 ? 66 : 67, horizontalCount)

      const verticalCount = Math.max(0, Math.floor(Math.abs(deltaY)))
      if (verticalCount > 0) appendReports(deltaY < 0 ? 64 : 65, verticalCount)

      const cadenceMs = options?.cadenceMs ?? DEFAULT_WHEEL_CADENCE_MS
      for (let index = 0; index < reports.length; index++) {
        sendInput(reports[index]!)
        await Promise.resolve()
        if (cadenceMs > 0 && index < reports.length - 1) await sleep(cadenceMs)
      }
    },
    async trackpadFlick(profile, options) {
      const groups = groupTrackpadPackets(profile.packets)
      const deliveredGroups: TermlessTrackpadFlickGroup[] = []
      let lastAtMs = 0
      let eventCount = 0

      for (let index = 0; index < groups.length; index++) {
        const group = groups[index]!
        const waitMs = Math.max(0, group.atMs - lastAtMs)
        if (waitMs > 0) await sleep(waitMs)
        lastAtMs = group.atMs

        let chunk = ""
        let deltaSum = 0
        let groupEventCount = 0
        for (const packet of group.packets) {
          const count = packetEventCount(packet)
          if (count === 0) continue
          const delta = packetDelta(packet, profile)
          const button = packetButton(packet, profile)
          const { sgrX, sgrY } = encodeCoord(packet.x ?? profile.x, packet.y ?? profile.y, {
            coordinateMode: profile.coordinateMode,
            cellSize: profile.cellSize,
          })
          chunk += Array.from({ length: count }, () => `\x1b[<${button};${sgrX};${sgrY}M`).join("")
          deltaSum += delta * count
          groupEventCount += count
        }
        if (chunk.length === 0) continue

        sendInput(chunk)
        eventCount += groupEventCount
        // `afterGroup` observes rendered terminal state, so yield a real
        // event-loop turn. A microtask alone can run before React's scheduled
        // paint under load, making the callback sample the previous group.
        await sleep(0)

        const deliveredGroup: TermlessTrackpadFlickGroup = {
          index,
          atMs: group.atMs,
          packetCount: group.packets.length,
          eventCount,
          deltaSum,
        }
        deliveredGroups.push(deliveredGroup)
        await options?.afterGroup?.(deliveredGroup)
      }

      if (profile.settleMs !== undefined && profile.settleMs > 0) {
        await sleep(profile.settleMs)
      }

      return {
        eventCount,
        durationMs: lastAtMs,
        groups: deliveredGroups,
      }
    },
  }

  // --- Clipboard capture (OSC 52) ---
  // Every OSC 52 write eventually reaches the emulator via emulator.feed
  // (termless runs inside the host process — the mock stdout forwards writes
  // to the emulator). We wrap feed() to extract the payloads.
  const clipboardPayloads: string[] = []
  const emulator = (term as unknown as { _emulator?: { feed: (s: string) => void } })._emulator
  if (emulator) {
    const origFeed = emulator.feed.bind(emulator)
    // eslint-disable-next-line no-control-regex -- OSC 52 is framed by ESC and BEL bytes.
    const OSC52_RE = new RegExp("\\x1b\\]52;c;([A-Za-z0-9+/=]*)\\x07", "g")
    emulator.feed = (data: string) => {
      OSC52_RE.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = OSC52_RE.exec(data)) !== null) {
        try {
          const decoded = globalThis.Buffer.from(match[1]!, "base64").toString("utf-8")
          clipboardPayloads.push(decoded)
        } catch {
          // ignore malformed base64 — shouldn't happen in practice
        }
      }
      origFeed(data)
    }
  }

  const clipboard: TermlessClipboard = {
    get last() {
      return clipboardPayloads.length > 0 ? clipboardPayloads[clipboardPayloads.length - 1]! : null
    },
    get all() {
      return clipboardPayloads
    },
    clear() {
      clipboardPayloads.length = 0
    },
  }

  Object.defineProperty(term, "mouse", { value: mouse, enumerable: true })
  Object.defineProperty(term, "clipboard", { value: clipboard, enumerable: true })
  if (reflowResidue) {
    Object.defineProperty(term, "reflowResidue", { value: reflowResidue, enumerable: true })
  }

  return term as TermlessTerm
}

// ============================================================================
// Utility Functions
// ============================================================================

// Re-export stripAnsi from unicode.ts (canonical implementation)
import { stripAnsi } from "@silvery/ag-term/unicode"
export { stripAnsi } from "@silvery/ag-term/unicode"

/**
 * Normalize frame output for comparison.
 * - Strips ANSI codes
 * - Trims trailing whitespace from lines
 * - Removes empty trailing lines
 */
export function normalizeFrame(frame: string): string {
  return stripAnsi(frame)
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trimEnd()
}

/**
 * Wait for a condition to be true, polling at intervals.
 * Useful for waiting for async state updates.
 */
export async function waitFor(
  condition: () => boolean,
  { timeout = 1000, interval = 10 } = {},
): Promise<void> {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeout) {
      throw new Error(`waitFor timed out after ${timeout}ms`)
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, interval)
    })
  }
}
