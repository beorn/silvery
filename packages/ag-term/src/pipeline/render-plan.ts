/**
 * Render plan + commit (km-silvery.paint-clear-invariant, #12642).
 *
 * The render walk emits every write into a `SectionedRenderPlan` through the
 * frame's `PlanSink` (render-sink.ts); `commitSectionedPlan` applies it to
 * the frame buffer in structural order: transfer → cleanup → paint → overlay
 * → postState. A clear can never land after a paint, so wrong-order
 * sibling-stomp is unrepresentable. No renderer reads the buffer it writes,
 * so the walk paints nothing: the plan is the only output (#12642 removed the
 * Phase 1 recorder, the flat RenderOp list and the SILVERY_RENDER_PLAN
 * opt-out).
 *
 * Design doc: hub/silvery/design/render-plan-commit.md (in km workspace,
 * not bundled with vendor package).
 */

import type { CellAttrs, CellPatch, Color, Style } from "../buffer"
import { TerminalBuffer } from "../buffer"
import { buildRectPlan, realizeToBuffer, type BackdropOptions } from "./backdrop"

export type SelectableCellPatch = CellPatch

// ---------------------------------------------------------------------------
// Phase 2 Step 1: sectioned RenderPlan
// ---------------------------------------------------------------------------
//
// Per pro/Kimi review (2026-04-27), the structural fix is a plan SHAPE that
// separates stale-prev cleanup from final-frame paint. Wrong-order paint
// becomes unrepresentable when the commit step routes ops by SECTION, not
// by op kind:
//
//   transfer → cleanup → paint → overlay → postState
//
// The bucketed types below encode this at the type level: `ClearOp[]` and
// `PaintOp[]` are distinct types, so a renderer cannot put a clear into the
// paint bucket or vice versa — the type system rejects it. This is the L4
// quality target for km-silvery.paint-clear-invariant.
//
// Phase 2 Step 1 (this commit) lands the types + a classifier from flat
// `RenderOp[]` → `SectionedRenderPlan` + a `commitSectionedPlan` that
// applies in the structural order. The classifier uses heuristics that hold
// for the CURRENT renderer (every `buffer.fill` in the pipeline writes
// space chars and is therefore a clear). Phase 2 Step 2 introduces a
// `RenderSink` interface so renderers emit explicitly-classified ops
// instead of going through the heuristic — closes the residual ceremony in
// the classifier.

/**
 * A clear (destructive cleanup) op. Lives in `cleanupOps`. Removes stale
 * pixels from the prev-frame clone before any final-frame paint covers
 * them. The structural property is "all clears commit before any paints"
 * — the commit step enforces this by section ordering, regardless of the
 * order in which the renderer emitted them.
 */
export type ClearOp =
  | {
      kind: "clearRect"
      x: number
      y: number
      width: number
      height: number
      bg: Color
      selectable?: boolean
    }
  | {
      kind: "clearCells"
      x: number
      y: number
      width: number
      height: number
      cell: SelectableCellPatch
    }

/**
 * A paint (constructive content) op. Lives in `paintOps`. WITHIN this
 * section, plan-emission order preserves CSS paint order so later
 * siblings can legitimately cover earlier siblings' overflow text.
 */
export type PaintOp =
  | { kind: "setCell"; x: number; y: number; cell: SelectableCellPatch }
  | { kind: "fillBg"; x: number; y: number; width: number; height: number; bg: Color }
  | {
      kind: "setSelectable"
      x: number
      y: number
      width: number
      height: number
      selectable: boolean
    }
  | {
      kind: "paintFill"
      x: number
      y: number
      width: number
      height: number
      cell: SelectableCellPatch
    }
  | {
      kind: "restyleRegion"
      x: number
      y: number
      width: number
      height: number
      style: Style
    }
  | {
      kind: "fadeRegion"
      x: number
      y: number
      width: number
      height: number
      amount: number
      options: BackdropOptions
    }

/**
 * A transfer op. Lives in `transferOps`. Turns the prev-frame clone into
 * this frame's incremental baseline, so it runs FIRST — before any clear
 * or paint of this frame:
 *
 *   - `scrollRegion` shifts existing prev-frame pixels (scroll Tier 1
 *     buffer-shift) so subsequent paints into the shifted region land on
 *     the right cells.
 *   - `restoreCell` puts back a cell the previous frame's outline was
 *     drawn over (decoration-phase.ts `clearPreviousOutlines`). It undoes
 *     the previous frame's decoration, it does not paint this frame: as a
 *     paint it would replay AFTER this frame's clears and resurrect the
 *     stale cell wherever this frame cleared without repainting.
 */
export type TransferOp =
  | {
      kind: "scrollRegion"
      x: number
      y: number
      width: number
      height: number
      delta: number
      clearCell?: SelectableCellPatch
      selectable?: boolean
    }
  | {
      kind: "restoreCell"
      x: number
      y: number
      cell: SelectableCellPatch
      source?: TerminalBuffer
      restoreStart?: number
      sourceStart?: number
      restoreWidth?: number
    }

/**
 * An overlay op. Lives in `overlayOps`. Applied AFTER paint — Box attr
 * overlays (bold/underline/strikethrough) merge into existing cells, so
 * those cells must already be written.
 */
export type OverlayOp = {
  kind: "mergeAttrsInRect"
  x: number
  y: number
  width: number
  height: number
  attrs: CellAttrs
  underlineColor?: Color
}

/**
 * Buffer book-keeping that survives across frames or that must be in
 * place before any cell write within a row.
 *
 * Selectability is deliberately not post-state. It is encoded into every
 * clear/paint/transfer op that writes cells so sectioned replay stamps the
 * same SELECTABLE_FLAG bits as the direct BufferSink path.
 */
export type PostStateOp =
  | {
      kind: "setRowMeta"
      row: number
      softWrapped?: boolean
      lastContentCol?: number
      wrapJoinSpace?: boolean
    }
  | {
      // Outline snapshots — cells captured during the decoration pass so
      // the next frame can restore the under-cells before drawing the new
      // outlines (see decoration-phase.ts).
      //
      // Phase 2 Step 5 (paint-clear-l5-step5-outline-snapshots) hoisted
      // the authoritative storage off the buffer onto `RenderPostState`
      // (render-post-state.ts), owned by `createAg`. The op is preserved
      // in the plan-shape so PlanSink captures outline-snapshot intent
      // for parity tests; `applyPostState` treats it as a no-op (the
      // parity replay buffer is throwaway and the postState is owned
      // by the orchestrator).
      kind: "setOutlineSnapshots"
      snapshots: ReadonlyArray<{ x: number; y: number; cell: CellPatch }>
    }

/**
 * Sectioned RenderPlan — the L4 target for km-silvery.paint-clear-invariant.
 *
 * Each section is a typed list, so the type system rejects mixing kinds.
 * Commit applies sections in fixed order:
 *
 *   1. transferOps      — shift prev pixels (scroll Tier 1), restore cells
 *                         under the previous frame's outlines
 *   2. cleanupOps       — destructive clears (excess, overflow, viewport)
 *   3. paintOps         — final-frame content (bg fills, text, borders)
 *   4. overlayOps       — attr overlays (merge into existing cells)
 *   5. postStateOps     — row metadata
 *
 * Wrong-order sibling-stomp becomes unrepresentable: a `ClearOp` cannot
 * end up in `paintOps`. The plan-shape itself is the invariant.
 */
export interface SectionedRenderPlan {
  readonly width: number
  readonly height: number
  readonly transferOps: readonly TransferOp[]
  readonly cleanupOps: readonly ClearOp[]
  readonly paintOps: readonly PaintOp[]
  readonly overlayOps: readonly OverlayOp[]
  readonly postStateOps: readonly PostStateOp[]
}

/**
 * Apply a sectioned plan to a target buffer in structural order:
 * transfer → cleanup → paint → overlay → postState. Within each section,
 * ops apply in plan-emission order (which preserves CSS paint order for
 * paintOps: later sibling bg can legitimately cover earlier sibling
 * overflow text).
 *
 * This is the L4 commit path: wrong-order sibling-stomp is unrepresentable
 * by construction because a `ClearOp` cannot end up in `paintOps` — the
 * type system rejects it.
 */
export function commitSectionedPlan(target: TerminalBuffer, plan: SectionedRenderPlan): void {
  if (target.width !== plan.width || target.height !== plan.height) {
    throw new Error(
      `commitSectionedPlan: buffer dimensions ${target.width}x${target.height} ` +
        `do not match plan ${plan.width}x${plan.height}`,
    )
  }
  for (const op of plan.transferOps) applyTransfer(target, op)
  for (const op of plan.cleanupOps) applyClear(target, op)
  for (const op of plan.paintOps) applyPaint(target, op)
  for (const op of plan.overlayOps) applyOverlay(target, op)
  for (const op of plan.postStateOps) applyPostState(target, op)
}

function applyTransfer(buffer: TerminalBuffer, op: TransferOp): void {
  switch (op.kind) {
    case "scrollRegion":
      buffer.scrollRegion(
        op.x,
        op.y,
        op.width,
        op.height,
        op.delta,
        selectablePatch(op.clearCell ?? {}, op.selectable),
      )
      return
    case "restoreCell":
      if (op.source) {
        buffer.copyFrom(
          op.source,
          op.sourceStart ?? 0,
          0,
          op.restoreStart ?? op.x,
          op.y,
          op.restoreWidth ?? op.source.width,
          1,
        )
      } else buffer.setCell(op.x, op.y, op.cell)
      return
    default: {
      const exhaustive: never = op
      throw new Error(
        `applyTransfer: unhandled TransferOp kind ${JSON.stringify((exhaustive as { kind: unknown }).kind)}`,
      )
    }
  }
}

function applyClear(buffer: TerminalBuffer, op: ClearOp): void {
  if (op.kind === "clearRect") {
    buffer.fill(op.x, op.y, op.width, op.height, {
      char: " ",
      bg: op.bg,
      selectable: op.selectable,
    })
  } else {
    buffer.fill(op.x, op.y, op.width, op.height, op.cell)
  }
}

function applyPaint(buffer: TerminalBuffer, op: PaintOp): void {
  switch (op.kind) {
    case "setCell":
      buffer.setCell(op.x, op.y, op.cell)
      return
    case "fillBg":
      buffer.fillBg(op.x, op.y, op.width, op.height, op.bg)
      return
    case "setSelectable":
      buffer.setSelectableRegion(op.x, op.y, op.width, op.height, op.selectable)
      return
    case "paintFill":
      buffer.fill(op.x, op.y, op.width, op.height, op.cell)
      return
    case "restyleRegion":
      buffer.restyleRegion(op.x, op.y, op.width, op.height, op.style)
      return
    case "fadeRegion": {
      const plan = buildRectPlan(
        [{ x: op.x, y: op.y, width: op.width, height: op.height }],
        op.amount,
        op.options,
      )
      realizeToBuffer(plan, buffer)
      return
    }
    default: {
      const exhaustive: never = op
      throw new Error(
        `applyPaint: unhandled PaintOp kind ${JSON.stringify((exhaustive as { kind: unknown }).kind)}`,
      )
    }
  }
}

function applyOverlay(buffer: TerminalBuffer, op: OverlayOp): void {
  buffer.mergeAttrsInRect(op.x, op.y, op.width, op.height, op.attrs, op.underlineColor)
}

function applyPostState(buffer: TerminalBuffer, op: PostStateOp): void {
  switch (op.kind) {
    case "setRowMeta": {
      const meta: { softWrapped?: boolean; lastContentCol?: number; wrapJoinSpace?: boolean } = {}
      if (op.softWrapped !== undefined) meta.softWrapped = op.softWrapped
      if (op.lastContentCol !== undefined) meta.lastContentCol = op.lastContentCol
      if (op.wrapJoinSpace !== undefined) meta.wrapJoinSpace = op.wrapJoinSpace
      buffer.setRowMeta(op.row, meta)
      return
    }
    case "setOutlineSnapshots":
      // Phase 2 Step 5 of paint-clear-invariant L5: outline snapshots no
      // longer live on `TerminalBuffer`. The authoritative carrier is
      // `RenderPostState` (see render-post-state.ts), owned by `createAg`
      // and written directly by `renderDecorationPass`. The sectioned
      // plan still captures `setOutlineSnapshots` ops in `postStateOps`
      // for parity tests (the captured plan must include every emission)
      // but the parity replay buffer is throwaway, so applying the op
      // here is a no-op. If a future test wants to inspect snapshot ops
      // from a plan, iterate `plan.postStateOps` directly.
      return
    default: {
      const exhaustive: never = op
      throw new Error(
        `applyPostState: unhandled PostStateOp kind ${JSON.stringify((exhaustive as { kind: unknown }).kind)}`,
      )
    }
  }
}

function selectablePatch(
  cell: SelectableCellPatch,
  selectable: boolean | undefined,
): SelectableCellPatch {
  return selectable === undefined ? cell : { ...cell, selectable }
}
