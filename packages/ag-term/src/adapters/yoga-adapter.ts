/**
 * Yoga Layout Engine Adapter
 *
 * Wraps yoga-wasm-web to implement the LayoutEngine interface.
 */

import type {
  Align,
  Direction,
  Display,
  Edge,
  FlexDirection,
  Gutter,
  Justify,
  Overflow,
  PositionType,
  Wrap,
  Yoga,
  Node as YogaNode,
} from "yoga-wasm-web"
import type { FitWidthLane, LayoutNode, MeasureFunc, MeasureMode } from "@silvery/ag/layout-types"
import type {
  AlignValue,
  DirectionValue,
  DisplayValue,
  EdgeValue,
  EngineCapabilities,
  FlexDirectionValue,
  GutterValue,
  JustifyValue,
  LayoutConstants,
  LayoutEngine,
  MeasureModeValue,
  OverflowValue,
  PositionTypeValue,
  WrapValue,
} from "../layout-engine"

/**
 * Capabilities advertised by the yoga adapter.
 *
 * **All flags stay `false`.** yoga's WASM boundary doesn't expose the inter-pass
 * child-style mutation hook that engine-native container queries, fitWidth, and the
 * cq*-unit / style-math-function primitives require. Consumers that need those
 * primitives must switch to flexily via `SILVERY_ENGINE=flexily` or
 * `ensureDefaultLayoutEngine("flexily")`.
 *
 * The existing CSS-flexbox surface (Box/Text declarative props, useResponsiveBoxProps,
 * etc.) remains FULLY SUPPORTED under yoga — only the reframe's new primitives are gated.
 */
const YOGA_CAPABILITIES: EngineCapabilities = Object.freeze({
  containerQueries: false, // yoga has no CQ resolution; flexily-only
  containSize: false, // yoga has no contain:size; flexily-only
  containerQueryUnits: false, // yoga has no cq* parser; flexily-only
  fitWidth: false, // yoga has no fitWidth Box prop; flexily-only
  styleMathFunctions: false, // yoga has no late-bound math; flexily-only
  childStyleMutation: false, // yoga's WASM boundary blocks the hook
})

// ============================================================================
// Yoga Node Adapter
// ============================================================================

/**
 * Wraps a Yoga node to implement LayoutNode interface.
 */
class YogaNodeAdapter implements LayoutNode {
  private node: YogaNode
  private yoga: Yoga
  private hasMeasureFunc = false

  constructor(node: YogaNode, yoga: Yoga) {
    this.node = node
    this.yoga = yoga
  }

  /** Get the underlying Yoga node (for tree operations) */
  getYogaNode(): YogaNode {
    return this.node
  }

  // Tree operations
  insertChild(child: LayoutNode, index: number): void {
    const yogaChild = (child as YogaNodeAdapter).getYogaNode()
    this.node.insertChild(yogaChild, index)
  }

  removeChild(child: LayoutNode): void {
    const yogaChild = (child as YogaNodeAdapter).getYogaNode()
    this.node.removeChild(yogaChild)
  }

  free(): void {
    this.node.free()
  }

  // Measure function
  setMeasureFunc(measureFunc: MeasureFunc): void {
    this.hasMeasureFunc = true
    this.node.setMeasureFunc((width, widthMode, height, heightMode) => {
      const widthModeStr = this.measureModeToString(widthMode)
      const heightModeStr = this.measureModeToString(heightMode)
      return measureFunc(width, widthModeStr, height, heightModeStr)
    })
  }

  // Dirty tracking - forces layout recalculation
  // Yoga only allows markDirty() on leaf nodes with measure functions
  markDirty(): void {
    if (this.hasMeasureFunc) {
      this.node.markDirty()
    }
  }
  isDirty(): boolean {
    return this.node.isDirty()
  }

  /**
   * Yoga's numeric measure mode → our string mode.
   *
   * The catch-all is `throw`, not `"undefined"`. Yoga has exactly three modes
   * and `min-content` is not among them, so an unrecognized value means the
   * engine handed us a mode this adapter does not model — a wasm/binding
   * version skew, or a `min-content` measurement that only flexily can serve.
   * Mapping that to `"undefined"` would silently downgrade one width mode into
   * another and produce a plausible wrong layout instead of an error.
   */
  private measureModeToString(mode: number): MeasureMode {
    if (mode === this.yoga.MEASURE_MODE_EXACTLY) return "exactly"
    if (mode === this.yoga.MEASURE_MODE_AT_MOST) return "at-most"
    if (mode === this.yoga.MEASURE_MODE_UNDEFINED) return "undefined"
    throw new Error(
      `yoga adapter: unrecognized measure mode ${String(mode)} (known: ` +
        `${String(this.yoga.MEASURE_MODE_UNDEFINED)}=undefined, ` +
        `${String(this.yoga.MEASURE_MODE_EXACTLY)}=exactly, ` +
        `${String(this.yoga.MEASURE_MODE_AT_MOST)}=at-most). ` +
        `min-content sizing is flexily-only — run with SILVERY_ENGINE=flexily.`,
    )
  }

  // Dimension setters
  private length(
    prop: "width" | "height" | "minWidth" | "minHeight" | "maxWidth" | "maxHeight" | "flexBasis",
    value: number | string,
  ): number | string {
    if (typeof value === "number") return value
    const input = value.trim()
    if (input === "auto" && (prop === "width" || prop === "height" || prop === "flexBasis")) {
      return input
    }
    // Both keywords map to auto here; pipeline/measure-phase.ts gives fit-content and snug-content their rules.
    if (prop === "width" && (input === "fit-content" || input === "snug-content")) return "auto"
    // Height fit-content is measured by Silvery's pre-layout polyfill.
    if (prop === "height" && input === "fit-content") return "auto"
    const percent = /^([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)%$/i.exec(input)
    if (percent && Number.isFinite(Number(percent[1])) && Number(percent[1]) >= 0) {
      return `${Number(percent[1])}%`
    }
    throw new TypeError(
      `${prop}: ${JSON.stringify(value)} — Yoga accepts a number, a valid N% or a supported keyword; ` +
        `use SILVERY_ENGINE=flexily for other length strings.`,
    )
  }

  setWidth(value: number | string): void {
    this.node.setWidth(this.length("width", value))
  }
  setWidthPercent(value: number): void {
    this.node.setWidthPercent(value)
  }
  setWidthAuto(): void {
    this.node.setWidthAuto()
  }
  setWidthFitContent(): void {
    // Yoga has no fit-content; pipeline/measure-phase.ts adds its shrink-to-longest-line meaning.
    this.node.setWidthAuto()
  }
  setWidthSnugContent(): void {
    // Yoga has no snug-content; pipeline/measure-phase.ts runs its fit-snug search.
    this.node.setWidthAuto()
  }
  setHeight(value: number | string): void {
    this.node.setHeight(this.length("height", value))
  }
  setHeightPercent(value: number): void {
    this.node.setHeightPercent(value)
  }
  setHeightAuto(): void {
    this.node.setHeightAuto()
  }
  setMinWidth(value: number | string): void {
    this.node.setMinWidth(this.length("minWidth", value))
  }
  setMinWidthPercent(value: number): void {
    this.node.setMinWidthPercent(value)
  }
  setMinHeight(value: number | string): void {
    this.node.setMinHeight(this.length("minHeight", value))
  }
  setMinHeightPercent(value: number): void {
    this.node.setMinHeightPercent(value)
  }
  setMaxWidth(value: number | string): void {
    this.node.setMaxWidth(this.length("maxWidth", value))
  }
  setMaxWidthPercent(value: number): void {
    this.node.setMaxWidthPercent(value)
  }
  setMaxHeight(value: number | string): void {
    this.node.setMaxHeight(this.length("maxHeight", value))
  }
  setMaxHeightPercent(value: number): void {
    this.node.setMaxHeightPercent(value)
  }

  // Flex properties
  setFlexGrow(value: number): void {
    this.node.setFlexGrow(value)
  }
  setFlexShrink(value: number): void {
    this.node.setFlexShrink(value)
  }
  setFlexBasis(value: number | string): void {
    this.node.setFlexBasis(this.length("flexBasis", value))
  }
  setFlexBasisPercent(value: number): void {
    this.node.setFlexBasisPercent(value)
  }
  setFlexBasisAuto(): void {
    this.node.setFlexBasisAuto()
  }
  setFlexDirection(direction: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded FlexDirection type
    this.node.setFlexDirection(direction as FlexDirection)
  }
  setFlexWrap(wrap: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Wrap type
    this.node.setFlexWrap(wrap as Wrap)
  }

  // Alignment
  setAlignItems(align: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Align type
    this.node.setAlignItems(align as Align)
  }
  setAlignSelf(align: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Align type
    this.node.setAlignSelf(align as Align)
  }
  setAlignContent(align: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Align type
    this.node.setAlignContent(align as Align)
  }
  setJustifyContent(justify: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Justify type
    this.node.setJustifyContent(justify as Justify)
  }

  // Spacing
  /** Yoga has no math grammar; a string is a typed refusal naming the fix. */
  private requireNumber(prop: string, value: number | string): number {
    if (typeof value === "number") return value
    throw new TypeError(
      `${prop}: ${JSON.stringify(value)} — Yoga accepts numeric cells only; ` +
        `use SILVERY_ENGINE=flexily for length math.`,
    )
  }

  /**
   * Same acceptance the setters apply, evaluated before any mutation runs.
   * Offsets keep Yoga's N% branch (setPosition); every other length is
   * numeric-only.
   */
  validateLength(prop: string, value: string): void {
    if (prop === "top" || prop === "left" || prop === "right" || prop === "bottom") {
      const percent = /^([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)%$/i.exec(value.trim())
      if (percent && Number.isFinite(Number(percent[1]))) return
      throw new TypeError(
        `${prop}: ${JSON.stringify(value)} — Yoga accepts numeric cells or a valid N% offset; ` +
          `use SILVERY_ENGINE=flexily for length math.`,
      )
    }
    this.requireNumber(prop, value)
  }

  /**
   * Yoga has no length grammar, so it cannot resolve a string spacing length
   * for intrinsic measurement. Throw loudly, naming the engine, instead of
   * guessing a number (#30346).
   */
  intrinsicSpacing(prop: string, value: string, _queryInlineSize: number): number {
    throw new TypeError(
      `${prop}: ${JSON.stringify(value)} — the yoga engine has no length grammar to resolve a string ` +
        `spacing prop for intrinsic measurement; use numeric spacing or use SILVERY_ENGINE=flexily.`,
    )
  }

  setPadding(edge: number, value: number | string): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Edge type
    this.node.setPadding(edge as Edge, this.requireNumber("padding", value))
  }
  setMargin(edge: number, value: number | string): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Edge type
    this.node.setMargin(edge as Edge, this.requireNumber("margin", value))
  }
  setMarginAuto(edge: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Edge type
    this.node.setMarginAuto(edge as Edge)
  }
  setBorder(edge: number, value: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Edge type
    this.node.setBorder(edge as Edge, value)
  }
  setGap(gutter: number, value: number | string): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Gutter type
    this.node.setGap(gutter as Gutter, this.requireNumber("gap", value))
  }

  // Display & Position
  setDisplay(display: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Display type
    this.node.setDisplay(display as Display)
  }
  setPositionType(positionType: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded PositionType type
    this.node.setPositionType(positionType as PositionType)
  }
  setPosition(edge: number, value: number | string): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Edge type
    if (typeof value === "number") {
      this.node.setPosition(edge as Edge, value)
      return
    }
    const percent = /^([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)%$/i.exec(value.trim())
    if (percent && Number.isFinite(Number(percent[1]))) {
      this.node.setPositionPercent(edge as Edge, Number(percent[1]))
      return
    }
    const prop =
      edge === this.yoga.EDGE_LEFT
        ? "left"
        : edge === this.yoga.EDGE_TOP
          ? "top"
          : edge === this.yoga.EDGE_RIGHT
            ? "right"
            : "bottom"
    throw new TypeError(
      `${prop}: ${JSON.stringify(value)} — Yoga accepts numeric cells or a valid N% offset; ` +
        `use SILVERY_ENGINE=flexily for length math.`,
    )
  }
  setPositionPercent(edge: number, value: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Edge type
    this.node.setPositionPercent(edge as Edge, value)
  }
  setOverflow(overflow: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Overflow type
    this.node.setOverflow(overflow as Overflow)
  }

  // Container queries (A0.1) — yoga does NOT support these primitives. The
  // setters are no-ops; user-level guards via requireCapability("containerQueries", ...)
  // at the React layer throw at first paint when consumers ask for CQ on yoga.
  setContainerType(_containerType: number): void {
    // no-op (yoga has no CQ support; capability is false)
  }
  setContainSize(_value: boolean): void {
    // no-op (yoga has no contain:size; capability is false)
  }

  // Fit-width (A0.2) — yoga has no equivalent primitive. No-op stub; React
  // layer's requireCapability("fitWidth", ...) catches the user-level use.
  setFitWidth(_lanes: readonly FitWidthLane[] | undefined): void {
    // no-op (yoga has no fitWidth; capability is false)
  }

  // Aspect Ratio
  setAspectRatio(value: number): void {
    this.node.setAspectRatio(value)
  }

  // Layout calculation
  calculateLayout(width: number, height: number, direction?: number): void {
    // LayoutEngine uses plain numbers; Yoga uses branded Direction type
    this.node.calculateLayout(width, height, (direction ?? this.yoga.DIRECTION_LTR) as Direction)
  }

  // Layout results
  getComputedPadding(edge: number): number {
    return this.node.getComputedPadding(edge as Edge)
  }
  getComputedLeft(): number {
    return this.node.getComputedLeft()
  }
  getComputedTop(): number {
    return this.node.getComputedTop()
  }
  getComputedWidth(): number {
    return this.node.getComputedWidth()
  }
  getComputedHeight(): number {
    return this.node.getComputedHeight()
  }
}

// ============================================================================
// Yoga Layout Engine
// ============================================================================

/**
 * Layout engine implementation using Yoga (WASM).
 */
export class YogaLayoutEngine implements LayoutEngine {
  private yoga: Yoga
  private _constants: LayoutConstants

  constructor(yoga: Yoga) {
    this.yoga = yoga
    // Cast Yoga's branded types to our LayoutEngine branded types at the adapter boundary
    this._constants = {
      // Flex Direction
      FLEX_DIRECTION_COLUMN: yoga.FLEX_DIRECTION_COLUMN as unknown as FlexDirectionValue,
      FLEX_DIRECTION_COLUMN_REVERSE:
        yoga.FLEX_DIRECTION_COLUMN_REVERSE as unknown as FlexDirectionValue,
      FLEX_DIRECTION_ROW: yoga.FLEX_DIRECTION_ROW as unknown as FlexDirectionValue,
      FLEX_DIRECTION_ROW_REVERSE: yoga.FLEX_DIRECTION_ROW_REVERSE as unknown as FlexDirectionValue,

      // Wrap
      WRAP_NO_WRAP: yoga.WRAP_NO_WRAP as unknown as WrapValue,
      WRAP_WRAP: yoga.WRAP_WRAP as unknown as WrapValue,
      WRAP_WRAP_REVERSE: yoga.WRAP_WRAP_REVERSE as unknown as WrapValue,

      // Align
      ALIGN_AUTO: yoga.ALIGN_AUTO as unknown as AlignValue,
      ALIGN_FLEX_START: yoga.ALIGN_FLEX_START as unknown as AlignValue,
      ALIGN_CENTER: yoga.ALIGN_CENTER as unknown as AlignValue,
      ALIGN_FLEX_END: yoga.ALIGN_FLEX_END as unknown as AlignValue,
      ALIGN_STRETCH: yoga.ALIGN_STRETCH as unknown as AlignValue,
      ALIGN_BASELINE: yoga.ALIGN_BASELINE as unknown as AlignValue,
      ALIGN_SPACE_BETWEEN: yoga.ALIGN_SPACE_BETWEEN as unknown as AlignValue,
      ALIGN_SPACE_AROUND: yoga.ALIGN_SPACE_AROUND as unknown as AlignValue,
      ALIGN_SPACE_EVENLY: (yoga as any).ALIGN_SPACE_EVENLY as unknown as AlignValue,

      // Justify
      JUSTIFY_FLEX_START: yoga.JUSTIFY_FLEX_START as unknown as JustifyValue,
      JUSTIFY_CENTER: yoga.JUSTIFY_CENTER as unknown as JustifyValue,
      JUSTIFY_FLEX_END: yoga.JUSTIFY_FLEX_END as unknown as JustifyValue,
      JUSTIFY_SPACE_BETWEEN: yoga.JUSTIFY_SPACE_BETWEEN as unknown as JustifyValue,
      JUSTIFY_SPACE_AROUND: yoga.JUSTIFY_SPACE_AROUND as unknown as JustifyValue,
      JUSTIFY_SPACE_EVENLY: yoga.JUSTIFY_SPACE_EVENLY as unknown as JustifyValue,

      // Edge
      EDGE_LEFT: yoga.EDGE_LEFT as unknown as EdgeValue,
      EDGE_TOP: yoga.EDGE_TOP as unknown as EdgeValue,
      EDGE_RIGHT: yoga.EDGE_RIGHT as unknown as EdgeValue,
      EDGE_BOTTOM: yoga.EDGE_BOTTOM as unknown as EdgeValue,
      EDGE_HORIZONTAL: yoga.EDGE_HORIZONTAL as unknown as EdgeValue,
      EDGE_VERTICAL: yoga.EDGE_VERTICAL as unknown as EdgeValue,
      EDGE_ALL: yoga.EDGE_ALL as unknown as EdgeValue,

      // Gutter
      GUTTER_COLUMN: yoga.GUTTER_COLUMN as unknown as GutterValue,
      GUTTER_ROW: yoga.GUTTER_ROW as unknown as GutterValue,
      GUTTER_ALL: yoga.GUTTER_ALL as unknown as GutterValue,

      // Display
      DISPLAY_FLEX: yoga.DISPLAY_FLEX as unknown as DisplayValue,
      DISPLAY_NONE: yoga.DISPLAY_NONE as unknown as DisplayValue,

      // Position Type
      POSITION_TYPE_STATIC: yoga.POSITION_TYPE_STATIC as unknown as PositionTypeValue,
      POSITION_TYPE_RELATIVE: yoga.POSITION_TYPE_RELATIVE as unknown as PositionTypeValue,
      POSITION_TYPE_ABSOLUTE: yoga.POSITION_TYPE_ABSOLUTE as unknown as PositionTypeValue,

      // Overflow
      OVERFLOW_VISIBLE: yoga.OVERFLOW_VISIBLE as unknown as OverflowValue,
      OVERFLOW_HIDDEN: yoga.OVERFLOW_HIDDEN as unknown as OverflowValue,
      OVERFLOW_SCROLL: yoga.OVERFLOW_SCROLL as unknown as OverflowValue,

      // Direction
      DIRECTION_LTR: yoga.DIRECTION_LTR as unknown as DirectionValue,

      // Measure Mode
      MEASURE_MODE_UNDEFINED: yoga.MEASURE_MODE_UNDEFINED as unknown as MeasureModeValue,
      MEASURE_MODE_EXACTLY: yoga.MEASURE_MODE_EXACTLY as unknown as MeasureModeValue,
      MEASURE_MODE_AT_MOST: yoga.MEASURE_MODE_AT_MOST as unknown as MeasureModeValue,
    }
  }

  createNode(): LayoutNode {
    return new YogaNodeAdapter(this.yoga.Node.create(), this.yoga)
  }

  get constants(): LayoutConstants {
    return this._constants
  }

  get name(): string {
    return "yoga"
  }

  get capabilities(): EngineCapabilities {
    return YOGA_CAPABILITIES
  }
}

// ============================================================================
// Initialization Helper
// ============================================================================

/**
 * Create a Yoga layout engine from an initialized Yoga instance.
 */
export function createYogaEngine(yoga: Yoga): YogaLayoutEngine {
  return new YogaLayoutEngine(yoga)
}

/**
 * Initialize Yoga and create a layout engine.
 * Uses yoga-wasm-web/auto which automatically selects the right implementation.
 */
export async function initYogaEngine(): Promise<YogaLayoutEngine> {
  const { default: yoga } = (await import("yoga-wasm-web/auto")) as {
    default: Yoga
  }
  return new YogaLayoutEngine(yoga)
}
