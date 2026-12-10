/**
 * RenderSink — Phase 2 Step 3 of paint-clear-invariant recast
 * (km-silvery.paint-clear-invariant). Per pro/Kimi K2.6 review
 * (2026-04-27), the renderer must mark intent at emission time so the
 * commit step knows clear from paint without a heuristic. The sink
 * interface is the seam.
 *
 * Two adapters land in this file:
 *
 *   - `BufferSink`: forwards every emit to the corresponding
 *     `TerminalBuffer` mutator (e.g. `emitClear → buffer.fill(...,{char,
 *     bg})`). Behaviour-equivalent to direct buffer mutation; used by the
 *     legacy path during the Phase 2 transition.
 *   - `PlanSink`: builds a `SectionedRenderPlan` directly. Routes ops
 *     into `transferOps / cleanupOps / paintOps / overlayOps /
 *     postStateOps` based on the method called. No heuristics.
 *
 * Migration: renderers currently call `buffer.fill(...)` /
 * `buffer.setCell(...)` directly. Phase 2 Step 3 replaces those calls
 * with sink calls. The `BufferSink` is functionally identical to direct
 * buffer mutation, so a single-call migration of one renderer (e.g.
 * `renderBox`) can land WITHOUT changing default behaviour. Once every
 * call site routes through a sink, the SILVERY_RENDER_PLAN flag swaps
 * the sink (BufferSink → PlanSink) at one entry point in `ag.ts` and
 * the production wire-through closes the Check 1 derisking gap from
 * Phase 1.
 *
 * NOT yet covered (REMAINING for follow-up sessions):
 *   - Renderer migration: every `buffer.fill` / `buffer.setCell` site in
 *     render-box.ts / render-text.ts / render-phase.ts /
 *     decoration-phase.ts must route through the sink. Estimated 50-100
 *     call sites. Each call site requires intent review (clear vs
 *     paint vs transfer).
 *   - Intra-frame buffer reads (`getCellBg`, dirty rows) are unaffected
 *     by the sink — the renderer still reads from the working buffer.
 *     The PlanSink papers over this by also writing to a backing buffer
 *     for reads. Phase 2 Step 6 audits and eliminates these reads.
 *
 * COMPLETED IN STEP 5 (paint-clear-l5-step5-outline-snapshots):
 *   - Outline snapshots no longer live on `TerminalBuffer`. They moved to
 *     `RenderPostState` (see render-post-state.ts), owned by `createAg`
 *     and threaded through `renderPhase(root, prev, ctx, postState)`.
 *     The `setOutlineSnapshots` sink method survives so the plan-shape
 *     can capture outline-snapshot intent for parity tests, but the
 *     BufferSink implementation is now a no-op — the buffer no longer
 *     carries cross-frame state.
 */

import type { CellAttrs, CellPatch, Color, Style } from "../buffer"
import { TerminalBuffer } from "../buffer"
import { assertCellInsideBorderedRect } from "../strict-bordered-rect.js"
import type {
  ClearOp,
  OverlayOp,
  PaintOp,
  PostStateOp,
  SelectableCellPatch,
  SectionedRenderPlan,
  TransferOp,
} from "./render-plan"
import { buildRectPlan, realizeToBuffer, type BackdropOptions } from "./backdrop"

function cloneCellPatch(cell: SelectableCellPatch): SelectableCellPatch {
  const out: SelectableCellPatch = { ...cell }
  if (cell.attrs) out.attrs = { ...cell.attrs }
  return out
}

function cloneCell(cell: CellPatch): CellPatch {
  return { ...cell, attrs: { ...cell.attrs } }
}

function cloneStyle(style: Style): Style {
  return { ...style, attrs: { ...style.attrs } }
}

/**
 * The renderer's emission target. Each method classifies the intent of
 * the operation; the implementation decides what to do with it
 * (mutate a buffer, build a plan, both).
 *
 * Method names mirror the section the op lands in:
 *   - emitTransfer*  → transferOps
 *   - emitClear*     → cleanupOps
 *   - emitPaint*     → paintOps
 *   - emitOverlay*   → overlayOps
 *   - setPostState*  → postStateOps
 *
 * Phase 2 Step 6.1: the sink also carries the frame's `width` / `height`
 * so renderers don't need to read those off `buffer.width` /
 * `buffer.height`. This eliminates ~30 universal read sites and is the
 * prerequisite for `BackedPlanSink` (a sink that stands alone — no
 * BufferSink fallback for reads).
 */
export interface RenderSink {
  /** Frame width in cells. Replaces `buffer.width` reads in renderers. */
  readonly width: number
  /** Frame height in cells. Replaces `buffer.height` reads in renderers. */
  readonly height: number

  // -- transfer ops ---------------------------------------------------------

  /**
   * Shift existing prev-frame pixels by `delta` rows (negative = up,
   * positive = down). Used by scroll Tier 1 buffer-shift. Runs FIRST so
   * subsequent paints into the shifted region land on the right cells.
   */
  emitScrollRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    delta: number,
    clearCell?: CellPatch,
    selectable?: boolean,
  ): void

  /**
   * Put back a prev-frame cell that the previous frame's outline was drawn
   * over (`clearPreviousOutlines`). Lives in `transferOps`, so it commits
   * before this frame's clears — see `TransferOp` in render-plan.ts.
   */
  emitRestoreCell(
    x: number,
    y: number,
    cell: CellPatch,
    source?: TerminalBuffer,
    restoreStart?: number,
    sourceStart?: number,
    restoreWidth?: number,
  ): void

  // -- cleanup ops ----------------------------------------------------------

  /**
   * Remove stale prev-frame pixels in `rect`, writing space chars with
   * the inherited bg `bg`. Destructive; lives in `cleanupOps`. Used by
   * `clearNodeRegion`, `clearExcessArea`, `clearDescendantOverflowRegions`,
   * scroll viewport clears.
   */
  emitClearRect(
    x: number,
    y: number,
    width: number,
    height: number,
    bg: Color,
    selectable?: boolean,
  ): void

  /**
   * Generalized clear with an explicit cell shape. Kept as an escape
   * hatch for clear sites that need attrs/fg too (rare; most clears use
   * `emitClearRect`). Lives in `cleanupOps`.
   */
  emitClearCells(
    x: number,
    y: number,
    width: number,
    height: number,
    cell: CellPatch,
    selectable?: boolean,
  ): void

  // -- paint ops ------------------------------------------------------------

  /**
   * Paint a single cell. Lives in `paintOps`. Used by text rendering and
   * border drawing.
   */
  emitSetCell(x: number, y: number, cell: CellPatch, selectable?: boolean): void

  /**
   * Paint an opaque bg fill. The cell payload typically has `bg` set and
   * `char` defaults to space; this is renderBox's effective-bg paint.
   * Lives in `paintOps`. Distinct from `emitClearCells` (same buffer
   * mutation, different intent).
   */
  emitPaintFill(
    x: number,
    y: number,
    width: number,
    height: number,
    cell: CellPatch,
    selectable?: boolean,
  ): void

  /**
   * Paint just the bg without disturbing existing chars (cell-style
   * paint). Used by the bg-only fast path where children's content from
   * the prev clone must be preserved. Lives in `paintOps`.
   */
  emitFillBg(x: number, y: number, width: number, height: number, bg: Color): void

  /**
   * Set or clear the selectable flag on existing cells in `rect` without
   * repainting them (glyphs, colors, attrs and hyperlinks stay). Lives in
   * `paintOps`, after the paint that wrote the cells (#12642).
   */
  emitSetSelectable(x: number, y: number, width: number, height: number, selectable: boolean): void

  /**
   * Restyle existing cells in `rect` (fg / attrs only — bg via fillBg).
   * Used by the text style-only fast path. Lives in `paintOps`.
   */
  emitRestyleRegion(x: number, y: number, width: number, height: number, style: Style): void

  // -- overlay ops ----------------------------------------------------------

  /**
   * Merge attrs (bold / underline / strikethrough / etc.) into existing
   * cells in `rect`. Lives in `overlayOps` — applied AFTER paint so the
   * cells exist to be merged into.
   */
  emitMergeAttrs(
    x: number,
    y: number,
    width: number,
    height: number,
    attrs: CellAttrs,
    underlineColor?: Color,
  ): void

  /**
   * Apply a backdrop-style cell fade to an already-painted region. Lives in
   * `paintOps` because tree-scoped fade must preserve emission order: it runs
   * after the marked subtree's own paint, but before later siblings paint over
   * the same cells.
   */
  emitFadeRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    amount: number,
    options: BackdropOptions,
  ): void

  // -- post state -----------------------------------------------------------

  /**
   * Row metadata (soft-wrap, last content col). Lives in `postStateOps`.
   */
  setRowMeta(
    row: number,
    meta: { softWrapped?: boolean; lastContentCol?: number; wrapJoinSpace?: boolean },
  ): void

  /**
   * Outline snapshots — cross-frame state captured during the decoration
   * pass so the next frame can restore the under-cells before drawing the
   * new outlines. Lives in `postStateOps` for plan-shape capture.
   *
   * Step 5 of paint-clear-invariant L5 retired the buffer-side storage:
   * the authoritative snapshot list now lives on `RenderPostState` (see
   * render-post-state.ts), owned by `createAg` and mutated directly by
   * `renderDecorationPass` / `clearPreviousOutlines`. This sink method is
   * retained for plan capture only — `BufferSink.setOutlineSnapshots` is
   * a no-op, `PlanSink.setOutlineSnapshots` records the op for parity
   * tests, and the parity replay path treats the op as informational
   * (the parity buffer is throwaway, so no carrier mutation is needed).
   */
  setOutlineSnapshots(snapshots: ReadonlyArray<{ x: number; y: number; cell: CellPatch }>): void
}

/**
 * `RenderSink` implementation that mutates a `TerminalBuffer` directly.
 * Behavior-equivalent to the legacy direct-mutation path. Used during
 * the Phase 2 transition: renderers route through the sink, but with
 * `BufferSink` the actual buffer mutation is unchanged.
 *
 * Once every renderer call site routes through a sink, swapping
 * `BufferSink` for `PlanSink` at one entry point flips the renderer
 * onto the plan/commit substrate.
 */
export class BufferSink implements RenderSink {
  constructor(private readonly buffer: TerminalBuffer) {}

  private selectableCell(cell: CellPatch, selectable: boolean | undefined): CellPatch {
    return selectable === undefined ? cell : { ...cell, selectable }
  }

  get width(): number {
    return this.buffer.width
  }
  get height(): number {
    return this.buffer.height
  }

  emitScrollRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    delta: number,
    clearCell: CellPatch = {},
    selectable?: boolean,
  ): void {
    this.buffer.scrollRegion(x, y, width, height, delta, this.selectableCell(clearCell, selectable))
  }

  emitRestoreCell(
    x: number,
    y: number,
    cell: CellPatch,
    source?: TerminalBuffer,
    restoreStart?: number,
    sourceStart?: number,
    restoreWidth?: number,
  ): void {
    if (source) {
      this.buffer.copyFrom(
        source,
        sourceStart ?? 0,
        0,
        restoreStart ?? x,
        y,
        restoreWidth ?? source.width,
        1,
      )
    } else this.buffer.setCell(x, y, cell)
  }

  emitClearRect(
    x: number,
    y: number,
    width: number,
    height: number,
    bg: Color,
    selectable?: boolean,
  ): void {
    this.buffer.fill(x, y, width, height, { char: " ", bg, selectable })
  }

  emitClearCells(
    x: number,
    y: number,
    width: number,
    height: number,
    cell: CellPatch,
    selectable?: boolean,
  ): void {
    this.buffer.fill(x, y, width, height, this.selectableCell(cell, selectable))
  }

  emitSetCell(x: number, y: number, cell: CellPatch, selectable?: boolean): void {
    // STRICT bordered-rect-clip (tier 2): assert this single-cell paint
    // stays inside the nearest bordered ancestor's inner content rect.
    // No-op when SILVERY_STRICT does not include the slug; cheap O(1)
    // gate read otherwise. See strict-bordered-rect.ts for the full
    // contract and the per-renderer-call memoization.
    assertCellInsideBorderedRect(x, y, { char: cell.char, fg: cell.fg, bg: cell.bg })
    this.buffer.setCell(x, y, cell, selectable)
  }

  emitPaintFill(
    x: number,
    y: number,
    width: number,
    height: number,
    cell: CellPatch,
    selectable?: boolean,
  ): void {
    this.buffer.fill(x, y, width, height, this.selectableCell(cell, selectable))
  }

  emitFillBg(x: number, y: number, width: number, height: number, bg: Color): void {
    this.buffer.fillBg(x, y, width, height, bg)
  }

  emitSetSelectable(
    x: number,
    y: number,
    width: number,
    height: number,
    selectable: boolean,
  ): void {
    this.buffer.setSelectableRegion(x, y, width, height, selectable)
  }

  emitRestyleRegion(x: number, y: number, width: number, height: number, style: Style): void {
    this.buffer.restyleRegion(x, y, width, height, style)
  }

  emitMergeAttrs(
    x: number,
    y: number,
    width: number,
    height: number,
    attrs: CellAttrs,
    underlineColor?: Color,
  ): void {
    this.buffer.mergeAttrsInRect(x, y, width, height, attrs, underlineColor)
  }

  emitFadeRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    amount: number,
    options: BackdropOptions,
  ): void {
    const plan = buildRectPlan([{ x, y, width, height }], amount, options)
    realizeToBuffer(plan, this.buffer)
  }

  setRowMeta(
    row: number,
    meta: { softWrapped?: boolean; lastContentCol?: number; wrapJoinSpace?: boolean },
  ): void {
    this.buffer.setRowMeta(row, meta)
  }

  setOutlineSnapshots(_snapshots: ReadonlyArray<{ x: number; y: number; cell: CellPatch }>): void {
    // Phase 2 Step 5 of paint-clear-invariant L5 retired
    // `buffer.outlineSnapshots`. Snapshots now live on the `RenderPostState`
    // carrier owned by `createAg` and are written directly by
    // `renderDecorationPass` / `clearPreviousOutlines` (see
    // decoration-phase.ts). The sink op is preserved in the API so the
    // PlanSink path can still capture outline-snapshot intent for parity
    // tests, but the BufferSink side is now a no-op — the buffer no longer
    // carries this state.
  }
}

/**
 * `RenderSink` that fans every emission out to a PRIMARY sink and a
 * SECONDARY sink. Used by the SILVERY_RENDER_PLAN production wiring:
 *
 *   - primary = `BufferSink(buffer)`: keeps direct buffer mutation so
 *     intra-frame buffer reads (`getCellBg`, dirty rows, snapshot reads)
 *     return correct values during the render walk. Read-elimination is
 *     the Phase 2 Step 6 follow-up.
 *   - secondary = `PlanSink`: captures the same emissions into a
 *     `SectionedRenderPlan` for parity verification or for committing
 *     onto a fresh clone in plan-mode.
 *
 * The Tee fans every method to both sinks unconditionally. Since both
 * are in lock-step, the plan captures exactly the ops that were applied
 * to the buffer.
 */
export class TeeSink implements RenderSink {
  constructor(
    private readonly primary: RenderSink,
    private readonly secondary: RenderSink,
  ) {}

  get width(): number {
    return this.primary.width
  }
  get height(): number {
    return this.primary.height
  }

  emitScrollRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    delta: number,
    clearCell?: CellPatch,
    selectable?: boolean,
  ): void {
    this.primary.emitScrollRegion(x, y, width, height, delta, clearCell, selectable)
    this.secondary.emitScrollRegion(x, y, width, height, delta, clearCell, selectable)
  }

  emitRestoreCell(
    x: number,
    y: number,
    cell: CellPatch,
    source?: TerminalBuffer,
    restoreStart?: number,
    sourceStart?: number,
    restoreWidth?: number,
  ): void {
    this.primary.emitRestoreCell(x, y, cell, source, restoreStart, sourceStart, restoreWidth)
    this.secondary.emitRestoreCell(x, y, cell, source, restoreStart, sourceStart, restoreWidth)
  }

  emitClearRect(
    x: number,
    y: number,
    width: number,
    height: number,
    bg: Color,
    selectable?: boolean,
  ): void {
    this.primary.emitClearRect(x, y, width, height, bg, selectable)
    this.secondary.emitClearRect(x, y, width, height, bg, selectable)
  }

  emitClearCells(
    x: number,
    y: number,
    width: number,
    height: number,
    cell: CellPatch,
    selectable?: boolean,
  ): void {
    this.primary.emitClearCells(x, y, width, height, cell, selectable)
    this.secondary.emitClearCells(x, y, width, height, cell, selectable)
  }

  emitSetCell(x: number, y: number, cell: CellPatch, selectable?: boolean): void {
    this.primary.emitSetCell(x, y, cell, selectable)
    this.secondary.emitSetCell(x, y, cell, selectable)
  }

  emitPaintFill(
    x: number,
    y: number,
    width: number,
    height: number,
    cell: CellPatch,
    selectable?: boolean,
  ): void {
    this.primary.emitPaintFill(x, y, width, height, cell, selectable)
    this.secondary.emitPaintFill(x, y, width, height, cell, selectable)
  }

  emitFillBg(x: number, y: number, width: number, height: number, bg: Color): void {
    this.primary.emitFillBg(x, y, width, height, bg)
    this.secondary.emitFillBg(x, y, width, height, bg)
  }

  emitSetSelectable(
    x: number,
    y: number,
    width: number,
    height: number,
    selectable: boolean,
  ): void {
    this.primary.emitSetSelectable(x, y, width, height, selectable)
    this.secondary.emitSetSelectable(x, y, width, height, selectable)
  }

  emitRestyleRegion(x: number, y: number, width: number, height: number, style: Style): void {
    this.primary.emitRestyleRegion(x, y, width, height, style)
    this.secondary.emitRestyleRegion(x, y, width, height, style)
  }

  emitMergeAttrs(
    x: number,
    y: number,
    width: number,
    height: number,
    attrs: CellAttrs,
    underlineColor?: Color,
  ): void {
    this.primary.emitMergeAttrs(x, y, width, height, attrs, underlineColor)
    this.secondary.emitMergeAttrs(x, y, width, height, attrs, underlineColor)
  }

  emitFadeRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    amount: number,
    options: BackdropOptions,
  ): void {
    this.primary.emitFadeRegion(x, y, width, height, amount, options)
    this.secondary.emitFadeRegion(x, y, width, height, amount, options)
  }

  setRowMeta(
    row: number,
    meta: { softWrapped?: boolean; lastContentCol?: number; wrapJoinSpace?: boolean },
  ): void {
    this.primary.setRowMeta(row, meta)
    this.secondary.setRowMeta(row, meta)
  }

  setOutlineSnapshots(snapshots: ReadonlyArray<{ x: number; y: number; cell: CellPatch }>): void {
    this.primary.setOutlineSnapshots(snapshots)
    this.secondary.setOutlineSnapshots(snapshots)
  }
}

// ---------------------------------------------------------------------------
// Frame-shared sink factory
// ---------------------------------------------------------------------------

/**
 * The PlanSink that the current frame's BufferSink instances should also
 * record to (when SILVERY_RENDER_PLAN is enabled). Set by `withPlanCapture`
 * around a render-phase call; null at all other times.
 *
 * Module-level state because every renderer in render-phase / render-box /
 * render-text / decoration-phase constructs its own local sink. The
 * factory below reads this so all of them emit to the same plan.
 */
let _frameCapturePlanSink: PlanSink | null = null

/**
 * Run `fn` with frame-level plan capture enabled. Returns the plan
 * captured during `fn` along with whatever `fn` returned.
 *
 * Production wire path for SILVERY_RENDER_PLAN: ag.ts wraps the
 * `renderPhase()` call in `withPlanCapture(...)` and gets back both the
 * rendered buffer (already mutated by BufferSink-on-real-buffer) and the
 * matching `SectionedRenderPlan`. The plan can then be replayed onto a
 * fresh clone for parity verification, or used directly when buffer-read
 * elimination (Step 6) lets PlanSink stand alone.
 */
export function withPlanCapture<T>(
  width: number,
  height: number,
  fn: () => T,
): { result: T; plan: SectionedRenderPlan } {
  const captured = new PlanSink(width, height)
  const prev = _frameCapturePlanSink
  _frameCapturePlanSink = captured
  try {
    const result = fn()
    return { result, plan: captured.toPlan() }
  } finally {
    _frameCapturePlanSink = prev
  }
}

/**
 * Construct the right sink for a renderer call site. By default
 * (`SILVERY_RENDER_PLAN` not set), returns a plain `BufferSink(buffer)`.
 *
 * When inside a `withPlanCapture` scope, returns a `TeeSink` that fans
 * every emission to BOTH the BufferSink AND the frame-shared PlanSink.
 * This is how every local sink construction in render-phase /
 * render-box / render-text / decoration-phase contributes to a single
 * SectionedRenderPlan for the frame.
 */
export function createFrameSink(buffer: TerminalBuffer): RenderSink {
  const direct = new BufferSink(buffer)
  if (_frameCapturePlanSink === null) return direct
  return new TeeSink(direct, _frameCapturePlanSink)
}

/**
 * `RenderSink` implementation that builds a `SectionedRenderPlan` directly
 * — no heuristics, no backing buffer for reads (yet — see file header
 * REMAINING). Each emit method routes the op into the corresponding
 * section.
 *
 * This is the L4 substrate: ops land in their section by API call, not
 * by classification of post-hoc mutations. Wrong-order paint becomes
 * unrepresentable because a clear API call cannot land in `paintOps` —
 * it goes through `emitClearRect` which writes to `cleanupOps`.
 *
 * Limitation: the sink has no buffer to back reads. Renderers that
 * currently read from the buffer mid-frame (`getCellBg`, dirty row
 * checks, outline snapshot reads) will not work with `PlanSink`
 * directly. Phase 2 Step 4 audits and eliminates those reads. Until
 * then, `PlanSink` is for synthetic plans + tests; production routing
 * waits on Step 4.
 */
export class PlanSink implements RenderSink {
  readonly transferOps: TransferOp[] = []
  readonly cleanupOps: ClearOp[] = []
  readonly paintOps: PaintOp[] = []
  readonly overlayOps: OverlayOp[] = []
  readonly postStateOps: PostStateOp[] = []

  constructor(
    readonly width: number,
    readonly height: number,
  ) {}

  emitScrollRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    delta: number,
    clearCell?: CellPatch,
    selectable?: boolean,
  ): void {
    this.transferOps.push({
      kind: "scrollRegion",
      x,
      y,
      width,
      height,
      delta,
      clearCell: clearCell ? this.selectableCell(clearCell, selectable) : undefined,
      selectable,
    })
  }

  emitRestoreCell(
    x: number,
    y: number,
    cell: CellPatch,
    source?: TerminalBuffer,
    restoreStart?: number,
    sourceStart?: number,
    restoreWidth?: number,
  ): void {
    this.transferOps.push({
      kind: "restoreCell",
      x,
      y,
      cell: cloneCellPatch(cell),
      source,
      restoreStart,
      sourceStart,
      restoreWidth,
    })
  }

  emitClearRect(
    x: number,
    y: number,
    width: number,
    height: number,
    bg: Color,
    selectable?: boolean,
  ): void {
    this.cleanupOps.push({ kind: "clearRect", x, y, width, height, bg, selectable })
  }

  emitClearCells(
    x: number,
    y: number,
    width: number,
    height: number,
    cell: CellPatch,
    selectable?: boolean,
  ): void {
    this.cleanupOps.push({
      kind: "clearCells",
      x,
      y,
      width,
      height,
      cell: this.selectableCell(cell, selectable),
    })
  }

  emitSetCell(x: number, y: number, cell: CellPatch, selectable?: boolean): void {
    this.paintOps.push({ kind: "setCell", x, y, cell: this.selectableCell(cell, selectable) })
  }

  emitPaintFill(
    x: number,
    y: number,
    width: number,
    height: number,
    cell: CellPatch,
    selectable?: boolean,
  ): void {
    this.paintOps.push({
      kind: "paintFill",
      x,
      y,
      width,
      height,
      cell: this.selectableCell(cell, selectable),
    })
  }

  emitFillBg(x: number, y: number, width: number, height: number, bg: Color): void {
    this.paintOps.push({ kind: "fillBg", x, y, width, height, bg })
  }

  emitSetSelectable(
    x: number,
    y: number,
    width: number,
    height: number,
    selectable: boolean,
  ): void {
    this.paintOps.push({ kind: "setSelectable", x, y, width, height, selectable })
  }

  emitRestyleRegion(x: number, y: number, width: number, height: number, style: Style): void {
    this.paintOps.push({ kind: "restyleRegion", x, y, width, height, style: cloneStyle(style) })
  }

  emitMergeAttrs(
    x: number,
    y: number,
    width: number,
    height: number,
    attrs: CellAttrs,
    underlineColor?: Color,
  ): void {
    this.overlayOps.push({
      kind: "mergeAttrsInRect",
      x,
      y,
      width,
      height,
      attrs: { ...attrs },
      underlineColor,
    })
  }

  emitFadeRegion(
    x: number,
    y: number,
    width: number,
    height: number,
    amount: number,
    options: BackdropOptions,
  ): void {
    this.paintOps.push({
      kind: "fadeRegion",
      x,
      y,
      width,
      height,
      amount,
      options: cloneBackdropOptions(options),
    })
  }

  setRowMeta(
    row: number,
    meta: { softWrapped?: boolean; lastContentCol?: number; wrapJoinSpace?: boolean },
  ): void {
    this.postStateOps.push({ kind: "setRowMeta", row, ...meta })
  }

  setOutlineSnapshots(snapshots: ReadonlyArray<{ x: number; y: number; cell: CellPatch }>): void {
    this.postStateOps.push({
      kind: "setOutlineSnapshots",
      snapshots: snapshots.map((snapshot) => ({ ...snapshot, cell: cloneCell(snapshot.cell) })),
    })
  }

  private selectableCell(cell: CellPatch, selectable: boolean | undefined): SelectableCellPatch {
    const cloned = cloneCellPatch(cell)
    if (selectable !== undefined) cloned.selectable = selectable
    return cloned
  }

  /**
   * Snapshot the accumulated emissions as an immutable
   * `SectionedRenderPlan`. After calling this, further emissions on the
   * sink do not affect the returned plan.
   */
  toPlan(): SectionedRenderPlan {
    return {
      width: this.width,
      height: this.height,
      transferOps: this.transferOps.slice(),
      cleanupOps: this.cleanupOps.slice(),
      paintOps: this.paintOps.slice(),
      overlayOps: this.overlayOps.slice(),
      postStateOps: this.postStateOps.slice(),
    }
  }
}

function cloneBackdropOptions(options: BackdropOptions): BackdropOptions {
  const cloned: BackdropOptions = {}
  if (options.colorLevel !== undefined) cloned.colorLevel = options.colorLevel
  if (options.scrimColor !== undefined) cloned.scrimColor = options.scrimColor
  if (options.defaultBg !== undefined) cloned.defaultBg = options.defaultBg
  if (options.defaultFg !== undefined) cloned.defaultFg = options.defaultFg
  if (options.palette !== undefined) cloned.palette = options.palette.map((rgb) => ({ ...rgb }))
  if (options.kittyGraphics !== undefined) cloned.kittyGraphics = options.kittyGraphics
  return cloned
}
