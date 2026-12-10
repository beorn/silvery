import { hyperlinkUri } from "@silvery/ansi"
/**
 * Phase 3: Render Phase
 *
 * Render all nodes to a terminal buffer.
 *
 * This module orchestrates the rendering process by traversing the node tree
 * and delegating to specialized rendering functions for boxes and text.
 *
 * Layout (top-down):
 *   renderPhase → renderNodeToBuffer → buildCascadeInputs + computeCascade (oracle)
 *                                     → traceRenderDecision (diagnostics)
 *                                     → executeRegionClearing
 *                                     → renderOwnContent
 *                                     → renderScrollContainerChildren / renderNormalChildren
 *   Helpers: clearDirtyFlags, hasChildPositionChanged, computeChildClipBounds
 *   Region clearing: clearNodeRegion, clearExcessArea
 */

import { createLogger } from "loggily"
import type { Color } from "../buffer"
import { TerminalBuffer } from "../buffer"
import type { BoxProps, AgNode, Rect, TextProps } from "@silvery/ag/types"
import {
  getBorderSize,
  getPadding,
  computeChildClipBounds,
  childPaintOffset,
  childPaintClip,
  childClipAxes,
  scrollChildClip,
  paintChildStates,
  projectPaintRect,
  intersectPaintRect,
  unionPaintRects,
  paintRectsIntersect,
  excessClearRects,
  hasExcessClearRetreat,
} from "./helpers"
import { renderBox, renderScrollIndicators, getEffectiveBg } from "./render-box"
import { borderLineIndicatorRetired } from "./overflow-indicator"
import { renderIsland, renderViewport } from "./render-viewport"
import { clearPreviousOutlines, renderDecorationPass } from "./decoration-phase"
import { parseColor } from "./render-helpers"
import { clearBgConflictWarnings, renderText, setBgConflictMode } from "./render-text"
import { collectPlainText } from "./collect-text"
import { createFrameSink, type RenderSink } from "./render-sink"
import {
  popRenderingNode,
  pushRenderingNode,
  resetBorderedRectClipCache,
} from "../strict-bordered-rect.js"
import { type RenderPostState, createRenderPostState } from "./render-post-state"
import { pushContextTheme, popContextTheme } from "./state"
import type { Theme } from "@silvery/ansi"
// cascade-predicates is the imperative oracle — used for STRICT verification
// and as the fallback when SILVERY_REACTIVE=0 (bench only).
import { computeCascade, mayClearOwnRegion } from "./cascade-predicates"
import {
  isCurrentEpoch,
  isAnyDirty,
  INITIAL_EPOCH,
  advanceRenderEpoch,
  isDirty,
  markDirty,
  CONTENT_BIT,
  STYLE_PROPS_BIT,
  BG_BIT,
  CHILDREN_BIT,
  SUBTREE_BIT,
  ABS_CHILD_BIT,
  DESC_OVERFLOW_BIT,
} from "@silvery/ag/epoch"
import type { CascadeOutputs } from "./cascade-predicates"
import type {
  ClipBounds,
  RenderPhaseStats,
  NodeRenderState,
  NodeTraceEntry,
  PipelineContext,
} from "./types"
import {
  getReactiveState,
  syncToSignals,
  readReactiveCascade,
  assertReactiveMatchesOracle,
} from "./reactive-node"
import { isStrictEnabled } from "../strict-mode"

const contentLog = createLogger("silvery:content")
const traceLog = createLogger("silvery:content:trace")
const cellLog = createLogger("silvery:content:cell")

type PaintState = ReturnType<typeof paintChildStates>[number]
type PaintMemoEntry = {
  state: PaintState
  children?: PaintState[]
  paintOrder?: number[]
  extent?: Rect | null
}
type RenderPassState = RenderPostState & {
  paintMemo: Map<AgNode, PaintMemoEntry>
  detectorCounts: { prewalkExtentDerivations: number; prewalkRectChecks: number }
  prewalkActive: boolean
}

/** The same ancestor supplies the writer's clear color and its horizontal bound. */
function inheritedBgSource(node: AgNode): { color: string; ancestorRect: Rect } | null {
  if (!node.boxRect) return null
  const props = node.props as BoxProps
  const effectiveBg = getEffectiveBg(props)
  const theme = props.theme as Theme | undefined
  if (effectiveBg) return { color: effectiveBg, ancestorRect: node.boxRect }
  if (theme) return { color: theme.bg, ancestorRect: node.boxRect }
  return null
}

/** Structural link inputs join the existing text signature; reads never mint trust. */
function textHyperlinkSignature(node: AgNode): string {
  const href = (node.props as TextProps).internal_hyperlink
  const own =
    href === undefined
      ? ""
      : JSON.stringify([typeof href, typeof href === "string" ? href : hyperlinkUri(href)])
  return own + "[" + node.children.map(textHyperlinkSignature).join(",") + "]"
}

/**
 * Render all nodes to a terminal buffer.
 *
 * @param root The root SilveryNode
 * @param prevBuffer Previous buffer for incremental rendering (optional)
 * @param ctx Pipeline context (instrumentation, measurer)
 * @param postState Cross-frame post-state carrier (outline snapshots, etc.).
 *   Owned by `createAg`; passed in here rather than read from the buffer so
 *   the decoration phase can run against either a BufferSink-mutated buffer
 *   or a PlanSink-committed buffer (Phase 2 Step 5 of paint-clear-invariant L5).
 *   When omitted (legacy callers), a fresh empty post-state is used per call —
 *   correct for fresh renders, but means outline cleanup is lost across frames
 *   if the caller doesn't hold the post-state externally.
 * @returns A TerminalBuffer with the rendered content
 */
export function renderPhase(
  root: AgNode,
  prevBuffer?: TerminalBuffer | null,
  ctx?: PipelineContext,
  postState: RenderPostState = createRenderPostState(),
  opts?: {
    fresh?: boolean
    /**
     * #12642: the caller runs `renderDecorationPass` itself, on the buffer it
     * commits the render plan to, so outline snapshots read finished cells
     * instead of the walk buffer.
     */
    deferDecoration?: boolean
  },
): TerminalBuffer {
  const layout = root.boxRect
  if (!layout) {
    throw new Error("renderPhase called before layout phase")
  }

  const instr = resolveInstrumentation(ctx)

  // Clone prevBuffer if same dimensions, else create fresh
  const hasPrevBuffer =
    prevBuffer && prevBuffer.width === layout.width && prevBuffer.height === layout.height

  // No-op frame skip: if nothing changed since last render and we have a valid
  // prev buffer, return it unchanged. Saves buffer clone + tree walk + epoch advance.
  //
  // Currently doesn't fire with React (createElement always produces new children
  // array → commitUpdate sets CHILDREN_BIT on root). Will fire with:
  // - Signal-driven updates (v1.5) that bypass React
  // - Timer-driven re-renders where nothing changed
  // - Scheduler polling without React pending work
  if (hasPrevBuffer && !isAnyDirty(root) && !isCurrentEpoch(root, root.layoutChangedThisFrame)) {
    if (instr.enabled) instr.stats._noopSkip = 1
    if (!opts?.fresh) {
      advanceRenderEpoch(root)
    }
    return prevBuffer
  }

  // Attach only for this pass; finally releases node references on return/throw.
  const passState: RenderPassState = Object.assign(postState, {
    paintMemo: new Map<AgNode, PaintMemoEntry>(),
    detectorCounts: { prewalkExtentDerivations: 0, prewalkRectChecks: 0 },
    prewalkActive: true,
  })
  try {
    if (hasPrevBuffer && !opts?.fresh) {
      prepareExcessRepaint(
        root,
        { scrollOffset: 0, clipBounds: undefined, pass: 0, order: 0 },
        passState,
        [],
      )
    }
    passState.prewalkActive = false

    if (instr.enabled) {
      instr.stats._prevBufferNull = prevBuffer == null ? 1 : 0
      instr.stats._prevBufferDimMismatch = prevBuffer && !hasPrevBuffer ? 1 : 0
      instr.stats._hasPrevBuffer = hasPrevBuffer ? 1 : 0
      instr.stats._layoutW = layout.width
      instr.stats._layoutH = layout.height
      instr.stats._prevW = prevBuffer?.width ?? 0
      instr.stats._prevH = prevBuffer?.height ?? 0
    }

    const t0 = instr.enabled ? performance.now() : 0
    const buffer = hasPrevBuffer
      ? prevBuffer.clone()
      : new TerminalBuffer(layout.width, layout.height)
    const tClone = instr.enabled ? performance.now() - t0 : 0

    // Single frame-shared RenderSink. Smell #2 from the 2026-04-27 dual-pro
    // review (Kimi K2.6 winner): every helper used to call createFrameSink(buffer)
    // ad hoc, fabricating up to 7 sinks per frame. With BufferSink that was
    // behaviorally idempotent because all sinks point-mutate the same buffer.
    // With PlanSink (Step 3, paint-clear-l5-final), independent sinks would
    // build 7 fragmented plans. Threading ONE sink through the tree walk makes
    // PlanSink-authoritative a signature change rather than a multi-site refactor.
    const frameSink: RenderSink = createFrameSink(buffer)

    // Default selection state is semantic, not a blanket paint mode: root
    // userSelect defaults to "text", but only text-rendering operations stamp
    // SELECTABLE_FLAG. Box backgrounds, padding, and cleanup writes stay
    // structural and non-selectable.

    // Restore cells under previous-frame outlines BEFORE content rendering.
    // Outlines draw OUTSIDE their owning node into the parent's pixel space,
    // so they don't fit the per-node cascade. We treat them as a separate
    // decoration pass: clear prev positions here, redraw new positions after
    // the content phase below. The snapshots live on the `postState` carrier
    // (Phase 2 Step 5 of paint-clear-invariant L5) — they no longer travel
    // with the cloned buffer. No-op when the carrier holds an empty list
    // (fresh render, or no outlines on the previous frame).
    //
    // Only a clone of the previous frame holds the previous outline. When the
    // frame size changed the buffer starts blank, and restoring would write last
    // frame's under-cells onto it as stale content no clear removes — the walk
    // assumes a blank buffer. `renderDecorationPass` replaces the snapshots below.
    if (hasPrevBuffer) clearPreviousOutlines(buffer, postState)

    const t1 = instr.enabled ? performance.now() : 0
    renderNodeToBuffer(
      root,
      buffer,
      frameSink,
      {
        scrollOffset: 0,
        clipBounds: undefined,
        hasPrevBuffer: !!hasPrevBuffer,
        ancestorCleared: false,
        bufferIsCloned: !!hasPrevBuffer,
        ancestorLayoutChanged: false,
        inheritedBg: { color: null, ancestorRect: null },
        inheritedFg: null,
        selectableMode: true,
        fresh: !!opts?.fresh,
      },
      ctx,
      passState,
    )
    const tRender = instr.enabled ? performance.now() - t1 : 0

    // Decoration phase: draw outlines AFTER content rendering. Walks the full
    // tree (O(N)) independent of dirty flags — outlines are idempotent per
    // frame and cheap to redraw (~5000 cells at worst). Populates fresh
    // snapshots on the `postState` carrier for the next frame's
    // `clearPreviousOutlines` (Phase 2 Step 5 — snapshots no longer live on
    // the buffer).
    if (!opts?.deferDecoration) renderDecorationPass(buffer, root, postState, ctx)

    if (instr.enabled) {
      Object.assign(instr.stats, passState.detectorCounts)
      emitRenderPhaseStats(instr.stats, instr.nodeTrace, instr.nodeTraceEnabled, tClone, tRender)
    }

    // Sync prevLayout after render phase to prevent staleness on subsequent frames.
    // Skip when no layout changed this frame (cursor move, style-only changes).
    // The layout phase sets layoutChangedThisFrame on affected nodes; if root's
    // subtree has any, we need the full sync. If not, prevLayout is already correct.
    if (!opts?.fresh) {
      const anyLayoutChanged =
        isCurrentEpoch(root, root.layoutChangedThisFrame) || isDirty(root, SUBTREE_BIT)
      syncPrevLayout(root, anyLayoutChanged || !hasPrevBuffer)
      advanceRenderEpoch(root)
    }

    return buffer
  } finally {
    passState.paintMemo.clear()
    if (
      !Reflect.deleteProperty(postState, "paintMemo") ||
      !Reflect.deleteProperty(postState, "detectorCounts") ||
      !Reflect.deleteProperty(postState, "prewalkActive")
    ) {
      throw new Error("Cannot release rendering pass paint memo")
    }
  }
}

/**
 * Sync prevLayout to boxRect for all nodes in the tree.
 *
 * Called at the end of each renderPhase pass. This prevents:
 * 1. The O(N) staleness bug where prevLayout drifts from boxRect
 *    causing !rectEqual to always be true on subsequent frames.
 * 2. Stale old-bounds references in clearExcessArea on doRender iteration 2+.
 * 3. Asymmetry between incremental and fresh renders — doFreshRender's layout
 *    phase syncs prevLayout before content, so without this, the real render
 *    has null/stale prevLayout while fresh has synced prevLayout, causing
 *    different cascade behavior (layoutChanged true vs false).
 */
/**
 * Sync prevLayout = boxRect for nodes whose layout changed.
 *
 * Previously walked ALL nodes O(N) every frame. Now only visits nodes
 * with layoutChangedThisFrame (set by propagateLayout in layout phase).
 * Falls back to full walk when layout phase ran (dimensions changed or
 * Flexily isDirty) since any node may have moved.
 *
 * For cursor move (no layout change): O(1) — no nodes to sync.
 * For resize: O(N) — all nodes may have moved (same as before).
 */
function syncPrevLayout(root: AgNode, layoutPhaseRan: boolean): void {
  // When layout phase ran, any node could have moved — full walk needed.
  // When layout was skipped (cursor move, style-only), no rects changed.
  if (!layoutPhaseRan) return

  const stack: AgNode[] = [root]
  while (stack.length > 0) {
    const node = stack.pop()
    if (!node) {
      throw new Error("Layout history traversal stack: expected a node while the stack is nonempty")
    }
    node.prevLayout = node.boxRect
    const children = node.children
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]
      if (!child) {
        throw new Error(
          `Layout history child at index ${i}: expected a node within the children array`,
        )
      }
      stack.push(child)
    }
  }
}

/** Check if an env var is truthy (treats "0" and "false" as disabled). */
function envTruthy(val: string | undefined): boolean {
  return !!val && val !== "0" && val !== "false"
}

/** Instrumentation enabled when render diagnostics need render-phase stats. */
const _instrumentEnabled =
  typeof process !== "undefined" &&
  (isStrictEnabled("incremental", 1) || envTruthy(process.env?.SILVERY_INSTRUMENT))

/** Mutable stats counters — reset after each renderPhase call */
const _renderPhaseStats: RenderPhaseStats = {
  nodesVisited: 0,
  nodesRendered: 0,
  nodesSkipped: 0,
  textNodes: 0,
  boxNodes: 0,
  clearOps: 0,
  textRestyleFastPath: 0,
  noPrevBuffer: 0,
  flagContentDirty: 0,
  flagStylePropsDirty: 0,
  flagLayoutChanged: 0,
  flagSubtreeDirty: 0,
  flagChildrenDirty: 0,
  flagChildPositionChanged: 0,
  flagAncestorLayoutChanged: 0,
  scrollContainerCount: 0,
  scrollViewportCleared: 0,
  scrollClearReason: "",
  normalChildrenRepaint: 0,
  normalRepaintReason: "",
  siblingOverlapForced: 0,
  cascadeMinDepth: 999,
  cascadeNodes: "",
  _noopSkip: 0,
  _prevBufferNull: 0,
  _prevBufferDimMismatch: 0,
  _hasPrevBuffer: 0,
  _layoutW: 0,
  _layoutH: 0,
  _prevW: 0,
  _prevH: 0,
  _callCount: 0,
}

let _renderPhaseCallCount = 0

/**
 * Per-text-node text, wrap and hyperlink signature, keyed weakly so
 * unmounted nodes are GC'd. Drives the style-only restyle fast path: when the
 * current text, wrap and link inputs equal the stored ones (and layout is unchanged), the
 * cloned buffer's chars are correct, so a per-segment restyle is sound. Dirty
 * bits can't be used here — the reconciler re-dirties virtual text children on
 * a parent style change even when the text is byte-identical.
 */
const _textContentSigs = new WeakMap<
  AgNode,
  { text: string; wrap: TextProps["wrap"]; hyperlinks: string }
>()

/** Module-level node trace (fallback when ctx.nodeTrace is not provided) */
const _nodeTrace: NodeTraceEntry[] = []
const _nodeTraceEnabled = typeof process !== "undefined" && isStrictEnabled("incremental", 1)

/**
 * Reactive cascade: alien-signals computeds drive rendering (production path).
 * SILVERY_REACTIVE=0: fall back to imperative computeCascade() (bench only).
 * SILVERY_STRICT=1: oracle verifies reactive output matches imperative.
 */
let _reactiveEnabled = typeof process === "undefined" || process.env?.SILVERY_REACTIVE !== "0"
let _reactiveVerifyEnabled =
  _reactiveEnabled && typeof process !== "undefined" && isStrictEnabled("incremental", 1)

/** Toggle reactive cascade mode at runtime (for three-way bench). */
export function setReactiveEnabled(enabled: boolean): void {
  _reactiveEnabled = enabled
  _reactiveVerifyEnabled =
    enabled && typeof process !== "undefined" && isStrictEnabled("incremental", 1)
}

// ============================================================================
// Instrumentation Helpers
// ============================================================================

/** Resolved instrumentation state — avoids repeating ctx ?? module fallbacks. */
interface InstrumentState {
  readonly enabled: boolean
  readonly stats: RenderPhaseStats
  readonly nodeTrace: NodeTraceEntry[]
  readonly nodeTraceEnabled: boolean
}

/** Resolve instrumentation from PipelineContext or module-level defaults. */
function resolveInstrumentation(ctx?: PipelineContext): InstrumentState {
  return {
    enabled: ctx?.instrumentEnabled ?? _instrumentEnabled,
    stats: ctx?.stats ?? _renderPhaseStats,
    nodeTrace: ctx?.nodeTrace ?? _nodeTrace,
    nodeTraceEnabled: ctx?.nodeTraceEnabled ?? _nodeTraceEnabled,
  }
}

/** Cell debug state — read once from globalThis per function scope. */
type CellDebug = { x: number; y: number; log: string[] }

/** Read the cell debug target (set by SILVERY_CELL_DEBUG env var). */
function getCellDebug(): CellDebug | undefined {
  return (globalThis as { __silvery_cell_debug?: CellDebug }).__silvery_cell_debug
}

/** Check if a rect covers the cell debug target point. */
function cellCoversPoint(
  cellDbg: CellDebug,
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  return x <= cellDbg.x && x + width > cellDbg.x && y <= cellDbg.y && y + height > cellDbg.y
}

/** DIAG: compute node depth in tree */
function _getNodeDepth(node: AgNode): number {
  let depth = 0
  let n: AgNode | null = node.parent
  while (n) {
    depth++
    n = n.parent
  }
  return depth
}

/** Begin one logical render, retaining all of its convergence and STRICT passes. */
export function beginRenderPhaseDiagnostics(): void {
  const diagnostics = globalThis as Record<string, unknown>
  diagnostics.__silvery_content_all = undefined
  diagnostics.__silvery_node_trace = undefined
}

/**
 * Emit render-phase stats to globalThis + loggily, then reset counters.
 * Called at end of renderPhase when instrumentation is active.
 */
function emitRenderPhaseStats(
  stats: RenderPhaseStats,
  nodeTrace: NodeTraceEntry[],
  nodeTraceEnabled: boolean,
  tClone: number,
  tRender: number,
): void {
  _renderPhaseCallCount++
  stats._callCount = _renderPhaseCallCount
  const snap = {
    clone: tClone,
    render: tRender,
    ...globalThis.structuredClone(stats),
  }
  // Retain globalThis for programmatic consumers (STRICT diagnostics, perf profiling)
  const diagnostics = globalThis as {
    __silvery_content_detail?: typeof snap
    __silvery_content_all?: (typeof snap)[]
    __silvery_node_trace?: NodeTraceEntry[][]
  }
  diagnostics.__silvery_content_detail = snap
  const arr = (diagnostics.__silvery_content_all ??= [])
  arr.push(snap)
  // Route human-readable output through loggily
  contentLog.debug?.(
    `frame ${snap._callCount}: ${snap.nodesRendered}/${snap.nodesVisited} rendered, ${snap.nodesSkipped} skipped (${tClone.toFixed(1)}ms clone, ${tRender.toFixed(1)}ms render)`,
  )
  const resettableStats: Record<keyof RenderPhaseStats, number | string> = stats
  for (const key of Object.keys(stats) as (keyof RenderPhaseStats)[]) {
    resettableStats[key] = 0
  }
  stats.cascadeMinDepth = 999
  stats.cascadeNodes = ""
  stats.scrollClearReason = ""
  stats.normalRepaintReason = ""

  // Export node trace for SILVERY_STRICT diagnosis
  if (nodeTraceEnabled && nodeTrace.length > 0) {
    const traceArr = (diagnostics.__silvery_node_trace ??= [])
    traceArr.push([...nodeTrace])
    traceLog.debug?.(`${nodeTrace.length} nodes traced`)
    nodeTrace.length = 0
  }
}

// Re-export for consumers who need to clear bg conflict warnings
export { clearBgConflictWarnings, setBgConflictMode }

// ============================================================================
// Core Rendering
// ============================================================================

/**
 * Render a single node to the buffer.
 *
 * `sink` is the frame-shared RenderSink threaded from `renderPhase`. All
 * post-state writes (selectableMode), cleanup ops (executeRegionClearing),
 * paint ops (renderOwnContent inner sinks), and overlay ops
 * (applyBoxAttrOverlay) route through this single sink. See Smell #2 from
 * the 2026-04-27 dual-pro review for the rationale.
 */
function renderNodeToBuffer(
  node: AgNode,
  buffer: TerminalBuffer,
  sink: RenderSink,
  nodeState: NodeRenderState,
  ctx?: PipelineContext,
  passState?: RenderPassState,
): void {
  const {
    scrollOffset,
    clipBounds,
    hasPrevBuffer,
    ancestorCleared,
    bufferIsCloned,
    ancestorLayoutChanged = false,
  } = nodeState
  const instr = resolveInstrumentation(ctx)
  if (instr.enabled) instr.stats.nodesVisited++
  const layout = node.boxRect
  if (!layout) return

  // Skip nodes without Yoga (raw text and virtual text nodes)
  // Their content is rendered by their parent silvery-text via collectTextContent()
  if (!node.layoutNode) {
    if (!nodeState.fresh) {
      clearVirtualTextFlags(node)
    }
    return
  }

  // Skip hidden nodes (Suspense support)
  if (node.hidden) {
    if (!nodeState.fresh) {
      clearDirtyFlags(node)
    }
    return
  }

  const props = node.props as BoxProps & TextProps

  // Skip display="none" nodes
  if (props.display === "none") {
    if (!nodeState.fresh) {
      clearDirtyFlags(node)
    }
    return
  }

  // Skip nodes entirely off-screen (viewport clipping).
  // IMPORTANT: Don't clear dirty flags on off-screen nodes — they need their
  // flags intact so they render correctly when scrolled into view.
  const screenY = layout.y - scrollOffset
  if (screenY >= buffer.height || screenY + layout.height <= 0) {
    return
  }

  // FAST PATH: Skip entire subtree if unchanged and we have a previous buffer.
  // layoutChanged uses layoutChangedThisFrame (symmetric between incremental/fresh).
  const layoutChanged = isCurrentEpoch(node, node.layoutChangedThisFrame)
  const childPositionChanged = !!(hasPrevBuffer && !layoutChanged && hasChildPositionChanged(node))
  const scrollOffsetChanged = !!(
    node.scrollState && node.scrollState.offset !== node.scrollState.prevOffset
  )

  const canSkipEntireSubtree =
    hasPrevBuffer &&
    !isDirty(node, CONTENT_BIT) &&
    !isDirty(node, STYLE_PROPS_BIT) &&
    !layoutChanged &&
    !isDirty(node, SUBTREE_BIT) &&
    !isDirty(node, CHILDREN_BIT) &&
    !childPositionChanged &&
    !ancestorLayoutChanged &&
    !scrollOffsetChanged

  // Diagnostics: node ID, cell debug, node trace
  const _nodeId = instr.enabled ? ((props.id as string | undefined) ?? "") : ""
  const _traceThis = instr.enabled && instr.nodeTraceEnabled && _nodeId
  const _cellDbg = getCellDebug()
  const _coversCellNow =
    _cellDbg && cellCoversPoint(_cellDbg, layout.x, screenY, layout.width, layout.height)
  const _coversCellPrev =
    _cellDbg &&
    node.prevLayout &&
    cellCoversPoint(
      _cellDbg,
      node.prevLayout.x,
      node.prevLayout.y - scrollOffset,
      node.prevLayout.width,
      node.prevLayout.height,
    )

  if (canSkipEntireSubtree) {
    if (_cellDbg && (_coversCellNow || _coversCellPrev)) {
      const id = (props.id as string) ?? node.type
      const depth = _getNodeDepth(node)
      const prev = node.prevLayout
      const msg =
        `SKIP ${id}@${depth} rect=${layout.x},${screenY} ${layout.width}x${layout.height}` +
        ` prev=${prev ? `${prev.x},${prev.y - scrollOffset} ${prev.width}x${prev.height}` : "null"}` +
        ` coversNow=${_coversCellNow} coversPrev=${_coversCellPrev}`
      _cellDbg.log.push(msg)
      cellLog.debug?.(msg)
    }
    if (instr.enabled) {
      instr.stats.nodesSkipped++
      if (_traceThis) {
        instr.nodeTrace.push({
          id: _nodeId,
          type: node.type,
          depth: _getNodeDepth(node),
          rect: `${layout.x},${layout.y} ${layout.width}x${layout.height}`,
          prevLayout: node.prevLayout
            ? `${node.prevLayout.x},${node.prevLayout.y} ${node.prevLayout.width}x${node.prevLayout.height}`
            : "null",
          hasPrev: hasPrevBuffer,
          ancestorCleared,
          flags: "",
          decision: "SKIPPED",
          layoutChanged,
        })
      }
    }
    if (!nodeState.fresh) {
      clearDirtyFlags(node)
    }
    return
  }
  if (instr.enabled) {
    instr.stats.nodesRendered++
    if (!hasPrevBuffer) instr.stats.noPrevBuffer++
    if (isDirty(node, CONTENT_BIT)) instr.stats.flagContentDirty++
    if (isDirty(node, STYLE_PROPS_BIT)) instr.stats.flagStylePropsDirty++
    if (layoutChanged) instr.stats.flagLayoutChanged++
    if (isDirty(node, SUBTREE_BIT)) instr.stats.flagSubtreeDirty++
    if (isDirty(node, CHILDREN_BIT)) instr.stats.flagChildrenDirty++
    if (childPositionChanged) instr.stats.flagChildPositionChanged++
    if (ancestorLayoutChanged) instr.stats.flagAncestorLayoutChanged++
  }

  // Resolve userSelect for SELECTABLE_FLAG stamping.
  // Smell #1 from the 2026-04-27 dual-pro review (Kimi K2.6 winner): keep this
  // block AFTER all early-return paths so the single try/finally below is the
  // only restoration site. Adding a future early-return above (before try) no
  // longer requires manual restore plumbing.
  // Selectability remains threaded through nodeState so children don't need
  // buffer reads; the sink handles translating mode changes into direct buffer
  // mutation or per-op plan metadata.
  const prevSelectableMode = nodeState.selectableMode
  const userSelect = props.userSelect
  let currentSelectableMode = prevSelectableMode
  if (userSelect === "none") {
    currentSelectableMode = false
  } else if (userSelect === "text" || userSelect === "contain") {
    currentSelectableMode = true
  }
  const currentNodeState: NodeRenderState =
    currentSelectableMode === prevSelectableMode
      ? nodeState
      : { ...nodeState, selectableMode: currentSelectableMode }

  // Push per-subtree theme override (if this Box has a theme prop).
  // Placed after all early returns and fast-path skip — only active during
  // actual rendering. Popped at the end of this function after all child passes.
  const nodeTheme = (props as BoxProps).theme as Theme | undefined
  if (nodeTheme) {
    pushContextTheme(nodeTheme)
  }
  try {
    // Check if this is a scrollable container
    const isScrollContainer = props.overflow === "scroll" && node.scrollState

    // Build tree-dependent cascade inputs (child traversal).
    const { absoluteChildMutated, descendantOverflowChanged } = buildCascadeInputs(
      node,
      hasPrevBuffer,
    )

    // Cascade computation: reactive (alien-signals) is the production path.
    // SILVERY_REACTIVE=0 falls back to imperative computeCascade (bench only).
    const cascadeInputs = {
      hasPrevBuffer,
      contentDirty: isDirty(node, CONTENT_BIT),
      stylePropsDirty: isDirty(node, STYLE_PROPS_BIT),
      layoutChanged,
      subtreeDirty: isDirty(node, SUBTREE_BIT),
      childrenDirty: isDirty(node, CHILDREN_BIT),
      childPositionChanged,
      ancestorLayoutChanged,
      ancestorCleared,
      bgDirty: isDirty(node, BG_BIT),
      isTextNode: node.type === "silvery-text",
      hasBgColor: !!getEffectiveBg(props),
      absoluteChildMutated,
      descendantOverflowChanged,
    }
    let cascade: CascadeOutputs
    if (_reactiveEnabled) {
      const reactiveState = getReactiveState(node)
      syncToSignals(reactiveState, node, {
        hasPrevBuffer,
        layoutChanged,
        childPositionChanged,
        ancestorLayoutChanged,
        ancestorCleared,
        absoluteChildMutated,
        descendantOverflowChanged,
        hasBgColor: cascadeInputs.hasBgColor,
      })
      cascade = readReactiveCascade(reactiveState)

      // STRICT: verify reactive matches imperative oracle.
      if (_reactiveVerifyEnabled) {
        assertReactiveMatchesOracle(
          reactiveState,
          computeCascade(cascadeInputs),
          (props.id as string) ?? node.type,
        )
      }
    } else {
      cascade = computeCascade(cascadeInputs)
    }

    // Preserving bg fill safety check: fillBg updates ALL cells in the region,
    // which would incorrectly overwrite children with their own explicit
    // backgroundColor.
    // Fall back to the full path when any descendant has its own bg.
    if (cascade.bgOnlyChange && hasDescendantWithBg(node)) {
      const childrenNeedFreshRender =
        (hasPrevBuffer || ancestorCleared) &&
        (cascade.contentAreaAffected || cascade.bgRefillNeeded)
      cascade = {
        ...cascade,
        bgOnlyChange: false,
        bgFillPreservesCells: false,
        childrenNeedFreshRender,
      }
    }

    // Box attr-overlay safety: when stylePropsDirty on a silvery-box and the
    // overlay is either PRESENT NOW or WAS present last frame, the cloned
    // buffer may carry stale merged attrs. mergeAttrsInRect is OR-combining —
    // it cannot clear bits on its own. Force contentAreaAffected so the region
    // is cleared, children re-render fresh, and the merge applies the correct
    // new attrs (which may be "none").
    //
    // `node.hadBoxAttrOverlay` is set at the end of applyBoxAttrOverlay when
    // the Box had ANY overlay attr, so the next frame's stylePropsDirty knows
    // the prev frame baked attrs into its cells.
    //
    // Gated to stylePropsDirty to avoid unnecessary cascades. Boxes that
    // never had overlay (both current and prev frame) stay on the fast path.
    if (
      node.type === "silvery-box" &&
      isDirty(node, STYLE_PROPS_BIT) &&
      (mayHaveBoxAttrOverlay(props as BoxProps) || node.hadBoxAttrOverlay)
    ) {
      const contentRegionCleared = (hasPrevBuffer || ancestorCleared) && !getEffectiveBg(props)
      const childrenNeedFreshRender = hasPrevBuffer || ancestorCleared
      cascade = {
        ...cascade,
        contentAreaAffected: true,
        bgOnlyChange: false,
        contentRegionCleared,
        childrenNeedFreshRender,
      }
    }

    // NOTE: subtree fade (`data-subtree-fade`) is NO LONGER applied during the
    // content walk. It is a post-content pass (see ../subtree-fade.ts), applied
    // in ag.ts after the pre-fade carry-forward snapshot, so a dimmed pane's
    // cells can fast-path skip without compounding the fade (@si/render/20517).
    const { contentRegionCleared, skipBgFill, childrenNeedFreshRender } = cascade

    // DIAG: Per-node trace, cascade tracking, and cell debug
    if (instr.enabled || (_cellDbg && (_coversCellNow || _coversCellPrev))) {
      traceRenderDecision(
        node,
        props,
        layout,
        screenY,
        scrollOffset,
        hasPrevBuffer,
        ancestorCleared,
        layoutChanged,
        childPositionChanged,
        cascade,
        _nodeId,
        _traceThis,
        _cellDbg,
        _coversCellNow,
        _coversCellPrev,
        instr.enabled,
        instr.stats,
        instr.nodeTrace,
      )
    }

    // Text style-only restyle fast path (coarse gate). When a Text node's
    // visual style props changed but nothing content/structural did, the cloned
    // buffer holds correct chars — so renderText can restyle existing cells in
    // place PER CHILD SPAN (see render-text.ts `restyleTextSegments`) instead of
    // re-running the renderGraphemes pipeline. The fine eligibility checks
    // (nested runs present, no nested/own bg, no transform hooks) live in
    // renderText, which falls back to the full render when ineligible. Both
    // produce identical chars for a style-only change, so suppressing the region
    // clear below is safe regardless of which branch renderText takes.
    //
    // The old WHOLE-RECT path was disabled because one style clobbered nested
    // run colors; the per-segment path resolves each run's style identically to
    // the full path, preserving SILVERY_STRICT incremental≡fresh.
    // The reconciler re-creates virtual text children on a parent style change
    // (sets CHILDREN/SUBTREE + per-child CONTENT bits) even when the text is
    // byte-identical — so dirty bits CANNOT distinguish a style-only re-render
    // from a real content change. Compare plain text, wrap and link provenance
    // with the previous frame. Equal layout alone does not prove
    // identical wrapping: a shaping prop can change while the rect stays fixed.
    // Only when text, wrap, and layout match are the cloned chars safe to restyle.
    //
    // collectPlainText is a cheap string concat (no Intl.Segmenter, no per-cell
    // work) and only runs for the FEW text nodes actually re-rendered this frame
    // (clean ones are fast-path-skipped before reaching here).
    let useTextStyleFastPath = false
    if (
      node.type === "silvery-text" &&
      hasPrevBuffer &&
      !ancestorCleared &&
      !ancestorLayoutChanged &&
      !layoutChanged &&
      !isDirty(node, BG_BIT) &&
      // A truncate hook / internal_transform produces rendered chars that are
      // NOT reflected in the plain-text signature (their output can change with
      // identical raw text), so neither the sig nor the cloned chars are a sound
      // basis for restyle. Exclude them so the region clear is not suppressed.
      !(props as TextProps).truncate &&
      !(props as TextProps).internal_transform
    ) {
      const sig = collectPlainText(node)
      const hyperlinks = textHyperlinkSignature(node)
      const prevSig = _textContentSigs.get(node)
      // A style change is the only thing left that re-rendered this node with
      // identical content — exactly the restyle case.
      if (
        prevSig !== undefined &&
        prevSig.text === sig &&
        prevSig.wrap === props.wrap &&
        prevSig.hyperlinks === hyperlinks &&
        isDirty(node, STYLE_PROPS_BIT)
      ) {
        useTextStyleFastPath = true
      }
      if (!nodeState.fresh) {
        _textContentSigs.set(node, { text: sig, wrap: props.wrap, hyperlinks })
      }
    } else if (node.type === "silvery-text") {
      // Keep the signature current for every other text render so the NEXT
      // frame's comparison reflects the chars actually in the (cloned) buffer.
      if (!nodeState.fresh) {
        _textContentSigs.set(node, {
          text: collectPlainText(node),
          wrap: props.wrap,
          hyperlinks: textHyperlinkSignature(node),
        })
      }
    }

    // Clear stale regions in the cloned buffer before rendering content.
    // Suppress clearing when using the text style-only fast path — chars are
    // correct in the clone and clearNodeRegion would destroy them with spaces.
    executeRegionClearing(
      node,
      buffer,
      sink,
      layout,
      scrollOffset,
      clipBounds,
      bufferIsCloned,
      layoutChanged,
      useTextStyleFastPath ? false : contentRegionCleared,
      descendantOverflowChanged,
      instr.enabled,
      instr.stats,
      nodeState.inheritedBg,
      hasPrevBuffer,
    )

    // Determine if this node's own content (border, bg, text) needs repainting.
    // When hasPrevBuffer=true and only subtreeDirty is set (no own visual changes),
    // the cloned buffer already has correct own content. Skipping avoids a border
    // redraw that would overwrite child content rendered on top of the border area
    // (e.g., text overflow into border columns). The exception is a scroll
    // container whose border-line overflow indicator went away this frame: the
    // clone holds the indicator's blanked line, and only the border paint
    // restores it.
    const needsOwnRepaint =
      !hasPrevBuffer ||
      ancestorCleared ||
      ancestorLayoutChanged ||
      cascade.contentAreaAffected ||
      isDirty(node, STYLE_PROPS_BIT) ||
      cascade.bgRefillNeeded ||
      (props.overflow === "scroll" &&
        node.scrollState !== undefined &&
        borderLineIndicatorRetired(props, node.scrollState))

    if (needsOwnRepaint) {
      // STRICT bordered-rect-clip: track which AgNode is currently
      // emitting cells so the BufferSink hook can resolve "the nearest
      // bordered ancestor" when SILVERY_STRICT=bordered-rect-clip is set.
      // Stack discipline mirrors withPlanCapture in render-sink.ts.
      pushRenderingNode(node)
      resetBorderedRectClipCache()
      try {
        renderOwnContent(
          node,
          buffer,
          sink,
          layout,
          props,
          currentNodeState,
          skipBgFill,
          instr.enabled,
          instr.stats,
          ctx,
          cascade.bgFillPreservesCells,
          useTextStyleFastPath,
        )
      } finally {
        popRenderingNode()
        resetBorderedRectClipCache()
      }
    }

    // Compute inherited bg/fg for children. If this node sets backgroundColor,
    // color, or theme, children inherit from this node. Otherwise, inherit from parent.
    const ownBgSource = inheritedBgSource(node)
    const childInheritedBg = ownBgSource
      ? {
          color: parseColor(ownBgSource.color, ctx?.colorLevel),
          ancestorRect: ownBgSource.ancestorRect,
        }
      : nodeState.inheritedBg
    // color="inherit"/"currentColor" is a pass-through — children inherit
    // from this node's OWN inheritedFg (our parent's color), not from null.
    // Without this, an intermediate "inherit" node breaks the cascade to
    // grandchildren because parseColor("inherit", ctx?.colorLevel) returns null, clobbering
    // the ancestor fg. See Bead km-silvery.color-inherit.
    const isInheritKeyword = props.color === "inherit" || props.color === "currentColor"
    const childInheritedFg = isInheritKeyword
      ? nodeState.inheritedFg
      : props.color
        ? parseColor(props.color, ctx?.colorLevel)
        : nodeTheme
          ? parseColor(nodeTheme.fg, ctx?.colorLevel)
          : nodeState.inheritedFg

    // Render children — pass inherited bg/fg/selectableMode so children
    // don't walk the parent chain or read buffer state.
    const childState: NodeRenderState = {
      ...currentNodeState,
      inheritedBg: childInheritedBg,
      inheritedFg: childInheritedFg,
      selectableMode: currentSelectableMode,
    }
    if (isScrollContainer) {
      renderScrollContainerChildren(
        node,
        buffer,
        sink,
        props,
        childState,
        contentRegionCleared,
        childrenNeedFreshRender,
        ctx,
        passState,
      )

      // Render overflow indicators AFTER children so they survive viewport clear.
      // renderScrollContainerChildren may clear the viewport (Tier 2) which would
      // overwrite indicators drawn before children. They are this container's own
      // paint, so they take its screen offset and clip exactly as renderBox does.
      const scrollState = node.scrollState
      if (!scrollState) {
        throw new Error("Scroll container state: expected scroll state after rendering children")
      }
      renderScrollIndicators(node, buffer, layout, props, scrollState, nodeState, ctx)
    } else {
      renderNormalChildren(
        node,
        buffer,
        sink,
        props,
        childState,
        childPositionChanged,
        contentRegionCleared,
        childrenNeedFreshRender,
        ctx,
        passState,
      )
    }

    // Attribute overlay: when a Box has unified attr props (underline /
    // strikethrough / etc.) that don't belong to the Text-node rendering path,
    // apply them to every cell in the box rect AFTER children render. This is
    // the transparent-overlay primitive (see buffer.mergeAttrsInRect).
    //
    // Gated to silvery-box so Text nodes keep using their existing style path
    // (attrs baked into cell writes during renderText).
    //
    // Sets `node.hadBoxAttrOverlay` so next frame's cascade can detect the
    // "overlay was removed" case and trigger a clear.
    if (node.type === "silvery-box") {
      const applied = applyBoxAttrOverlay(
        buffer,
        sink,
        layout,
        props,
        scrollOffset,
        clipBounds,
        ctx,
      )
      if (!nodeState.fresh) {
        node.hadBoxAttrOverlay = applied
      }
    }

    // Outlines are NOT rendered here — the decoration phase (post-content)
    // walks the tree independently and draws outlines for every node with
    // outlineStyle, using per-cell snapshots to clear prev positions next
    // frame. See decoration-phase.ts.

    // Clear dirty flags (current node only — children clear their own when rendered)
    if (!nodeState.fresh) {
      clearNodeDirtyFlags(node)
    }
  } finally {
    // Pop per-subtree theme override (after ALL child passes including absolute/sticky)
    if (nodeTheme) popContextTheme()
  }
}

// ============================================================================
// Cascade Input Helpers
// ============================================================================

/**
 * Build tree-dependent cascade inputs that require child traversal.
 *
 * These feed into computeCascade() alongside the node's own dirty flags.
 * Separated from renderNodeToBuffer to keep the main function focused on
 * the rendering flow rather than child traversal details.
 */
function buildCascadeInputs(
  node: AgNode,
  hasPrevBuffer: boolean,
): { absoluteChildMutated: boolean; descendantOverflowChanged: boolean } {
  if (!hasPrevBuffer || !isDirty(node, SUBTREE_BIT) || node.children === undefined) {
    return { absoluteChildMutated: false, descendantOverflowChanged: false }
  }

  // Phase 3b: Read epoch values computed during layout and the single
  // render-entry dirty-path prewalk. No tree walk at each render-node visit.
  return {
    absoluteChildMutated: isDirty(node, ABS_CHILD_BIT),
    descendantOverflowChanged: isDirty(node, DESC_OVERFLOW_BIT),
  }
}

// ============================================================================
// Render Decision Tracing
// ============================================================================

/**
 * Log per-node trace, cascade tracking, and cell debug info.
 *
 * Gated on instrumentation or cell debug being active. Separated from
 * renderNodeToBuffer to keep the main function focused on rendering logic.
 */
function traceRenderDecision(
  node: AgNode,
  props: BoxProps & TextProps,
  layout: NonNullable<AgNode["boxRect"]>,
  screenY: number,
  scrollOffset: number,
  hasPrevBuffer: boolean,
  ancestorCleared: boolean,
  layoutChanged: boolean,
  childPositionChanged: boolean,
  cascade: CascadeOutputs,
  _nodeId: string,
  _traceThis: string | false | 0 | "",
  _cellDbg: { x: number; y: number; log: string[] } | undefined,
  _coversCellNow: boolean | undefined,
  _coversCellPrev: boolean | null | undefined,
  instrumentEnabled: boolean,
  stats: RenderPhaseStats,
  nodeTrace: NodeTraceEntry[],
): void {
  const { contentAreaAffected, contentRegionCleared, skipBgFill, childrenNeedFreshRender } = cascade

  // Per-node trace and cascade tracking (gated on instrumentation)
  if (instrumentEnabled) {
    if (_traceThis) {
      const flagStr = [
        isDirty(node, CONTENT_BIT) && "C",
        isDirty(node, STYLE_PROPS_BIT) && "P",
        isDirty(node, BG_BIT) && "B",
        isDirty(node, SUBTREE_BIT) && "S",
        isDirty(node, CHILDREN_BIT) && "Ch",
        childPositionChanged && "CP",
      ]
        .filter(Boolean)
        .join(",")
      const childrenNeedRepaint_ =
        isDirty(node, CHILDREN_BIT) || childPositionChanged || childrenNeedFreshRender
      const childHasPrev_ = childrenNeedRepaint_ ? false : hasPrevBuffer
      const childAncestorCleared_ =
        contentRegionCleared || (ancestorCleared && !getEffectiveBg(props))
      nodeTrace.push({
        id: _nodeId,
        type: node.type,
        depth: _getNodeDepth(node),
        rect: `${layout.x},${layout.y} ${layout.width}x${layout.height}`,
        prevLayout: node.prevLayout
          ? `${node.prevLayout.x},${node.prevLayout.y} ${node.prevLayout.width}x${node.prevLayout.height}`
          : "null",
        hasPrev: hasPrevBuffer,
        ancestorCleared,
        flags: flagStr,
        decision: "RENDER",
        layoutChanged,
        contentAreaAffected,
        contentRegionCleared,
        childrenNeedFreshRender,
        childHasPrev: childHasPrev_,
        childAncestorCleared: childAncestorCleared_,
        skipBgFill,
        bgColor: props.backgroundColor as string | undefined,
      })
    }
    if (childrenNeedFreshRender && node.children.length > 0) {
      const depth = _getNodeDepth(node)
      if (depth < stats.cascadeMinDepth) {
        stats.cascadeMinDepth = depth
      }
      const id = (node.props as BoxProps).id ?? node.type
      const flags = [
        isDirty(node, CONTENT_BIT) && "C",
        isDirty(node, STYLE_PROPS_BIT) && "P",
        isDirty(node, CHILDREN_BIT) && "Ch",
        layoutChanged && "L",
        childPositionChanged && "CP",
      ]
        .filter(Boolean)
        .join("")
      const entry = `${id}@${depth}[${flags}:${node.children.length}ch]`
      stats.cascadeNodes += (stats.cascadeNodes ? " " : "") + entry
    }
  }

  // Cell debug: log render decision for nodes covering target cell
  if (_cellDbg && (_coversCellNow || _coversCellPrev)) {
    const id = (props.id as string) ?? node.type
    const depth = _getNodeDepth(node)
    const prev = node.prevLayout
    const flags = [
      isDirty(node, CONTENT_BIT) && "C",
      isDirty(node, STYLE_PROPS_BIT) && "P",
      layoutChanged && "L",
      isDirty(node, SUBTREE_BIT) && "S",
      isDirty(node, CHILDREN_BIT) && "Ch",
      childPositionChanged && "CP",
      isDirty(node, BG_BIT) && "B",
    ]
      .filter(Boolean)
      .join(",")
    const msg =
      `RENDER ${id}@${depth} rect=${layout.x},${screenY} ${layout.width}x${layout.height}` +
      ` prev=${prev ? `${prev.x},${prev.y - scrollOffset} ${prev.width}x${prev.height}` : "null"}` +
      ` flags=[${flags}] hasPrev=${hasPrevBuffer} ancClr=${ancestorCleared}` +
      ` caa=${contentAreaAffected} prc=${contentRegionCleared} prm=${childrenNeedFreshRender}` +
      ` coversNow=${_coversCellNow} coversPrev=${_coversCellPrev}` +
      ` bg=${props.backgroundColor ?? "none"}`
    _cellDbg.log.push(msg)
    cellLog.debug?.(msg)
  }
}

// ============================================================================
// Region Clearing (executeRegionClearing)
// ============================================================================

/**
 * Handle all region clearing before rendering own content.
 *
 * Three clearing paths:
 * 1. contentRegionCleared: clear the node's region with inherited bg (no own bg)
 * 2. Excess area: clear stale pixels when a node shrank (even without contentRegionCleared)
 * 3. Descendant overflow: clear areas where descendants previously overflowed this node's rect
 *
 * All clearing runs BEFORE renderBox/renderText so borders drawn later are not overwritten.
 */
function executeRegionClearing(
  node: AgNode,
  buffer: TerminalBuffer,
  sink: RenderSink,
  layout: NonNullable<AgNode["boxRect"]>,
  scrollOffset: number,
  clipBounds: ClipBounds | undefined,
  bufferIsCloned: boolean,
  layoutChanged: boolean,
  contentRegionCleared: boolean,
  descendantOverflowChanged: boolean,
  instrumentEnabled: boolean,
  stats: RenderPhaseStats,
  threadedInheritedBg: NodeRenderState["inheritedBg"],
  hasPrevBuffer: boolean,
): void {
  // `sink` is the frame-shared RenderSink threaded from renderPhase.
  // (km-silvery.paint-clear-invariant Phase 2 Step 4a; Smell #2 from the
  // 2026-04-27 dual-pro review consolidates ad-hoc local sinks onto this
  // single threaded one so PlanSink-authoritative is a signature change.)
  //
  // Smell #3 (Kimi K2.6 winner) — single coordinator pattern:
  //   - clearNodeRegion handles "fill the node's NEW rect with inherited bg
  //     because we have stale pixels and no own bg fill". One responsibility.
  //   - clearExcessArea handles "node shrank, fill the OLD-minus-NEW area
  //     with inherited bg". Different responsibility, different geometry.
  //   - Both are bounded by the SAME stale-pixel precondition
  //     (bufferIsCloned && hasPrevBuffer). Pre-decouple, clearNodeRegion
  //     unconditionally tail-called clearExcessArea — meaning excess
  //     clearing could fire on a fresh buffer (no stale pixels) when
  //     contentRegionCleared=true && hasPrevBuffer=false && ancestorCleared=true.
  //   - Post-decouple, executeRegionClearing is the SOLE coordinator: it
  //     calls clearNodeRegion when its own gate is true, and INDEPENDENTLY
  //     calls clearExcessArea when the shrink-cleanup gate is true. Step 4
  //     of paint-clear-l5-final (delete clearExcessArea entirely, fold into
  //     sectioned cleanupOps) becomes a single-call-site edit.

  if (contentRegionCleared) {
    if (instrumentEnabled) stats.clearOps++
    clearNodeRegion(node, sink, layout, scrollOffset, clipBounds, threadedInheritedBg)
  }
  // Promote the four-condition runtime guard to a structural invariant:
  // requireExcessClearGate is the SOLE constructor of ExcessClearGate, and
  // clearExcessArea takes the gate as its first parameter. The wrong-order
  // call site (excess-clear during a second-pass dispatch where
  // hasPrevBuffer=false but bufferIsCloned=true) is unrepresentable —
  // requireExcessClearGate returns null in that case, so the typed `if
  // (excessGate)` check is the only path to the call.
  // Tracking: km-silvery.paint-clear-invariant.
  const excessGate = requireExcessClearGate(
    bufferIsCloned,
    layoutChanged,
    node.prevLayout,
    hasPrevBuffer,
  )
  if (excessGate) {
    clearExcessArea(excessGate, node, sink, layout, scrollOffset, clipBounds, threadedInheritedBg)
  }

  // Clear descendant overflow regions: areas where descendants' previous layouts
  // extended beyond THIS node's rect. clearNodeRegion covers the node's interior,
  // but overflow content is beyond it. This is separate from contentRegionCleared
  // because overflow is OUTSIDE the rect -- it needs clearing even for nodes with
  // backgroundColor (whose interior is handled by renderBox's bg fill).
  if (descendantOverflowChanged) {
    clearDescendantOverflowRegions(
      node,
      buffer,
      sink,
      layout,
      scrollOffset,
      clipBounds,
      threadedInheritedBg,
    )
  }

  // Outline cleanup is handled entirely by the decoration phase (outlines
  // are treated as a separate pass that snapshots under-cells and restores
  // them next frame). No outline-aware work needed here.
}

// ============================================================================
// Own Content Rendering
// ============================================================================

/**
 * Render this node's own content (box background/border or text).
 *
 * For boxes: computes inherited bg for border rendering and calls renderBox.
 * For text: computes inherited bg/fg for text rendering and calls renderText.
 *
 * @returns The boxInheritedBg color (needed by outline rendering after children).
 */
function renderOwnContent(
  node: AgNode,
  buffer: TerminalBuffer,
  sink: RenderSink,
  layout: NonNullable<AgNode["boxRect"]>,
  props: BoxProps & TextProps,
  nodeState: NodeRenderState,
  skipBgFill: boolean,
  instrumentEnabled: boolean,
  stats: RenderPhaseStats,
  ctx?: PipelineContext,
  bgFillPreservesCells = false,
  useTextStyleFastPath = false,
): Color | undefined {
  // O(1) inherited bg/fg from nodeState — threaded top-down, no parent chain walks.
  const boxInheritedBg =
    node.type === "silvery-box" && !getEffectiveBg(props) ? nodeState.inheritedBg.color : undefined

  if (node.type === "silvery-box") {
    if (instrumentEnabled) stats.boxNodes++
    // inheritedFg is threaded so renderBorder can resolve borderColor="currentColor".
    renderBox(
      node,
      buffer,
      layout,
      props,
      nodeState,
      skipBgFill,
      boxInheritedBg,
      bgFillPreservesCells,
      nodeState.inheritedFg,
      ctx?.colorLevel,
    )
  } else if (node.type === "silvery-viewport") {
    // Opaque blit of the foreign cell domain. The viewport doesn't participate
    // in bg-coherence with the parent — `renderText`'s bg-conflict throw is
    // never reached because viewport cells route through `sink.emitSetCell`
    // directly. See bead @km/silvery/15513. Clipped like renderBox/renderText:
    // to nodeState.clipBounds, the clip from the node's clipping ancestors.
    renderViewport(node, buffer, sink, layout, nodeState.scrollOffset, nodeState.clipBounds, ctx)
  } else if (node.type === "silvery-island") {
    // Sibling of silvery-viewport — opaque blit of the guest's cell buffer.
    // The island generalises Viewport with the runtime-agnostic IslandGuest
    // contract (PTY, snapshot, replay, embedded silvery sub-instance, etc.).
    // Bails cleanly when the guest hasn't initialised yet (`handle === null`).
    // See bead @km/silvery/15646-islands.
    renderIsland(
      node,
      buffer,
      sink,
      layout,
      nodeState.scrollOffset,
      nodeState.clipBounds,
      nodeState.inheritedBg.color,
      nodeState.selectableMode,
      ctx,
    )
  } else if (node.type === "silvery-text") {
    if (instrumentEnabled) stats.textNodes++
    // O(1) inherited bg/fg — threaded top-down through nodeState.
    // inheritedBg decouples text rendering from buffer state, which is critical
    // for incremental rendering: the cloned buffer may have stale bg at positions
    // outside the parent's bg-filled region (e.g., overflow text, moved nodes).
    // Foreground inheritance matches CSS semantics: Box color cascades to Text children.
    const textInheritedBg = nodeState.inheritedBg.color
    const textInheritedFg = nodeState.inheritedFg

    // Style-only restyle fast path for text nodes: when only visual style props
    // changed (color, bold, dim, inverse, etc.) but text content is identical,
    // renderText restyles existing cells in place PER CHILD SPAN, skipping the
    // expensive collectTextWithBg → formatTextLines → renderGraphemes pipeline.
    // `useTextStyleFastPath` is the coarse gate (style-only dirty, hasPrevBuffer,
    // no ancestor clear/layout change); renderText does the fine eligibility
    // checks (nested runs, no nested/own bg, no transform hooks) and falls back
    // to the full render when ineligible — returning true iff the fast path ran.
    const tookFastPath = renderText(
      node,
      buffer,
      layout,
      props,
      nodeState,
      textInheritedBg,
      textInheritedFg,
      ctx,
      useTextStyleFastPath,
    )
    if (tookFastPath && instrumentEnabled) stats.textRestyleFastPath++
  }

  return boxInheritedBg
}

// ============================================================================
// Box Attr Overlay (transparent underline / strikethrough / etc.)
// ============================================================================

/**
 * Cheap check: is ANY attr-overlay prop present on this Box right now?
 *
 * Used by the cascade to decide whether `stylePropsDirty` on a silvery-box
 * should escalate to `contentAreaAffected`. We can't reliably inspect the
 * PREVIOUS frame's props from here, so we conservatively escalate whenever
 * EITHER the current frame OR a neighbor frame might have had overlay.
 * The single-call common case (Box with no attr overlay ever) stays on the
 * fast path because this returns false both frames and the stylePropsDirty
 * gate doesn't fire (stylePropsDirty requires a prop-change reconciler event,
 * which won't happen for a Box that never had these props).
 */
function mayHaveBoxAttrOverlay(props: BoxProps): boolean {
  // oxlint-disable-next-line typescript/no-deprecated -- legacy underlineStyle remains a supported Box overlay prop
  const legacyUnderlineStyle = props.underlineStyle
  return !!(
    props.underline ||
    legacyUnderlineStyle ||
    props.underlineColor ||
    props.overline ||
    props.bold ||
    props.italic ||
    props.inverse ||
    props.strikethrough
  )
}

/**
 * Detect which attr props are active on a Box. Only returns the overlay
 * subset — attrs that benefit from merge-over-children semantics.
 *
 * bold / dim / italic / inverse / strikethrough / underline / underlineColor
 * all qualify. Text color, bg color, and border-related props are handled
 * elsewhere and are NOT attr-overlay props.
 *
 * Returns null when no overlay attrs are present (fast path — most Boxes).
 */
function computeBoxAttrOverlay(
  props: BoxProps,
  ctx?: PipelineContext,
): {
  attrs: import("../buffer").CellAttrs
  underlineColor: Color | undefined
} | null {
  // Resolve underline: accept `underline: boolean | UnderlineStyleName` and
  // the legacy `underlineStyle: UnderlineStyle`. `underlineStyle` wins when
  // both are set (matches getTextStyle() precedence).
  let underlineStyle: Exclude<import("@silvery/ag/types").UnderlineStyle, false> | undefined
  // oxlint-disable-next-line typescript/no-deprecated -- legacy underlineStyle must retain precedence over underline
  const legacyUnderlineStyle = props.underlineStyle
  if (legacyUnderlineStyle !== undefined && legacyUnderlineStyle !== false) {
    underlineStyle = legacyUnderlineStyle
  } else if (typeof props.underline === "string") {
    underlineStyle = props.underline
  } else if (props.underline === true) {
    underlineStyle = "single"
  }
  const hasUnderline = !!underlineStyle

  const bold = !!props.bold
  const italic = !!props.italic
  const inverse = !!props.inverse
  const strikethrough = !!props.strikethrough
  const overline = !!props.overline

  if (!hasUnderline && !bold && !italic && !inverse && !strikethrough && !overline) {
    // No overlay attrs — skip.
    return null
  }

  const attrs: import("../buffer").CellAttrs = {
    bold: bold || undefined,
    italic: italic || undefined,
    inverse: inverse || undefined,
    strikethrough: strikethrough || undefined,
    overline: overline || undefined,
    underline: hasUnderline || undefined,
    underlineStyle: hasUnderline ? underlineStyle : undefined,
  }

  const underlineColor = props.underlineColor
    ? parseColor(props.underlineColor, ctx?.colorLevel)
    : undefined

  return { attrs, underlineColor: underlineColor ?? undefined }
}

/**
 * Apply a Box's attr overlay to its rect, respecting scroll offset and clip
 * bounds. Runs AFTER children render so attrs layer on top of content without
 * overwriting glyphs/fg/bg.
 *
 * @returns true when an overlay was actually applied — used by the caller to
 * set `node.hadBoxAttrOverlay`, which next frame's cascade reads to detect
 * overlay removal.
 */
function applyBoxAttrOverlay(
  buffer: TerminalBuffer,
  sink: RenderSink,
  layout: NonNullable<AgNode["boxRect"]>,
  props: BoxProps,
  scrollOffset: number,
  clipBounds: ClipBounds | undefined,
  ctx?: PipelineContext,
): boolean {
  const overlay = computeBoxAttrOverlay(props, ctx)
  if (!overlay) return false

  const x = layout.x
  const y = layout.y - scrollOffset
  let rx = x
  let rw = layout.width
  let ry = y
  let rh = layout.height

  if (clipBounds) {
    const topClipped = Math.max(ry, clipBounds.top)
    const bottomClipped = Math.min(ry + rh, clipBounds.bottom)
    if (topClipped >= bottomClipped) return false
    ry = topClipped
    rh = bottomClipped - topClipped

    if (clipBounds.left !== undefined && clipBounds.right !== undefined) {
      const leftClipped = Math.max(rx, clipBounds.left)
      const rightClipped = Math.min(rx + rw, clipBounds.right)
      if (leftClipped >= rightClipped) return false
      rx = leftClipped
      rw = rightClipped - leftClipped
    }
  }

  // Phase 2 Step 4d: box attr overlay → sink.emitMergeAttrs (overlay op,
  // applied AFTER paint so existing cells are merged in place). Smell #2:
  // routes through the frame-shared `sink` rather than fabricating a local one.
  sink.emitMergeAttrs(rx, ry, rw, rh, overlay.attrs, overlay.underlineColor)
  return true
}

// ============================================================================
// Scroll Tier Planner
// ============================================================================

/**
 * Check whether any transparent sibling of this scroll container is an
 * absolute-positioned Box whose rect overlaps with the scroll container's rect.
 *
 * This matters for Tier 1 (buffer shift) safety: when a transparent sibling
 * absolute child paints into our rect (e.g., an overlay glyph at col=width-1),
 * the shift would smear those pixels along with the content. Opaque absolute
 * siblings are safe because the normal third pass always re-renders absolute
 * children after the scroll container and repaints their whole rect.
 *
 * O(siblings) — typically 1-3 siblings under common parents (ListView outer
 * Box has scroll container + scrollbar + edge-bump indicator). Returns false
 * for the common case (no parent or no absolute siblings).
 */
function checkOverlappingAbsoluteSibling(node: AgNode, scrollRect: Rect): boolean {
  const parent = node.parent
  if (!parent) return false
  const siblings = parent.children
  if (!siblings) return false
  const sLeft = scrollRect.x
  const sTop = scrollRect.y
  const sRight = scrollRect.x + scrollRect.width
  const sBottom = scrollRect.y + scrollRect.height
  for (const sib of siblings) {
    if (sib === node) continue
    const sp = sib.props as BoxProps | undefined
    if (sp?.position !== "absolute") continue
    if (getEffectiveBg(sp)) continue
    const r = sib.boxRect
    if (!r) continue
    // AABB overlap test (half-open intervals).
    if (r.x < sRight && r.x + r.width > sLeft && r.y < sBottom && r.y + r.height > sTop) {
      return true
    }
  }
  return false
}

/** Which tier strategy a scroll container uses for this frame. */
export type ScrollTier = "shift" | "clear" | "subtree-only"

/** Inputs for the scroll tier decision (all from renderScrollContainerChildren). */
export interface ScrollPlanInputs {
  /** Scroll offset changed since last frame. */
  scrollOffsetChanged: boolean
  /** Visible child index range changed. */
  visibleRangeChanged: boolean
  /** Any child subtree has pending render dirtiness in this frame. */
  descendantDirty: boolean
  /** Scroll container has sticky children. */
  hasStickyChildren: boolean
  /** Parent cascade: children need fresh render because the parent content area changed. */
  childrenNeedFreshRender: boolean
  /** Node has restructured children (added/removed/reordered). */
  childrenDirty: boolean
  /** Buffer from previous frame is available (incremental mode). */
  hasPrevBuffer: boolean
  /** An ancestor cleared its region. */
  ancestorCleared: boolean
  /** This node's content region was cleared (no own bg). */
  contentRegionCleared: boolean
  /** The bg to use for viewport clears (own bg or inherited). */
  scrollBg: Color | null
  /**
   * A sibling absolute child overlays this scroll container's rect. When true,
   * Tier 1 (buffer shift) is unsafe — the shift would smear the absolute
   * sibling's pixels along with content. Common case: ListView's scrollbar
   * thumb at col=width-1, sibling of the scroll Box.
   */
  hasOverlappingAbsoluteSibling?: boolean
}

/** Result of the scroll tier decision. */
export interface ScrollPlan {
  /** Which tier strategy to use. */
  tier: ScrollTier
  /** Background color for viewport clear/shift fill (null = no bg). */
  clearBg: Color | null
  /** Default hasPrevBuffer for children. */
  childHasPrev: boolean
  /** Default ancestorCleared for children. */
  childAncestorCleared: boolean
  /** Whether all first-pass items must re-render (Tier 3 with sticky children). */
  stickyForceRefresh: boolean
  /** Human-readable reasons for the tier decision (for instrumentation). */
  reasons: string[]
}

/**
 * Determine the scroll tier strategy for this frame.
 *
 * Pure function -- no side effects, no node access beyond the inputs.
 *
 * Three-tier strategy:
 * 1. **shift**: Only scroll offset changed, no sticky children. Buffer contents
 *    shifted by scroll delta; only newly visible edges re-render.
 * 2. **clear**: Children restructured, sticky/overlaid scroll, or parent region
 *    changed. Entire viewport cleared and all children re-render.
 * 3. **subtree-only**: Only some descendants changed. Children use hasPrevBuffer=true
 *    and skip via fast-path if clean. With sticky children, forces all first-pass
 *    items to re-render (stickyForceRefresh).
 */
export function planScrollRender(inputs: ScrollPlanInputs): ScrollPlan {
  const {
    scrollOffsetChanged,
    visibleRangeChanged,
    descendantDirty,
    hasStickyChildren,
    childrenNeedFreshRender,
    childrenDirty,
    hasPrevBuffer,
    ancestorCleared,
    contentRegionCleared,
    scrollBg,
    hasOverlappingAbsoluteSibling = false,
  } = inputs

  // Tier 1: Buffer shift -- scroll offset changed but nothing else.
  // Unsafe with sticky children (sticky second pass overwrites shifted pixels).
  // Unsafe with overlapping absolute siblings (the shift would smear their
  // pixels along with content — common case: ListView scrollbar thumb).
  // Safe with visibleRangeChanged: the shift moves existing pixels, while the
  // per-child pass below force-renders newly exposed children whose previous
  // rect was outside the old viewport.
  const scrollOnly =
    hasPrevBuffer &&
    scrollOffsetChanged &&
    !descendantDirty &&
    !childrenDirty &&
    !childrenNeedFreshRender &&
    !hasStickyChildren &&
    !hasOverlappingAbsoluteSibling

  // Tier 2: Full viewport clear -- children restructured, scroll+sticky, or parent changed.
  const needsViewportClear =
    hasPrevBuffer &&
    !scrollOnly &&
    (scrollOffsetChanged || childrenDirty || childrenNeedFreshRender || visibleRangeChanged)

  // Tier 3 with sticky: force all first-pass items to re-render.
  // The cloned buffer has stale content from previous frames' sticky positions.
  const stickyForceRefresh = hasStickyChildren && hasPrevBuffer && !needsViewportClear

  // Build reasons for instrumentation
  const reasons: string[] = []
  if (scrollOnly) reasons.push("SHIFT")
  if (needsViewportClear) {
    if (scrollOffsetChanged) reasons.push("scrollOffset")
    if (childrenDirty) reasons.push("childrenDirty")
    if (childrenNeedFreshRender) reasons.push("childrenNeedFreshRender")
    if (visibleRangeChanged) reasons.push("visibleRangeChanged")
    if (descendantDirty) reasons.push("descendantDirty")
    if (hasOverlappingAbsoluteSibling) reasons.push("overlappingAbsoluteSibling")
  }
  if (stickyForceRefresh) reasons.push("stickyForceRefresh")

  const tier: ScrollTier = scrollOnly ? "shift" : needsViewportClear ? "clear" : "subtree-only"

  const childHasPrev = needsViewportClear ? false : hasPrevBuffer
  const childAncestorCleared = needsViewportClear ? true : ancestorCleared || contentRegionCleared

  return {
    tier,
    clearBg: scrollOnly || needsViewportClear ? scrollBg : null,
    childHasPrev,
    childAncestorCleared,
    stickyForceRefresh,
    reasons,
  }
}

/**
 * Render children of a scroll container with proper clipping and offset.
 */
function renderScrollContainerChildren(
  node: AgNode,
  buffer: TerminalBuffer,
  sink: RenderSink,
  props: BoxProps,
  nodeState: NodeRenderState,
  contentRegionCleared = false,
  childrenNeedFreshRender = false,
  ctx?: PipelineContext,
  passState?: RenderPassState,
): void {
  const {
    clipBounds,
    hasPrevBuffer,
    ancestorCleared,
    bufferIsCloned,
    ancestorLayoutChanged,
    inheritedBg,
    inheritedFg,
    selectableMode,
    fresh,
  } = nodeState
  const instr = resolveInstrumentation(ctx)
  const layout = node.boxRect
  const ss = node.scrollState
  if (!layout || !ss) return

  const border = props.borderStyle ? getBorderSize(props) : { top: 0, bottom: 0, left: 0, right: 0 }
  const padding = getPadding(node)
  // Scroll containers clip vertically (for scrolling) but NOT horizontally.
  // Scroll containers clip vertically (viewport) but not horizontally —
  // horizontal containment is handled by text wrapping, not clipping.
  const viewportClipBounds = computeChildClipBounds(
    layout,
    node,
    clipBounds,
    0,
    /* horizontal */ false,
    /* vertical */ true,
  )

  // Borderless overflow indicators (overflowIndicator=true with no borderStyle)
  // render ON TOP of the first/last content row of the viewport. When a child
  // overflows into that row, the indicator overwrites the child's content,
  // producing the user-reported "▼1 covers the last card's text" bug
  // (km-tui.column-top-disappears).
  //
  // Build a reduced clip for children that excludes the reserved indicator
  // row(s). Viewport operations (Tier 1 shift indicator pre-clear, Tier 2
  // viewport clear) continue to use the full `viewportClipBounds` so the
  // indicator row itself is repainted correctly.
  const childClipBounds = childPaintClip(node, clipBounds, nodeState.scrollOffset)

  // Determine if scroll offset changed since last render.
  const scrollOffsetChanged = ss.offset !== ss.prevOffset
  const hasStickyChildren = !!(ss.stickyChildren && ss.stickyChildren.length > 0)
  const visibleRangeChanged =
    ss.firstVisibleChild !== ss.prevFirstVisibleChild ||
    ss.lastVisibleChild !== ss.prevLastVisibleChild
  const descendantDirty = hasDirtyScrollDescendant(node)

  // Compute viewport geometry (shared by all tiers).
  // `clearY` / `clearHeight` describe the FULL viewport (including indicator
  // rows) — used by Tier 1 shift / Tier 2 clear / Tier 3 sticky-force-refresh,
  // all of which need to repaint the indicator rows. Children still render
  // with the shrunk `childClipBounds` so they don't overwrite indicators.
  const clearY = viewportClipBounds.top
  const clearHeight = viewportClipBounds.bottom - viewportClipBounds.top
  const contentX = layout.x + border.left + padding.left
  const contentWidth = layout.width - border.left - border.right - padding.left - padding.right

  // Compute scroll bg eagerly -- planScrollRender needs it and it's cheap
  let scrollBg: Color = null
  if (
    scrollOffsetChanged ||
    isDirty(node, CHILDREN_BIT) ||
    childrenNeedFreshRender ||
    visibleRangeChanged
  ) {
    const effectiveBg = getEffectiveBg(props)
    scrollBg = effectiveBg ? parseColor(effectiveBg, ctx?.colorLevel) : inheritedBg.color
  }

  // Tier 1 (buffer shift) is unsafe when a sibling absolute child overlays
  // this scroll container's rect. The shift moves pixels in our rect — but
  // those pixels include any absolute overlay painted in the previous frame
  // by a sibling under the same parent (e.g., ListView's scrollbar thumb
  // sitting at col=width-1 above the scroll container). Without this gate,
  // the absolute overlay's pixels smear with the content shift and the
  // STRICT incremental-vs-fresh comparison detects the corruption.
  //
  // Bead: km-silvery.listview-test-failures.
  const hasOverlappingAbsoluteSibling = checkOverlappingAbsoluteSibling(node, layout)

  // Plan the scroll tier strategy (pure decision, no side effects)
  const plan = planScrollRender({
    scrollOffsetChanged,
    visibleRangeChanged,
    descendantDirty,
    hasStickyChildren,
    childrenNeedFreshRender,
    childrenDirty: isDirty(node, CHILDREN_BIT),
    hasPrevBuffer,
    ancestorCleared,
    contentRegionCleared,
    scrollBg,
    hasOverlappingAbsoluteSibling,
  })
  const { tier, stickyForceRefresh } = plan
  const defaultChildHasPrev = plan.childHasPrev
  const defaultChildAncestorCleared = plan.childAncestorCleared

  if (instr.enabled) {
    instr.stats.scrollContainerCount++
    if (tier !== "subtree-only" || stickyForceRefresh) {
      instr.stats.scrollViewportCleared++
      const reasons = [...plan.reasons]
      if (scrollOffsetChanged) reasons.push(`scrollOffset(${ss.prevOffset}->${ss.offset})`)
      reasons.push(
        `vp=${ss.viewportHeight} content=${ss.contentHeight} vis=${ss.firstVisibleChild}-${ss.lastVisibleChild}`,
      )
      instr.stats.scrollClearReason = reasons.join("+")
    }
  }

  // STRICT invariant: Tier 1 (buffer shift) must never be used with sticky children.
  if (process?.env?.SILVERY_STRICT && tier === "shift" && hasStickyChildren) {
    throw new Error(
      `[SILVERY_STRICT] Scroll Tier 1 (buffer shift) activated with sticky children ` +
        `(node: ${(props.id as string | undefined) ?? node.type}, ` +
        `stickyCount: ${ss.stickyChildren?.length ?? 0})`,
    )
  }

  // Apply the plan: buffer shift, viewport clear, or sticky force refresh.
  // Phase 2 Step 4d: scroll-tier ops route through sink.
  //   - Tier 1 shift: scrollRegion is a TRANSFER (shifts prev pixels);
  //     the clears of last frame's indicator rows are CLEANUP, emitted after it.
  //   - Tier 2 clear: viewport clear is CLEANUP.
  //   - stickyForceRefresh: viewport pre-clear (CLEANUP).
  // Smell #2: routes through the frame-shared `sink` rather than fabricating a
  // local one — see Smell #2 from the 2026-04-27 dual-pro review.
  const scrollDelta = ss.offset - (ss.prevOffset ?? ss.offset)
  // Last frame's child clip: the rows the children painted last frame. The
  // viewport rows outside it held the borderless indicators, not content.
  const prevChildClip = scrollChildClip(
    viewportClipBounds,
    props,
    ss.prevHiddenAbove,
    ss.prevHiddenBelow,
  )
  if (tier === "shift" && clearHeight > 0) {
    sink.emitScrollRegion(contentX, clearY, contentWidth, clearHeight, scrollDelta, {
      char: " ",
      bg: plan.clearBg,
    })
    // Blank last frame's indicator rows where the shift moved them, so a stale
    // glyph cannot survive in cells no child covers. Emitted after the shift,
    // the clear follows it in emission order and in the sectioned plan
    // (transfer -> cleanup) alike. A clear emitted before the shift at the
    // pre-shift rows runs after the shift under the plan, at the wrong rows.
    const regionEnd = clearY + clearHeight
    const prevIndicatorRows = [
      ...(prevChildClip.top > clearY ? [clearY] : []),
      ...(prevChildClip.bottom < regionEnd ? [regionEnd - 1] : []),
    ]
    for (const row of prevIndicatorRows) {
      const landed = row - scrollDelta
      if (landed >= clearY && landed < regionEnd) {
        sink.emitClearRect(contentX, landed, contentWidth, 1, plan.clearBg)
      }
    }
  }

  if (tier === "clear" && clearHeight > 0) {
    sink.emitClearRect(contentX, clearY, contentWidth, clearHeight, plan.clearBg)
  }

  // Tier 3 with sticky: clear viewport to null bg (matches fresh render state)
  // before re-rendering all items, so the sticky second pass works correctly.
  if (stickyForceRefresh && clearHeight > 0) {
    sink.emitClearRect(contentX, clearY, contentWidth, clearHeight, null)
  }

  // Propagate ancestor layout change to scroll container children.
  const childAncestorLayoutChanged =
    isCurrentEpoch(node, node.layoutChangedThisFrame) || !!ancestorLayoutChanged

  // For buffer shift: a child whose rows lay wholly inside last frame's child
  // clip has correct pixels after the shift (childHasPrev=true). A child under
  // last frame's `▲N`/`▼N` row was clipped there, so it must render now.
  const prevOffset = ss.prevOffset ?? ss.offset

  // First pass: render non-sticky visible children with scroll offset
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i]
    if (!child) continue
    const childProps = child.props as BoxProps

    // Skip sticky children - they're rendered in second pass
    if (childProps.position === "sticky") {
      continue
    }

    // Skip children that are completely outside the visible range
    if (i < ss.firstVisibleChild || i > ss.lastVisibleChild) {
      continue
    }

    // Determine per-child hasPrev for buffer shift mode
    let thisChildHasPrev = defaultChildHasPrev
    let thisChildAncestorCleared = defaultChildAncestorCleared
    if (tier === "shift") {
      // A child keeps its shifted pixels if every row of it was painted last
      // frame (its rows at last frame's offset, same layout, inside last
      // frame's child clip), or if it paints no row this frame.
      const childRect = child.boxRect
      if (childRect) {
        const prevTop = childRect.y - prevOffset
        const top = childRect.y - ss.offset
        const paintedLastFrame =
          prevTop >= prevChildClip.top && prevTop + childRect.height <= prevChildClip.bottom
        const hiddenNow =
          childClipBounds !== undefined &&
          (top + childRect.height <= childClipBounds.top || top >= childClipBounds.bottom)
        const keepsPixels = paintedLastFrame || hiddenNow
        thisChildHasPrev = keepsPixels
        // Shifted children: their pixels are intact (not cleared)
        // Newly visible: exposed region was filled by scrollRegion
        thisChildAncestorCleared = keepsPixels ? ancestorCleared || contentRegionCleared : true
        if (!keepsPixels) {
          clearShiftedNewChildRegion(childRect, ss.offset, childClipBounds, sink, plan.clearBg)
        }
      }
    }

    // Force fresh rendering when sticky children exist (see stickyForceRefresh).
    if (stickyForceRefresh && thisChildHasPrev) {
      thisChildHasPrev = false
      thisChildAncestorCleared = false
    }

    // Phase 4: dirty set pre-check — skip clean subtrees without function call overhead.
    if (canSkipChildSubtree(child, thisChildHasPrev, childAncestorLayoutChanged)) {
      if (instr.enabled) instr.stats.nodesSkipped++
      continue
    }

    // Render visible children with scroll offset applied.
    renderNodeToBuffer(
      child,
      buffer,
      sink,
      {
        scrollOffset: childPaintOffset(nodeState.scrollOffset, ss.offset),
        clipBounds: childClipBounds,
        hasPrevBuffer: thisChildHasPrev,
        ancestorCleared: thisChildAncestorCleared,
        bufferIsCloned,
        ancestorLayoutChanged: childAncestorLayoutChanged,
        inheritedBg,
        inheritedFg,
        selectableMode,
        fresh,
      },
      ctx,
      passState,
    )
  }

  // Second pass: render sticky children at their computed positions
  // Rendered last so they appear on top of other content
  if (ss.stickyChildren) {
    for (const sticky of ss.stickyChildren) {
      const child = node.children[sticky.index]
      if (!child?.boxRect) continue

      // Calculate the scroll offset that would place the child at its sticky position
      // stickyOffset = naturalTop - renderOffset
      // This makes the child render at renderOffset instead of its natural position
      const stickyScrollOffset = childPaintOffset(nodeState.scrollOffset, undefined, sticky)

      // Sticky children always re-render (hasPrevBuffer=false) since their
      // effective scroll offset may change even when the container's doesn't.
      //
      // ancestorCleared=false matches fresh render semantics: on a fresh render,
      // the buffer at sticky positions has first-pass content (not "cleared").
      // Using ancestorCleared=true would cause transparent spacer Boxes to clear
      // their region (via layoutChanged=true from prevLayout=null → cascading
      // contentRegionCleared), wiping overlapping sticky headers rendered earlier
      // in this pass.
      //
      // Stale bg from previous frames is handled by the stickyForceRefresh
      // pre-clear above, which ensures correct bg is in the buffer before sticky
      // children render on top of first-pass content.
      renderNodeToBuffer(
        child,
        buffer,
        sink,
        {
          scrollOffset: stickyScrollOffset,
          clipBounds: childClipBounds,
          hasPrevBuffer: false,
          ancestorCleared: false,
          bufferIsCloned,
          ancestorLayoutChanged: childAncestorLayoutChanged,
          inheritedBg,
          inheritedFg,
          selectableMode,
          fresh,
        },
        ctx,
        passState,
      )
    }
  }
}

/**
 * Tier-1 scroll shifting reuses previous-frame pixels. A child that was not fully
 * visible in the previous viewport is rendered like a fresh subtree, but the
 * shifted buffer under its transparent cells may still contain unrelated pixels
 * from a previous row. Clear the child's currently visible rectangle first so
 * transparent boxes/text render onto the same blank base as a fresh render.
 */
function clearShiftedNewChildRegion(
  childRect: Rect,
  scrollOffset: number,
  clipBounds: ClipBounds | undefined,
  sink: RenderSink,
  bg: Color | null,
): void {
  let x = childRect.x
  let y = childRect.y - scrollOffset
  let width = childRect.width
  let height = childRect.height

  if (clipBounds) {
    if (clipBounds.left !== undefined && x < clipBounds.left) {
      width -= clipBounds.left - x
      x = clipBounds.left
    }
    if (clipBounds.right !== undefined && x + width > clipBounds.right) {
      width = clipBounds.right - x
    }
    if (y < clipBounds.top) {
      height -= clipBounds.top - y
      y = clipBounds.top
    }
    if (y + height > clipBounds.bottom) {
      height = clipBounds.bottom - y
    }
  }

  if (width > 0 && height > 0) {
    sink.emitClearRect(x, y, width, height, bg)
  }
}

/**
 * Render children of a normal (non-scroll) container.
 */
function renderNormalChildren(
  node: AgNode,
  buffer: TerminalBuffer,
  sink: RenderSink,
  props: BoxProps,
  nodeState: NodeRenderState,
  childPositionChanged = false,
  contentRegionCleared = false,
  childrenNeedFreshRender = false,
  ctx?: PipelineContext,
  passState?: RenderPassState,
): void {
  const {
    scrollOffset,
    clipBounds,
    hasPrevBuffer,
    ancestorCleared,
    bufferIsCloned,
    ancestorLayoutChanged,
    inheritedBg,
    inheritedFg,
    selectableMode,
    fresh,
  } = nodeState
  const instr = resolveInstrumentation(ctx)
  const layout = node.boxRect
  if (!layout) return

  // For overflow='hidden' containers, clip children to content area.
  // Supports per-axis clipping: overflowX/overflowY override the shorthand overflow prop.
  const effectiveClipBounds = childPaintClip(node, clipBounds, scrollOffset)

  // Non-scroll sticky children support. When the layout phase computes
  // node.stickyChildren, we use the same two-pass pattern as scroll containers:
  // first pass renders non-sticky children, second pass renders sticky children
  // at their computed renderOffset positions.
  const hasStickyChildren = !!(node.stickyChildren && node.stickyChildren.length > 0)

  // When sticky children exist and hasPrevBuffer is true, force all first-pass
  // children to re-render. The cloned buffer may have stale pixels from previous
  // frames' sticky positions. This matches the stickyForceRefresh pattern from
  // scroll containers (Tier 3).
  const stickyForceRefresh = hasStickyChildren && hasPrevBuffer

  // Pre-clear the content area to bg=null when stickyForceRefresh is true.
  // Fresh renders start with a blank buffer (null bg everywhere). The cloned
  // buffer has stale content from old sticky positions that would leak through
  // on incremental renders. Clearing to null matches fresh render state before
  // any content renders.
  if (stickyForceRefresh) {
    const border = props.borderStyle
      ? getBorderSize(props)
      : { top: 0, bottom: 0, left: 0, right: 0 }
    const padding = getPadding(node)
    let clearX = layout.x + border.left + padding.left
    let clearY = layout.y - scrollOffset + border.top + padding.top
    let clearW = layout.width - border.left - border.right - padding.left - padding.right
    let clearH = layout.height - border.top - border.bottom - padding.top - padding.bottom
    // Clip to clipBounds (same discipline as scroll container clear)
    if (clipBounds) {
      const clipTop = clipBounds.top
      const clipBottom = clipBounds.bottom
      if (clearY < clipTop) {
        clearH -= clipTop - clearY
        clearY = clipTop
      }
      if (clearY + clearH > clipBottom) {
        clearH = clipBottom - clearY
      }
      if (clipBounds.left !== undefined && clearX < clipBounds.left) {
        clearW -= clipBounds.left - clearX
        clearX = clipBounds.left
      }
      if (clipBounds.right !== undefined && clearX + clearW > clipBounds.right) {
        clearW = clipBounds.right - clearX
      }
    }
    if (clearW > 0 && clearH > 0) {
      // Phase 2 Step 4d: sticky-force-refresh viewport pre-clear (CLEANUP).
      // Smell #2: routes through the frame-shared `sink`.
      sink.emitClearRect(clearX, clearY, clearW, clearH, null)
    }
  }

  // Force children to re-render when parent's region was modified on a clone,
  // children were restructured, or sibling positions shifted.
  const childrenNeedRepaint =
    isDirty(node, CHILDREN_BIT) || childPositionChanged || childrenNeedFreshRender
  if (instr.enabled && childrenNeedRepaint && hasPrevBuffer) {
    instr.stats.normalChildrenRepaint++
    const reasons: string[] = []
    if (isDirty(node, CHILDREN_BIT)) reasons.push("childrenDirty")
    if (childPositionChanged) reasons.push("childPositionChanged")
    if (childrenNeedFreshRender) reasons.push("childrenNeedFreshRender")
    instr.stats.normalRepaintReason = reasons.join("+")
  }
  let childHasPrev = childrenNeedRepaint ? false : hasPrevBuffer
  // childAncestorCleared: tells descendants that STALE pixels exist in the buffer.
  // Only contentRegionCleared (no bg fill → stale pixels remain) propagates this.
  // childrenNeedFreshRender WITHOUT contentRegionCleared means the parent content area
  // was repainted without leaving stale pixels for descendants. Setting ancestorCleared
  // there would cause children to re-fill, overwriting border cells at boundaries.
  // When this node has backgroundColor, its renderBox fill covers any stale
  // pixels from ancestor clears — so children don't need ancestorCleared.
  let childAncestorCleared = contentRegionCleared || (ancestorCleared && !getEffectiveBg(props))

  // Propagate ancestor layout change to children: if this node or any ancestor
  // had layoutChangedThisFrame, children must not be skipped even if their own
  // flags are clean — their pixels in the cloned buffer are at wrong positions.
  const childAncestorLayoutChanged =
    isCurrentEpoch(node, node.layoutChangedThisFrame) || !!ancestorLayoutChanged

  // Override child flags when sticky force refresh is active — all first-pass
  // children must re-render fresh (matching the scroll container pattern).
  if (stickyForceRefresh) {
    childHasPrev = false
    childAncestorCleared = false
  }

  // Multi-pass rendering to match CSS paint order:
  // 1. Normal-flow children (skip sticky and absolute)
  // 2. Sticky children at computed positions (on top of normal-flow)
  // 3. Absolute children on top of everything
  //
  // This ensures absolute children's pixels (bg fills, text) are never
  // overwritten by normal-flow siblings' clearNodeRegion/render.
  //
  // Pre-scan: detect if any non-absolute, non-sticky sibling is dirty. When
  // true, absolute children in the third pass must force-repaint because the
  // first pass may have overwritten their pixels in the cloned buffer.
  let hasAbsoluteChildren = false

  // Sibling-overlap dirtying. CSS paint order is DOM order: sibling N's
  // pixels appear ON TOP of sibling N-1's pixels at any overlap. Fresh
  // renders preserve this naturally because every child paints. Incremental
  // renders break it when sibling N is clean (skipped) but sibling N-1
  // re-renders — sibling N-1's painting wipes sibling N's pixels in the
  // cloned buffer, and the (skipped) sibling N never restores them.
  //
  // The fix: pre-scan the first-pass children. Any child whose rect
  // intersects an EARLIER first-pass child that will re-render must also
  // re-render. We propagate this forward in a single linear pass: if child
  // i will render, every later j>i with overlapping rect is forced to
  // render too. (Transitive: if j is forced and k>j overlaps j, k is also
  // forced — handled by checking all earlier-rendered indices.)
  //
  // Real-world repro: km-tui Board layout where the column container
  // (overflow="scroll" with bottom scroll indicator at row N) ends up 1
  // row taller than its allotted space. The column's row N overlaps the
  // bottom-bar's row N. On cursor move, only the column re-renders; its
  // scroll indicator overwrites the bottom-bar's "MEM 📋 NNN" text without
  // the bottom-bar repainting to restore it. STRICT_OUTPUT mismatches at
  // (col, N) char='M' vs ' '. See bead km-all.fix-sweep-strict-cluster.
  //
  // Known gap: a later sibling that renders for its own reasons (willRender[j]
  // already true) is not overlap-forced. It keeps hasPrevBuffer, so its clean
  // descendants under the earlier sibling's new paint stay on the fast path.
  // See LESSONS.md "A Scroll Indicator Painted Outside Its Clip" (2026-09-28).
  const firstPassChildren: AgNode[] = []
  for (const child of node.children) {
    const childProps = child.props as BoxProps
    if (childProps.position === "absolute") {
      hasAbsoluteChildren = true
      continue
    }
    if (hasStickyChildren && childProps.position === "sticky") {
      continue
    }
    firstPassChildren.push(child)
  }

  // Determine which children are "going to render" (skip-path miss) and
  // forward-propagate force-render to overlapping later siblings.
  const willRender: boolean[] = firstPassChildren.map(
    (child) => !canSkipChildSubtree(child, childHasPrev, childAncestorLayoutChanged),
  )
  // Only do overlap propagation when we have prev buffer state (otherwise
  // the canSkipChildSubtree check returns false for everything anyway and
  // the forward propagation is a no-op).
  if (childHasPrev) {
    // The "paint extent" of a child is the union of its boxRect with any
    // descendant boxRect that overflows it. Using boxRect alone misses the
    // case where a deeper descendant (e.g. a column inside a board) extends
    // beyond its parent's rect into a great-aunt's territory. We compute
    // clipped paint/cleanup extent lazily through the shared per-pass memo.
    // Readers never repeat the walk, including for clean skipped branches.
    for (let i = 0; i < firstPassChildren.length; i++) {
      if (!willRender[i]) continue
      const childI = firstPassChildren[i]
      if (!childI) {
        throw new Error(
          `Paint extent child at index ${i}: expected a node within the first-pass children array`,
        )
      }
      if (!passState) throw new Error("Forward overlap requires the rendering pass carrier")
      const parentState: PaintState = { scrollOffset, clipBounds, pass: 0, order: 0 }
      const childIndex = node.children.indexOf(childI)
      const childState = paintChildren(node, parentState, passState)[childIndex]
      if (!childState) throw new Error(`Forward overlap child ${childIndex} has no paint state`)
      const ei = subtreePaintExtent(childI, childState, passState)
      if (!ei || ei.width <= 0 || ei.height <= 0) continue
      for (let j = i + 1; j < firstPassChildren.length; j++) {
        if (willRender[j]) continue
        // Use the later sibling's boxRect (cheap) for the receiver side —
        // any descendant of j inside its boxRect is at risk of being
        // overwritten by i's paint extent. Descendants of j that overflow
        // j wouldn't be at the row painted by i unless they're also inside
        // ei — and our recursion-from-i covers any descendant of j that ALSO
        // happens to fall within ei. We don't need j's full subtree extent.
        const childJ = firstPassChildren[j]
        if (!childJ) {
          throw new Error(
            `Overlap sibling at index ${j}: expected a node within the first-pass children array`,
          )
        }
        const rj = childJ.boxRect
        if (!rj || rj.width <= 0 || rj.height <= 0) continue
        const overlapX = ei.x < rj.x + rj.width && rj.x < ei.x + ei.width
        const overlapY = ei.y < rj.y + rj.height && rj.y < ei.y + ei.height
        if (overlapX && overlapY) {
          willRender[j] = true
          if (instr.enabled) instr.stats.siblingOverlapForced++
        }
      }
    }
  }

  // First pass: render normal-flow children in DOM order.
  for (let i = 0; i < firstPassChildren.length; i++) {
    if (!willRender[i]) {
      if (instr.enabled) instr.stats.nodesSkipped++
      continue
    }
    const child = firstPassChildren[i]
    if (!child) {
      throw new Error(
        `Render child at index ${i}: expected a node within the first-pass children array`,
      )
    }

    // For overlap-forced children (clean by their own flags but overlapped
    // by an earlier-rendered sibling) we must NOT trust the cloned buffer
    // at their position — the earlier sibling has just painted there.
    // Treat them like a fresh render at their position: hasPrevBuffer=false,
    // ancestorCleared=false. This matches the second/third-pass treatment
    // for sticky/absolute children, which face the same situation.
    const ownDirty = !canSkipChildSubtree(child, childHasPrev, childAncestorLayoutChanged)
    const overlapForced = !ownDirty
    const useChildHasPrev = overlapForced ? false : childHasPrev
    const useChildAncestorCleared = overlapForced ? false : childAncestorCleared

    renderNodeToBuffer(
      child,
      buffer,
      sink,
      {
        scrollOffset,
        clipBounds: effectiveClipBounds,
        hasPrevBuffer: useChildHasPrev,
        ancestorCleared: useChildAncestorCleared,
        bufferIsCloned,
        ancestorLayoutChanged: childAncestorLayoutChanged,
        inheritedBg,
        inheritedFg,
        selectableMode,
        fresh,
      },
      ctx,
      passState,
    )
  }

  // Second pass: render sticky children at their computed positions.
  // Rendered after normal-flow so they appear on top of other content.
  if (node.stickyChildren) {
    for (const sticky of node.stickyChildren) {
      const child = node.children[sticky.index]
      if (!child?.boxRect) continue

      // Calculate the scroll offset that would place the child at its sticky position.
      // stickyScrollOffset = naturalTop - renderOffset
      // This makes the child render at renderOffset instead of its natural position.
      const stickyScrollOffset = childPaintOffset(nodeState.scrollOffset, undefined, sticky)

      // Sticky children always re-render (hasPrevBuffer=false) since their
      // effective position may change between frames.
      //
      // ancestorCleared=false matches fresh render semantics: on a fresh render,
      // the buffer at sticky positions has first-pass content (not "cleared").
      // Using ancestorCleared=true would cause transparent spacer Boxes to clear
      // their region, wiping overlapping sticky headers rendered earlier in this pass.
      //
      // ancestorLayoutChanged propagated so descendants know to re-render.
      renderNodeToBuffer(
        child,
        buffer,
        sink,
        {
          scrollOffset: stickyScrollOffset,
          clipBounds: effectiveClipBounds,
          hasPrevBuffer: false,
          ancestorCleared: false,
          bufferIsCloned,
          ancestorLayoutChanged: childAncestorLayoutChanged,
          inheritedBg,
          inheritedFg,
          selectableMode,
          fresh,
        },
        ctx,
        passState,
      )
    }
  }

  // Third pass: render absolute children on top (CSS paint order)
  if (hasAbsoluteChildren) {
    for (const child of node.children) {
      const childProps = child.props as BoxProps
      if (childProps.position !== "absolute") continue

      // Both hasPrevBuffer and ancestorCleared must be false for absolute children
      // in the second pass. The buffer at the absolute child's position contains
      // first-pass content (normal-flow siblings), not "previous frame" content.
      // This is conceptually a fresh render at the absolute child's position:
      //
      // - hasPrevBuffer=false: prevents contentRegionCleared from firing.
      //   Without this, a transparent overlay (no backgroundColor) that changes
      //   (contentAreaAffected=true) would clear its entire region, wiping the
      //   normal-flow content painted in the first pass. On a fresh render,
      //   hasPrevBuffer=false prevents clearing, so this matches.
      //
      // - ancestorCleared=false: prevents transparent descendants from clearing
      //   their regions, which would also wipe first-pass content.
      renderNodeToBuffer(
        child,
        buffer,
        sink,
        {
          scrollOffset,
          clipBounds: effectiveClipBounds,
          hasPrevBuffer: false,
          ancestorCleared: false,
          bufferIsCloned,
          ancestorLayoutChanged: childAncestorLayoutChanged,
          inheritedBg,
          inheritedFg,
          selectableMode,
          fresh,
        },
        ctx,
        passState,
      )
    }
  }
}

// ============================================================================
// Subtree Paint Extent
// ============================================================================

/** Memo entries belong only to this rendering pass and the painter's dispatch. */
function paintMemoEntry(
  node: AgNode,
  state: PaintState,
  passState: RenderPassState,
): PaintMemoEntry {
  let entry = passState.paintMemo.get(node)
  if (!entry) {
    entry = { state }
    passState.paintMemo.set(node, entry)
  } else if (entry.state.scrollOffset !== state.scrollOffset) {
    throw new Error(`Conflicting paint projection for ${node.type} in one pass`)
  }
  return entry
}

function paintChildren(node: AgNode, state: PaintState, passState: RenderPassState): PaintState[] {
  const entry = paintMemoEntry(node, state, passState)
  if (!entry.children) {
    entry.children = paintChildStates(node, state.scrollOffset, state.clipBounds)
    // Linear index construction once per parent; emitter scans only its earlier
    // prefix, rather than paying again to reject every later sibling slot.
    entry.paintOrder = new Array<number>(entry.children.length)
    for (const [i, childState] of entry.children.entries()) entry.paintOrder[childState.order] = i
  }
  return entry.children
}

/** A node's own current paint as the painter places it: its rectangle projected
 * by the threaded offset and clipped to the clip it paints under. Null when the
 * node paints nothing itself (no rectangle, hidden, display none, no layout
 * node, or a Box with neither background nor border). The own term of
 * subtreePaintExtent, and the whole extent of a childless unchanged node. */
function ownPaintRect(node: AgNode, state: PaintState): Rect | null {
  const props = node.props as BoxProps
  const own = node.boxRect
  if (!own || node.hidden || props.display === "none") return null
  const paints =
    node.layoutNode && (node.type !== "silvery-box" || getEffectiveBg(props) || props.borderStyle)
  return paints
    ? intersectPaintRect(projectPaintRect(own, state.scrollOffset), state.clipBounds)
    : null
}

/** Lazy one-derivation bound. Store in this node's layout frame; project at the
 * reader. Child scroll/sticky transforms use the same helper as dispatch. */
function subtreePaintExtent(
  node: AgNode,
  state: PaintState,
  passState: RenderPassState,
): Rect | null {
  const entry = paintMemoEntry(node, state, passState)
  if (entry.extent !== undefined) return entry.extent
  if (passState.prewalkActive) passState.detectorCounts.prewalkExtentDerivations++
  const props = node.props as BoxProps
  if (!node.boxRect || node.hidden || props.display === "none") return (entry.extent = null)
  const projectedOwn = ownPaintRect(node, state)
  let extent = projectedOwn ? projectPaintRect(projectedOwn, -state.scrollOffset) : null
  // Preserve the old cleanup footprint, including changed transparent boxes.
  if (node.prevLayout && isCurrentEpoch(node, node.layoutChangedThisFrame)) {
    const projected = intersectPaintRect(
      projectPaintRect(node.prevLayout, state.scrollOffset),
      state.clipBounds,
    )
    extent = unionPaintRects(
      extent,
      projected ? projectPaintRect(projected, -state.scrollOffset) : null,
    )
  }
  const children = paintChildren(node, state, passState)
  for (const [i, child] of node.children.entries()) {
    const childState = children[i]
    if (!childState) throw new Error(`Missing child paint state ${i}`)
    const sub = subtreePaintExtent(child, childState, passState)
    if (sub) {
      extent = unionPaintRects(
        extent,
        projectPaintRect(sub, childState.scrollOffset - state.scrollOffset),
      )
    }
  }
  return (entry.extent = extent)
}

type PaintAncestor = { node: AgNode; state: PaintState; branchIndex: number }

function overlapsEarlierPainter(
  rect: Rect,
  path: PaintAncestor[],
  opaqueIndex: number,
  passState: RenderPassState,
): boolean {
  for (let level = path.length - 1; level >= opaqueIndex; level--) {
    const ancestor = path[level]
    if (!ancestor) throw new Error(`Missing paint ancestor ${level}`)
    const childStates = paintChildren(ancestor.node, ancestor.state, passState)
    const branchState = childStates[ancestor.branchIndex]
    if (!branchState) throw new Error("Missing emitting branch paint state")
    const paintOrder = paintMemoEntry(ancestor.node, ancestor.state, passState).paintOrder
    if (!paintOrder) throw new Error("Missing earlier-painter index")
    for (let earlier = 0; earlier < branchState.order; earlier++) {
      const i = paintOrder[earlier]
      if (i === undefined) throw new Error(`Missing earlier paint index ${earlier}`)
      const sibling = ancestor.node.children[i]
      const siblingState = childStates[i]
      if (!sibling || !siblingState) throw new Error(`Missing sibling paint state ${i}`)
      passState.detectorCounts.prewalkRectChecks++
      const layoutChanged = isCurrentEpoch(sibling, sibling.layoutChangedThisFrame)
      // A childless sibling whose layout did not change: subtreePaintExtent adds
      // the old rectangle only for a layout change this frame and unions only
      // children, so its extent is exactly ownPaintRect. Test that; build no
      // child states, memo entry or extent for it (the CTO's second re-slice).
      if (!layoutChanged && sibling.children.length === 0) {
        const own = ownPaintRect(sibling, siblingState)
        if (own && paintRectsIntersect(own, rect)) return true
        continue
      }
      // A sibling whose painter clips its children on both axes (childClipAxes,
      // the resolution childPaintClip applies) keeps its descendants' paint
      // inside its own unchanged rectangle. Reject a disjoint clean subtree
      // before deriving every descendant's extent (the approved own-rectangle
      // cost re-slice). One visible axis (overflow="hidden" overflowY="visible")
      // lets descendants paint past the rectangle, so it takes the derivation.
      const clips = childClipAxes(sibling)
      if (clips.x && clips.y && sibling.boxRect && !layoutChanged) {
        const own = intersectPaintRect(
          projectPaintRect(sibling.boxRect, siblingState.scrollOffset),
          siblingState.clipBounds,
        )
        if (!own || !paintRectsIntersect(own, rect)) continue
      }
      const extent = subtreePaintExtent(sibling, siblingState, passState)
      if (
        extent &&
        paintRectsIntersect(projectPaintRect(extent, siblingState.scrollOffset), rect)
      ) {
        return true
      }
    }
  }
  return false
}

/** One entry prewalk along dirty paths, not a walk at each node's render visit.
 * It finds a clear inside the nearest opaque ancestor that would erase an
 * earlier sibling's paint, and marks that ancestor SUBTREE | DESC_OVERFLOW so
 * its fill and fresh-child cascade repaint the earlier paint first. Two clears
 * qualify: a node's current-region clear (mayClearOwnRegion holds, over
 * currentClearRect, the rectangle clearNodeRegion writes, clamped to the
 * inherited-background source inheritedBgSource names), and a retreating
 * node's excess strips (excessClearRects). The walk's sibling-overlap pass
 * repaints only LATER siblings, so an earlier one is this prewalk's (26485).
 * Bounds are derived only when a clear or forward overlap reader needs them.
 * Memoized extent derivation is O(touched nodes). Detector work is the sum of
 * emitter ancestry and earlier-sibling scans; many no-hit sibling emitters can
 * be quadratic. First hit marks the opaque ancestor, subsuming later scans. */
function prepareExcessRepaint(
  node: AgNode,
  state: PaintState,
  passState: RenderPassState,
  path: PaintAncestor[],
  inheritedOpaque: AgNode | null = null,
  inheritedSource: AgNode | null = null,
): void {
  if (node.hidden || (node.props as BoxProps).display === "none") return
  // Already-marked opaque fill/fresh-child cascade covers the remaining dirty
  // descendants. Do not repeat their emitter ancestry/sibling searches.
  if (inheritedOpaque && isDirty(inheritedOpaque, DESC_OVERFLOW_BIT)) return
  if (node.boxRect) {
    // Find the nearest inherited opaque ancestor once, never climb above it.
    let opaqueIndex = path.length - 1
    while (opaqueIndex >= 0) {
      const ancestor = path[opaqueIndex]?.node
      if (ancestor?.type === "silvery-box" && getEffectiveBg(ancestor.props as BoxProps)) break
      opaqueIndex--
    }
    const opaque = opaqueIndex >= 0 ? path[opaqueIndex]?.node : undefined
    // A stable transparent node can erase earlier paint when it clears its
    // current region. The writer and this detector use the same rectangle,
    // including the inherited background source (which may be a theme node).
    const clearCandidate =
      node.layoutNode &&
      mayClearOwnRegion({
        hasBgColor: !!getEffectiveBg(node.props as BoxProps),
        contentDirty: isDirty(node, CONTENT_BIT),
        stylePropsDirty: isDirty(node, STYLE_PROPS_BIT),
        layoutChanged: isCurrentEpoch(node, node.layoutChangedThisFrame),
        childrenDirty: isDirty(node, CHILDREN_BIT),
        childPositionChanged: hasChildPositionChanged(node),
        bgDirty: isDirty(node, BG_BIT),
        absoluteChildMutated: isDirty(node, ABS_CHILD_BIT),
        descendantOverflowChanged: isDirty(node, DESC_OVERFLOW_BIT),
      })
    if (clearCandidate && opaque?.boxRect && !isDirty(opaque, DESC_OVERFLOW_BIT)) {
      const rect = currentClearRect(
        node,
        node.boxRect,
        state.scrollOffset,
        state.clipBounds,
        inheritedSource?.boxRect ?? null,
      )
      if (rect && overlapsEarlierPainter(rect, path, opaqueIndex, passState)) {
        markDirty(opaque, SUBTREE_BIT | DESC_OVERFLOW_BIT)
        return
      }
    }

    // Residual: no opaque ancestor or outside-opaque overflow retains existing
    // cleanup and STRICT's loud mismatch. See both 26485 test.fails rows.
    if (
      node.prevLayout &&
      isCurrentEpoch(node, node.layoutChangedThisFrame) &&
      hasExcessClearRetreat(node.prevLayout, node.boxRect) &&
      opaque?.boxRect &&
      !isDirty(opaque, DESC_OVERFLOW_BIT)
    ) {
      const strips = excessClearRects(
        node.prevLayout,
        node.boxRect,
        node.parent,
        opaque.boxRect,
        state.scrollOffset,
        state.clipBounds,
      )
      const projectedOpaque = projectPaintRect(opaque.boxRect, state.scrollOffset)
      const opaqueClip: ClipBounds = {
        left: projectedOpaque.x,
        right: projectedOpaque.x + projectedOpaque.width,
        top: projectedOpaque.y,
        bottom: projectedOpaque.y + projectedOpaque.height,
      }
      for (const rawStrip of strips) {
        const strip = intersectPaintRect(rawStrip, opaqueClip)
        if (!strip) continue
        if (overlapsEarlierPainter(strip, path, opaqueIndex, passState)) {
          markDirty(opaque, SUBTREE_BIT | DESC_OVERFLOW_BIT)
          return
        }
      }
    }
  }
  if (!isDirty(node, SUBTREE_BIT)) return
  const childOpaque =
    node.type === "silvery-box" && getEffectiveBg(node.props as BoxProps) ? node : inheritedOpaque
  const childSource = inheritedBgSource(node) ? node : inheritedSource
  const children = paintChildren(node, state, passState)
  for (const [i, child] of node.children.entries()) {
    if (childOpaque && isDirty(childOpaque, DESC_OVERFLOW_BIT)) break
    if (!isDirty(child, SUBTREE_BIT) && !isCurrentEpoch(child, child.layoutChangedThisFrame)) {
      continue
    }
    const childState = children[i]
    if (!childState) throw new Error(`Missing dirty child paint state ${i}`)
    path.push({ node, state, branchIndex: i })
    prepareExcessRepaint(child, childState, passState, path, childOpaque, childSource)
    path.pop()
  }
}

// ============================================================================
// Dirty Set Pre-Check (Phase 4)
// ============================================================================

/**
 * O(1) pre-check: can we skip calling renderNodeToBuffer() on this child entirely?
 *
 * This is the Phase 4 "dirty set rendering" optimization. Instead of calling
 * renderNodeToBuffer() on every child (which checks canSkipEntireSubtree and
 * returns early for clean nodes), we skip the function call entirely for
 * subtrees with no dirty descendants.
 *
 * The pre-check is CONSERVATIVE: it only skips when we're certain the subtree
 * is clean. False negatives (calling renderNodeToBuffer unnecessarily) are
 * harmless — the existing canSkipEntireSubtree check inside handles them.
 *
 * Key insight: subtreeDirtyEpoch is propagated from every dirty node to the
 * root by markSubtreeDirty (reconciler) and propagateLayout (layout phase).
 * If subtreeDirtyEpoch !== currentEpoch, no descendant is dirty. Combined
 * with layoutChangedThisFrame (set by layout phase but NOT included in
 * subtreeDirtyEpoch on self — only on parent), this covers all dirty paths.
 */
function canSkipChildSubtree(
  child: AgNode,
  childHasPrev: boolean,
  childAncestorLayoutChanged: boolean,
): boolean {
  // Can't skip without a previous buffer (first render or dimension change)
  if (!childHasPrev) return false
  // Ancestor layout change forces re-render at new position
  if (childAncestorLayoutChanged) return false
  // Any descendant dirty (includes own flags via markSubtreeDirty)
  if (isDirty(child, SUBTREE_BIT)) return false
  // Own layout changed (layout phase sets this but only propagates
  // subtreeDirtyEpoch to PARENT, not self)
  if (isCurrentEpoch(child, child.layoutChangedThisFrame)) return false
  // Defensive: scroll offset changed without dirty propagation
  if (child.scrollState && child.scrollState.offset !== child.scrollState.prevOffset) return false
  return true
}

/**
 * Tier 1 buffer-shift is valid only when the previous buffer is a pure
 * previous-scroll-position image of the current tree. If child content/layout
 * is dirty in the same frame, shifting old pixels can preserve stale text at
 * new viewport positions. Scroll phase marks the container itself subtree-dirty
 * for offset/range changes, so inspect children to distinguish pure scroll from
 * scroll-plus-descendant-mutation.
 */
function hasDirtyScrollDescendant(node: AgNode): boolean {
  for (const child of node.children) {
    if (isAnyDirty(child)) return true
    if (isCurrentEpoch(child, child.layoutChangedThisFrame)) return true
  }
  return false
}

// ============================================================================
// Helpers
// ============================================================================

/**
 * Clear dirty flags on the current node only (no recursion).
 * Used after rendering a node to reset its flags.
 *
 * With epoch-stamped flags, this is only needed when a subtree is SKIPPED
 * by the fast path (clearDirtyFlags on skipped subtrees) or for the
 * render-phase-adapter. The normal render path relies on
 * advanceRenderEpoch(root) to expire this tree's flags at once — O(1) instead
 * of O(N).
 */
function clearNodeDirtyFlags(node: AgNode): void {
  node.dirtyBits = 0
  node.dirtyEpoch = INITIAL_EPOCH
  node.layoutChangedThisFrame = INITIAL_EPOCH
}

/**
 * Clear dirty flags on a subtree that was skipped during incremental rendering.
 */
function clearDirtyFlags(node: AgNode): void {
  clearNodeDirtyFlags(node)
  for (const child of node.children) {
    if (child.layoutNode) {
      clearDirtyFlags(child)
    } else {
      // Virtual text children also need flags cleared — they're rendered by
      // their parent's collectTextContent(), not by renderNodeToBuffer().
      clearVirtualTextFlags(child)
    }
  }
}

/**
 * Clear dirty flags on a virtual text node and its descendants.
 * Virtual text nodes (no layoutNode) are rendered by their parent layout
 * ancestor via collectTextContent(). Their dirty flags must be cleared
 * after the parent renders, otherwise stale subtreeDirty blocks
 * markSubtreeDirty() propagation on future updates.
 */
function clearVirtualTextFlags(node: AgNode): void {
  clearNodeDirtyFlags(node)
  for (const child of node.children) {
    clearVirtualTextFlags(child)
  }
}

/**
 * Check if any child's position changed since last render (sibling shift).
 * Checked even when subtreeDirty=true because subtreeDirty only means
 * descendants are dirty, not that this container's gap regions need clearing.
 */
function hasChildPositionChanged(node: AgNode): boolean {
  for (const child of node.children) {
    if (child.boxRect && child.prevLayout) {
      if (child.boxRect.x !== child.prevLayout.x || child.boxRect.y !== child.prevLayout.y) {
        return true
      }
    }
  }
  return false
}

// hasDescendantOverflowChanged and _checkDescendantOverflow removed in Phase 3b:
// Now cached as descendantOverflowChangedEpoch on AgNode, computed during layout phase.

/**
 * Check if any descendant has an explicit backgroundColor.
 *
 * Used by the bgOnlyChange fast path: fillBg() updates ALL cells in the region
 * with the parent's bg. If a descendant has its own bg, those cells would be
 * incorrectly overwritten (the descendant is clean and won't re-render to fix it).
 *
 * Only checks Box nodes with explicit backgroundColor or effective bg from theme.
 * Text nodes with backgroundColor are also checked since they render their own bg.
 * Stops at first match (early exit).
 *
 * Performance: walks the child tree, but only runs when bgOnlyChange is true
 * (bg changed, no other flags). This is the cursor-move hot path where trees
 * are typically small (card contents: ~5-20 nodes).
 */
function hasDescendantWithBg(node: AgNode): boolean {
  for (const child of node.children) {
    if (getEffectiveBg(child.props as BoxProps)) return true
    if (child.children.length > 0 && hasDescendantWithBg(child)) return true
  }
  return false
}

/**
 * Compute clip bounds for a container's children by insetting for border+padding,
 * then intersecting with parent clip bounds.
 */
// ============================================================================
// Region Clearing
// ============================================================================

/**
 * Clear overflow regions: areas where children's prevLayouts extended beyond
 * this node's rect. Called when childOverflowChanged detected stale overflow.
 *
 * clearNodeRegion handles the node's own rect. This function handles the
 * overflow area — pixels that a child rendered OUTSIDE the parent's rect
 * in a previous frame (via overflow:visible behavior). When the child shrinks,
 * those pixels become stale in the cloned buffer.
 *
 * Clears each child's overflow extent, clipped to buffer bounds.
 */
/**
 * Does this node paint pixels of its OWN that can go stale when its prevLayout
 * overflowed an ancestor and then retreated?
 *
 * Only a bg-less, theme-less box paints nothing — everything else (text glyphs,
 * bg/themed boxes, viewport, island) fills cells. The descendant-overflow clear
 * writes `clearBg` into a retreating descendant's vacated overflow cells; that is
 * only correct where THIS subtree actually painted them. A transparent box's
 * overflow cells show whatever a sibling/ancestor painted (the clone already
 * holds it), so gating the clear on this predicate stops the clear from nulling a
 * sibling's bg. See `clearDescendantOverflowRegions` and @si/render/20598.
 */
function nodeEmitsOwnPixels(node: AgNode): boolean {
  if (node.type === "silvery-box") return !!getEffectiveBg(node.props as BoxProps)
  return true
}

/**
 * Clear areas where descendants' previous layouts overflowed beyond THIS node's rect.
 * Only clears OUTSIDE the node's rect — interior clearing is handled by clearNodeRegion
 * and renderBox. Recursive: follows subtreeDirty paths to find all overflowing descendants.
 */
function clearDescendantOverflowRegions(
  node: AgNode,
  buffer: TerminalBuffer,
  sink: RenderSink,
  layout: NonNullable<AgNode["boxRect"]>,
  scrollOffset: number,
  clipBounds: ClipBounds | undefined,
  threadedInheritedBg: NodeRenderState["inheritedBg"],
): void {
  const clearBg = threadedInheritedBg.color
  const nodeRight = layout.x + layout.width
  const nodeBottom = layout.y - scrollOffset + layout.height
  const nodeLeft = layout.x
  const nodeTop = layout.y - scrollOffset

  // Start from the clip this node's children painted under, this frame's and
  // last frame's united (overflowClearClip), not the clip the node itself
  // paints under. The clear erases cells a descendant painted last frame, so
  // it stays inside the clip that bounded that paint: a hidden node's content
  // rect, a scroll node's viewport rows. A scroll node clips vertically only,
  // so its descendants still paint, and are cleared, past its left and right
  // edges. The node's own clip let an unscrolled layout box below a scroll
  // viewport clear the clean later sibling that owns that row (ag-code 19383);
  // this frame's clip alone keeps last frame's rows when the viewport shrank
  // (26846).
  _clearDescendantOverflow(
    node.children,
    buffer,
    sink,
    nodeLeft,
    nodeTop,
    nodeRight,
    nodeBottom,
    scrollOffset,
    overflowClearClip(node, clipBounds, scrollOffset),
    clearBg,
  )
}

/**
 * The clip a descendant-overflow clear narrows through at `node`: the clip its
 * children paint under this frame united with the one they painted under last
 * frame, both from the painter's rule (`childPaintClip`). The clear erases
 * cells a retreating descendant painted LAST frame. This frame's clip alone
 * misses them when the clipper shrank: a scroll container 8 rows tall in a
 * 3-row wrapper that does not clip, shrunk to 6 rows, kept its Text's rows 6
 * and 7 (26846). Both clips come from the clipper's own rule, so the clear
 * still stays off rows no frame let the descendant paint (19383). Equal when
 * the clipper did not change.
 */
function overflowClearClip(
  node: AgNode,
  inherited: ClipBounds | undefined,
  offset: number,
): ClipBounds | undefined {
  const current = childPaintClip(node, inherited, offset)
  const previous = childPaintClip(node, inherited, offset, "previous")
  if (!current || !previous) return undefined
  const union: ClipBounds = {
    top: Math.min(current.top, previous.top),
    bottom: Math.max(current.bottom, previous.bottom),
  }
  if (
    current.left !== undefined &&
    current.right !== undefined &&
    previous.left !== undefined &&
    previous.right !== undefined
  ) {
    union.left = Math.min(current.left, previous.left)
    union.right = Math.max(current.right, previous.right)
  }
  return union
}

function _clearDescendantOverflow(
  children: readonly AgNode[],
  buffer: TerminalBuffer,
  sink: RenderSink,
  nodeLeft: number,
  nodeTop: number,
  nodeRight: number,
  nodeBottom: number,
  scrollOffset: number,
  clipBounds: ClipBounds | undefined,
  clearBg: Color,
): void {
  for (const child of children) {
    // Gate the emit on nodeEmitsOwnPixels: only clear the vacated overflow of a
    // descendant that actually PAINTED it. A transparent box's overflow region
    // holds a sibling's/ancestor's painted cells (the clone already has them
    // correct), so clearing it to `clearBg` would stomp that sibling — the
    // @si/render/20598 pane-rebalance signature. Painter descendants under a
    // transparent box are still reached by the subtree-dirty recursion below, so
    // a real own-overflow (e.g. a pre-wrap TextArea line vacating cells past the
    // box edge) is still cleared.
    if (
      child.prevLayout &&
      isCurrentEpoch(child, child.layoutChangedThisFrame) &&
      nodeEmitsOwnPixels(child)
    ) {
      const prev = child.prevLayout
      const prevRight = prev.x + prev.width
      const prevBottom = prev.y - scrollOffset + prev.height
      const prevTop = prev.y - scrollOffset

      // Clear overflow to the right of the ancestor
      if (prevRight > nodeRight) {
        // Clamp horizontally to clipBounds (same discipline as the below/above
        // branches). A clip narrower than the overflow means the descendant's
        // paint was clipped there and it never painted those cells — clearing
        // them would stomp whatever a clipping ancestor's sibling owns
        // (@si/render/20989).
        const overflowX = Math.max(nodeRight, clipBounds?.left ?? 0)
        const overflowWidth = Math.min(prevRight, clipBounds?.right ?? buffer.width) - overflowX
        const overflowTop = Math.max(prevTop, clipBounds?.top ?? 0)
        const overflowBottom = Math.min(prevBottom, clipBounds?.bottom ?? buffer.height)
        if (overflowWidth > 0 && overflowBottom > overflowTop) {
          sink.emitClearRect(
            overflowX,
            overflowTop,
            overflowWidth,
            overflowBottom - overflowTop,
            clearBg,
          )
        }
      }
      // Clear overflow below the ancestor
      if (prevBottom > nodeBottom) {
        const overflowTop = Math.max(nodeBottom, clipBounds?.top ?? 0)
        const overflowBottom = Math.min(prevBottom, clipBounds?.bottom ?? buffer.height)
        const overflowX = Math.max(prev.x, clipBounds?.left ?? 0)
        const overflowWidth = Math.min(prevRight, clipBounds?.right ?? buffer.width) - overflowX
        if (overflowWidth > 0 && overflowBottom > overflowTop) {
          sink.emitClearRect(
            overflowX,
            overflowTop,
            overflowWidth,
            overflowBottom - overflowTop,
            clearBg,
          )
        }
      }
      // Clear overflow to the left of the ancestor
      if (prev.x < nodeLeft) {
        // Clamp horizontally to clipBounds (same discipline as the below/above
        // branches). When a clipping ancestor's inner-content left edge is right
        // of `prev.x`, the descendant's paint was clipped and never reached
        // those cells — clearing them would stomp a sibling of the clip
        // (@si/render/20989: the clipped status text over the sidebar divider).
        const overflowX = Math.max(prev.x, clipBounds?.left ?? 0)
        const overflowWidth = Math.min(nodeLeft, clipBounds?.right ?? buffer.width) - overflowX
        const overflowTop = Math.max(prevTop, clipBounds?.top ?? 0)
        const overflowBottom = Math.min(prevBottom, clipBounds?.bottom ?? buffer.height)
        if (overflowWidth > 0 && overflowBottom > overflowTop) {
          sink.emitClearRect(
            overflowX,
            overflowTop,
            overflowWidth,
            overflowBottom - overflowTop,
            clearBg,
          )
        }
      }
      // Clear overflow above the ancestor
      if (prevTop < nodeTop) {
        const overflowTop = Math.max(prevTop, clipBounds?.top ?? 0)
        const overflowBottom = Math.min(nodeTop, clipBounds?.bottom ?? buffer.height)
        const overflowX = Math.max(prev.x, clipBounds?.left ?? 0)
        const overflowWidth = Math.min(prevRight, clipBounds?.right ?? buffer.width) - overflowX
        if (overflowWidth > 0 && overflowBottom > overflowTop) {
          sink.emitClearRect(
            overflowX,
            overflowTop,
            overflowWidth,
            overflowBottom - overflowTop,
            clearBg,
          )
        }
      }
    }
    // Recurse into subtree-dirty children to find deeper overflows
    if (isDirty(child, SUBTREE_BIT) && child.children !== undefined) {
      // Narrow the clip when descending through a clipping child, with the
      // painter's own rule (childPaintClip): an `overflow: hidden` child bounds
      // its descendants' PAINT to its content rect, a scroll container to its
      // viewport. A descendant whose LAYOUT overflows the clearing node was
      // clipped there and never painted the overflow cells, so the clear must
      // not null cells a sibling of the clip owns: the @si/render/20989
      // divider-stomp signature (a transparent deck recursed through a pane's
      // clip to an overflowing status `<Text>`), and ag-code 19383 (an
      // unscrolled layout box below a scroll viewport blanked the status bar).
      // The clip covers this frame and last frame (overflowClearClip): the
      // cells cleared were painted last frame, under the clipper's old rect
      // when it moved or shrank (26846).
      _clearDescendantOverflow(
        child.children,
        buffer,
        sink,
        nodeLeft,
        nodeTop,
        nodeRight,
        nodeBottom,
        scrollOffset,
        overflowClearClip(child, clipBounds, scrollOffset),
        clearBg,
      )
    }
  }
}

/**
 * Clear a node's CURRENT region with inherited bg when it has no backgroundColor.
 *
 * Single responsibility: fill the node's `layout` rect with `clearBg`,
 * clipped to the parent's bounds and to the colored ancestor's bounds.
 *
 * Smell #3 (paint-clear-step2-followups) — pre-decouple, this function
 * tail-called `clearExcessArea` unconditionally. That meant excess
 * clearing could fire on a fresh buffer when contentRegionCleared=true
 * but bufferIsCloned/hasPrevBuffer were false. Post-decouple,
 * `executeRegionClearing` is the SOLE coordinator: it calls
 * `clearNodeRegion` AND `clearExcessArea` independently when their
 * respective gates are true.
 *
 * Clipping: clips to parent's boxRect (prevents overflow) and to the
 * colored ancestor's bounds (prevents bg color bleeding into siblings).
 */
function currentClearRect(
  node: AgNode,
  layout: NonNullable<AgNode["boxRect"]>,
  scrollOffset: number,
  clipBounds: ClipBounds | undefined,
  ancestorRect: Rect | null,
): Rect | null {
  const screenY = layout.y - scrollOffset

  // Clip to parent's boxRect to prevent oversized children from clearing
  // beyond their parent's bounds and bleeding inherited bg into sibling regions.
  const parentRect = node.parent?.boxRect
  const parentBottom = parentRect ? parentRect.y - scrollOffset + parentRect.height : undefined

  const clearY = clipBounds ? Math.max(screenY, clipBounds.top) : screenY
  let clearBottom = clipBounds
    ? Math.min(screenY + layout.height, clipBounds.bottom)
    : screenY + layout.height
  if (parentBottom !== undefined) {
    clearBottom = Math.min(clearBottom, parentBottom)
  }

  // Clip horizontally to clipBounds (overflow:hidden containers) and to the
  // colored ancestor's bounds (prevents inherited bg bleeding into siblings).
  let clearX = layout.x
  let clearWidth = layout.width
  if (clipBounds?.left !== undefined && clipBounds.right !== undefined) {
    if (clearX < clipBounds.left) {
      clearWidth -= clipBounds.left - clearX
      clearX = clipBounds.left
    }
    if (clearX + clearWidth > clipBounds.right) {
      clearWidth = Math.max(0, clipBounds.right - clearX)
    }
  }
  if (ancestorRect) {
    const ancestorRight = ancestorRect.x + ancestorRect.width
    const ancestorLeft = ancestorRect.x
    if (clearX < ancestorLeft) {
      clearWidth -= ancestorLeft - clearX
      clearX = ancestorLeft
    }
    if (clearX + clearWidth > ancestorRight) {
      clearWidth = Math.max(0, ancestorRight - clearX)
    }
  }

  const clearHeight = clearBottom - clearY
  return clearHeight > 0 && clearWidth > 0
    ? { x: clearX, y: clearY, width: clearWidth, height: clearHeight }
    : null
}

function clearNodeRegion(
  node: AgNode,
  sink: RenderSink,
  layout: NonNullable<AgNode["boxRect"]>,
  scrollOffset: number,
  clipBounds: ClipBounds | undefined,
  threadedInheritedBg: NodeRenderState["inheritedBg"],
): void {
  const clearBg = threadedInheritedBg.color
  const rect = currentClearRect(
    node,
    layout,
    scrollOffset,
    clipBounds,
    threadedInheritedBg.ancestorRect,
  )
  if (rect) {
    const _cellDbg2 = getCellDebug()
    if (_cellDbg2 && cellCoversPoint(_cellDbg2, rect.x, rect.y, rect.width, rect.height)) {
      const id = ((node.props as Record<string, unknown>).id as string) ?? node.type
      const msg = `CLEAR_REGION ${id} fill=${rect.x},${rect.y} ${rect.width}x${rect.height} bg=${String(clearBg)} COVERS TARGET`
      _cellDbg2.log.push(msg)
      cellLog.debug?.(msg)
    }
    sink.emitClearRect(rect.x, rect.y, rect.width, rect.height, clearBg)
  }

  // Excess-area clearing is the responsibility of executeRegionClearing —
  // see Smell #3 in paint-clear-step2-followups. clearNodeRegion no longer
  // tail-calls clearExcessArea so that Step 4 (delete clearExcessArea
  // entirely once the sectioned cleanupOps land) is a single edit site.
}

/**
 * Brand-typed witness that the four excess-clear preconditions hold:
 *   bufferIsCloned && layoutChanged && node.prevLayout != null && hasPrevBuffer
 *
 * Only constructed by `requireExcessClearGate`. `clearExcessArea` requires it
 * as its first parameter, so the wrong-order call site (excess-clear during a
 * second-pass walk where hasPrevBuffer=false but bufferIsCloned=true) cannot
 * be expressed — TypeScript narrowing forbids passing `null` where the brand
 * is required, and there is no other way to obtain a value of this type.
 *
 * Why brand instead of a plain boolean: a boolean parameter can be derived
 * incorrectly at the call site (e.g., a future refactor flattens the four
 * conditions into three and forgets the second-pass distinction). The brand
 * forces every call to flow through `requireExcessClearGate`, where the
 * derivation is centralized and audited. A second-pass dispatch site that
 * tries to call `clearExcessArea` directly will not type-check because it
 * cannot construct the gate without going through the factory, which always
 * returns null when `hasPrevBuffer === false`.
 *
 * Tracking: km-silvery.paint-clear-invariant. Promotes the runtime guard at
 * silvery 168b4989 (the `&& hasPrevBuffer` term in `needsExcessClear`) to a
 * structural invariant. The full L5 win — deleting clearExcessArea entirely
 * in favor of sectioned cleanupOps — depends on Phase 2 Steps 5/6 retiring
 * BufferSink as authoritative output (see render-plan.ts).
 */
declare const ExcessClearGateBrand: unique symbol
export type ExcessClearGate = {
  readonly [ExcessClearGateBrand]: never
  readonly prevLayout: NonNullable<AgNode["prevLayout"]>
}

/**
 * Construct an `ExcessClearGate` if and only if all four preconditions hold.
 * Returns null otherwise. This is the SOLE constructor for the brand.
 *
 * Preconditions (each enforces one structural invariant):
 *   - bufferIsCloned: there are stale pixels to clear (false for fresh buffers).
 *   - layoutChanged: the node's rect changed this frame (no shrink → no excess).
 *   - prevLayout != null: we have an old rect to compute the excess from.
 *   - hasPrevBuffer: the buffer at this node's position contains the *previous
 *     frame's* pixels (not first-pass-painted current-frame siblings — the
 *     latter is what second-pass absolute/sticky/overlap-forced dispatch sites
 *     pass with hasPrevBuffer=false). Excess-clearing on top of fresh sibling
 *     paint corrupts the in-progress frame; see km-silvery.ai-chat-incremental-mismatch.
 */
export function requireExcessClearGate(
  bufferIsCloned: boolean,
  layoutChanged: boolean,
  prevLayout: AgNode["prevLayout"],
  hasPrevBuffer: boolean,
): ExcessClearGate | null {
  if (!bufferIsCloned) return null
  if (!layoutChanged) return null
  if (prevLayout == null) return null
  if (!hasPrevBuffer) return null
  // The brand field is compile-time-only (declared as a unique symbol with
  // no runtime emission); `as ExcessClearGate` is the canonical assertion
  // pattern and is local to this single factory function.
  return { prevLayout } as unknown as ExcessClearGate
}

/**
 * Clear the excess area when a node shrinks (old bounds were larger than new).
 *
 * Requires an `ExcessClearGate` as the first parameter — only obtainable via
 * `requireExcessClearGate`, which checks the four preconditions. This makes
 * the wrong-order second-pass call site (the bug that motivated silvery
 * 168b4989) structurally unrepresentable: a caller cannot write
 * `clearExcessArea(...)` without first flowing through the factory, which
 * returns null when hasPrevBuffer=false (the second-pass case).
 *
 * Clips to the COLORED ANCESTOR's content area (not immediate parent's full
 * rect) to prevent inherited color from bleeding into sibling areas with
 * different bg.
 *
 * IMPORTANT: Uses content area (inside border/padding), not full boxRect.
 * Without this, excess clearing of a child that previously filled the parent's
 * content area will extend into the parent's border row, overwriting border
 * chars.
 */
function clearExcessArea(
  gate: ExcessClearGate,
  node: AgNode,
  sink: RenderSink,
  layout: NonNullable<AgNode["boxRect"]>,
  scrollOffset: number,
  clipBounds: ClipBounds | undefined,
  inherited: NodeRenderState["inheritedBg"],
): void {
  const rects = excessClearRects(
    gate.prevLayout,
    layout,
    node.parent,
    inherited.ancestorRect,
    scrollOffset,
    clipBounds,
  )
  for (const rect of rects) {
    sink.emitClearRect(rect.x, rect.y, rect.width, rect.height, inherited.color)
  }
}
