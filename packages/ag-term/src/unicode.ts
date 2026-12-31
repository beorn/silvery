/**
 * Unicode handling for Silvery.
 *
 * Uses Intl.Segmenter for proper grapheme cluster segmentation and
 * string-width for accurate terminal width calculation.
 *
 * Key concepts:
 * - Grapheme: A user-perceived character (may be multiple code points)
 * - Display width: How many terminal columns a character occupies (0, 1, or 2)
 * - Wide characters: CJK ideographs, emoji, etc. that take 2 columns
 * - Combining characters: Diacritics, emoji modifiers that take 0 columns
 */

import { BG_OVERRIDE_CODE } from "./ansi/background-override"
import { CACHE_MAX_KEY_CHARS, createBoundedStringCache, isolateString } from "./bounded-cache"
import type { LRUCache } from "lru-cache"
import sliceAnsi from "slice-ansi"
import stringWidth from "string-width"
import {
  type Cell,
  type Style,
  type TerminalBuffer,
  type UnderlineStyle,
  createMutableCell,
  styleToAnsiCodes,
  styleResetCodes,
} from "./buffer"
import { isPrivateUseArea } from "./text-sizing"
import { isTextPresentationEmoji, MAY_CONTAIN_TEXT_EMOJI, stripControls } from "@silvery/ansi"

// Re-export for consumers of silvery
export { BG_OVERRIDE_CODE }

// ============================================================================
// Grapheme Segmentation
// ============================================================================

// Singleton Intl.Segmenter instance (stateless, reusable)
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })

// ============================================================================
// Performance: LRU Cache for displayWidth
// ============================================================================

/**
 * LRU cache for displayWidth results (lru-cache 11.5.2).
 * String width calculation is expensive (~8us for ASCII text),
 * but the same strings are often measured repeatedly.
 *
 * Bounds, each written down (@cto e84ed6d7 / 2ded2ccc):
 * - max 10 000 entries (constructor default 1 000; measurers pass 10 000)
 * - max 2 MiB of keys, sized as `2 * key.length + 48` bytes per entry
 * - no TTL (`ttl: 0`, `updateAgeOnGet: false` — this is a pure memo; entries
 *   10k + 2 MiB already cap memory, so an idle age is not needed)
 * - keys longer than MAX_KEY_LENGTH (4096) are measured but never stored, so
 *   one line cannot spend the whole byte budget (`maxEntrySize = 2*4096+48`
 *   is the backstop if that guard is skipped)
 *
 * Worst case in bytes is therefore min(2 MiB, entries × (2×4096+48)), about
 * 2 MiB per cache, not 10 000 × 4096 characters (~82 MB). There is still one
 * cache per measurer plus the global instance below; process total scales
 * with live measurers, each capped at 2 MiB.
 *
 * Keys are copied on store so a slice of a multi-MB line cannot keep the
 * parent rope alive (JSC substring views). Hits do not copy.
 *
 * Measured defect (@hab/dutiful-rss-leak): a watcher pane handing silvery one
 * 2 MB line per tick retained the whole line per distinct value and grew
 * ~15 MB per render, unbounded — a cache sized in entries cannot bound a key
 * whose length is the cost.
 */
export class DisplayWidthCache {
  /**
   * Keys longer than this are measured but never cached. A line this wide is
   * already past any terminal's viewport, so it is not a repeat-measurement
   * candidate, and one such line must not be able to spend the whole byte
   * budget. The cost of this cap: a line over 4096 characters is re-measured
   * on every frame — accepted as the leak fix.
   */
  private static readonly MAX_KEY_LENGTH = CACHE_MAX_KEY_CHARS
  private cache: LRUCache<string, number>

  constructor(maxSize = 1000) {
    this.cache = createBoundedStringCache<number>({
      max: maxSize,
      updateAgeOnGet: false,
      ttl: 0,
    })
  }

  get(text: string): number | undefined {
    if (text.length > DisplayWidthCache.MAX_KEY_LENGTH) return undefined
    return this.cache.get(text)
  }

  set(text: string, width: number): void {
    if (text.length > DisplayWidthCache.MAX_KEY_LENGTH) return
    this.cache.set(isolateString(text), width)
  }

  /** Entry count — a test-visible counter, like getActiveHandleCount(). */
  get size(): number {
    return this.cache.size
  }

  clear(): void {
    this.cache.clear()
  }
}

// 10K entries, 2 MiB of keys, no TTL. Each measurer (createMeasurer, below)
// has its own cache with the same bounds.
const displayWidthCache = new DisplayWidthCache(10000)

// ============================================================================
// Text Sizing Protocol (OSC 66) State
// ============================================================================

/**
 * Default text-presentation emoji width: true (modern terminal assumption).
 * Modern terminals (Ghostty, iTerm, Kitty) render text-presentation emoji
 * as 2-wide. Terminal.app renders them as 1-wide.
 */
const DEFAULT_TEXT_EMOJI_WIDE = true

/**
 * Default text sizing mode: false.
 * When enabled via a Measurer, PUA characters are treated as 2-wide.
 */
const DEFAULT_TEXT_SIZING_ENABLED = false

// ============================================================================
// Scoped Measurer (pipeline execution context)
// ============================================================================

/**
 * Active measurer for the current pipeline execution.
 * Set by runWithMeasurer() during pipeline execution, restored after.
 * When null, module-level functions use the lazy default measurer.
 */
let _scopedMeasurer: Measurer | null = null

/**
 * Run a function with a specific measurer as the active scope.
 * Module-level convenience functions (graphemeWidth, displayWidth, etc.)
 * will use this measurer instead of the lazy default for the duration.
 */
export function runWithMeasurer<T>(measurer: Measurer, fn: () => T): T {
  const prev = _scopedMeasurer
  _scopedMeasurer = measurer
  try {
    return fn()
  } finally {
    _scopedMeasurer = prev
  }
}

/**
 * Check if text sizing mode is currently enabled.
 * Returns the default (false) since globals have been removed.
 * Use measurer.textSizing for scoped queries.
 */
export function isTextSizingEnabled(): boolean {
  if (_scopedMeasurer) return _scopedMeasurer.textSizing
  return DEFAULT_TEXT_SIZING_ENABLED
}

// ============================================================================
// Width Measurer (per-term instance, no globals)
// ============================================================================

/**
 * Width measurement functions scoped to specific terminal capabilities.
 * Created by createMeasurer() from TerminalCaps.
 */
export interface Measurer {
  readonly maybeWideEmojis: boolean
  readonly textSizing: boolean
  /** Height of one line in measurement units. Terminal: 1 (one cell row). Canvas pixel: e.g. 20. */
  readonly lineHeight: number
  displayWidth(text: string): number
  displayWidthAnsi(text: string): number
  graphemeWidth(grapheme: string): number
  wrapText(
    text: string,
    width: number,
    trim?: boolean,
    hard?: boolean,
    truncateAtomicOverflow?: boolean,
  ): string[]
  sliceByWidth(text: string, maxWidth: number): string
  sliceByWidthFromEnd(text: string, maxWidth: number): string
}

// eslint-disable-next-line no-control-regex -- OSC 8 is a terminal control sequence.
const OSC8_RE = /\x1b\]8;;([^\x07\x1b]*)(?:\x07|\x1b\\)/g
const OSC8_CLOSE = "\x1b]8;;\x1b\\"

function stripOsc8ForSlice(text: string): string {
  return text.replace(OSC8_RE, "")
}

/** Open a link again whose target was read from ANSI text. NUL stays: it marks render-text's internal clear. */
function reopenHyperlink(href: string): string {
  return `\x1b]8;;${href.split("\0").map(stripControls).join("\0")}\x1b\\`
}

type HyperlinkRange = Readonly<{ start: number; end: number; href: string }>

/** Find hyperlink ranges in visible columns without asking slice-ansi to parse OSC. */
function hyperlinkRanges(text: string, measure: (value: string) => number): HyperlinkRange[] {
  const ranges: HyperlinkRange[] = []
  let cursor = 0
  let column = 0
  let active: { href: string; start: number } | undefined

  for (const match of text.matchAll(OSC8_RE)) {
    const index = match.index
    column += measure(text.slice(cursor, index))
    if (active !== undefined) ranges.push({ ...active, end: column })
    const href = match[1]!
    active = href === "" ? undefined : { href, start: column }
    cursor = index + match[0].length
  }

  column += measure(text.slice(cursor))
  if (active !== undefined) ranges.push({ ...active, end: column })
  return ranges.filter((range) => range.end > range.start)
}

/** Slice ANSI text by columns while retaining OSC 8 on the visible linked runs. */
function sliceAnsiWithHyperlinks(
  text: string,
  start: number,
  end: number | undefined,
  measure: (value: string) => number,
): string {
  const cleaned = stripOsc8ForSlice(text)
  const from = Math.max(0, start)
  const to = Math.min(measure(cleaned), end ?? Number.POSITIVE_INFINITY)
  if (to <= from) return ""

  const ranges = hyperlinkRanges(text, measure)
  if (ranges.length === 0) return sliceAnsi(cleaned, from, to)

  const boundaries = new Set([from, to])
  for (const range of ranges) {
    if (range.end <= from || range.start >= to) continue
    boundaries.add(Math.max(from, range.start))
    boundaries.add(Math.min(to, range.end))
  }

  const points = [...boundaries].sort((left, right) => left - right)
  let result = ""
  for (let index = 0; index < points.length - 1; index++) {
    const left = points[index]!
    const right = points[index + 1]!
    const content = sliceAnsi(cleaned, left, right)
    const range = ranges.find((candidate) => candidate.start <= left && candidate.end > left)
    result += range === undefined ? content : reopenHyperlink(range.href) + content + OSC8_CLOSE
  }
  return result
}

/**
 * Create a width measurer scoped to terminal capabilities.
 * Each measurer has its own caches (no shared global state).
 */
export function createMeasurer(
  caps: { maybeWideEmojis?: boolean; textSizing?: boolean } = {},
): Measurer {
  const maybeWideEmojis = caps.maybeWideEmojis ?? true
  const textSizing = caps.textSizing ?? false
  const cache = new DisplayWidthCache(10000)

  function measuredGraphemeWidth(grapheme: string): number {
    const width = stringWidth(grapheme)
    if (width !== 1) return width
    if (maybeWideEmojis && isTextPresentationEmoji(grapheme)) return 2
    if (textSizing) {
      const cp = grapheme.codePointAt(0)
      if (cp !== undefined && isPrivateUseArea(cp)) return 2
    }
    return width
  }

  function measuredDisplayWidth(text: string): number {
    const cached = cache.get(text)
    if (cached !== undefined) return cached

    let width: number
    const needsSlowPath =
      MAY_CONTAIN_TEXT_EMOJI.test(text) || (textSizing && MAY_CONTAIN_PUA.test(text))
    if (!needsSlowPath) {
      width = stringWidth(text)
    } else {
      const stripped = stripAnsi(text)
      width = 0
      for (const grapheme of splitGraphemes(stripped)) {
        width += measuredGraphemeWidth(grapheme)
      }
    }
    cache.set(text, width)
    return width
  }

  function measuredDisplayWidthAnsi(text: string): number {
    return measuredDisplayWidth(stripAnsi(text))
  }

  function measuredSliceByWidth(text: string, maxWidth: number): string {
    if (hasAnsi(text)) {
      return text.includes("\x1b]8;;")
        ? sliceAnsiWithHyperlinks(text, 0, maxWidth, measuredDisplayWidthAnsi)
        : sliceAnsi(text, 0, maxWidth)
    }
    let width = 0
    let result = ""
    // Walk the segmenter lazily and break at the width. `splitGraphemes(text)`
    // would materialise EVERY grapheme of the whole string first, so slicing
    // one 2 MB line to 120 columns cost ~108 ms (bead @hab/27504); the
    // Segmenter still pre-scans the text, but that array-of-every-grapheme
    // work is gone. A prefix-window would also skip the pre-scan.
    for (const { segment: grapheme } of segmenter.segment(text)) {
      const gWidth = measuredGraphemeWidth(grapheme)
      if (width + gWidth > maxWidth) break
      result += grapheme
      width += gWidth
    }
    return result
  }

  function measuredSliceByWidthFromEnd(text: string, maxWidth: number): string {
    const totalWidth = measuredDisplayWidthAnsi(text)
    if (totalWidth <= maxWidth) return text
    if (hasAnsi(text)) {
      const startIndex = totalWidth - maxWidth
      return text.includes("\x1b]8;;")
        ? sliceAnsiWithHyperlinks(text, startIndex, undefined, measuredDisplayWidthAnsi)
        : sliceAnsi(text, startIndex)
    }
    const graphemes = splitGraphemes(text)
    let width = 0
    let startIdx = graphemes.length
    for (let i = graphemes.length - 1; i >= 0; i--) {
      const gWidth = measuredGraphemeWidth(graphemes[i]!)
      if (width + gWidth > maxWidth) break
      width += gWidth
      startIdx = i
    }
    return graphemes.slice(startIdx).join("")
  }

  function measuredWrapText(
    text: string,
    width: number,
    trim?: boolean,
    hard?: boolean,
    truncateAtomicOverflow?: boolean,
  ): string[] {
    return wrapTextWithMeasurer(
      text,
      width,
      measurer,
      trim ?? false,
      hard ?? false,
      true,
      truncateAtomicOverflow ?? false,
    )
  }

  const measurer: Measurer = {
    maybeWideEmojis,
    textSizing,
    lineHeight: 1,
    displayWidth: measuredDisplayWidth,
    displayWidthAnsi: measuredDisplayWidthAnsi,
    graphemeWidth: measuredGraphemeWidth,
    wrapText: measuredWrapText,
    sliceByWidth: measuredSliceByWidth,
    sliceByWidthFromEnd: measuredSliceByWidthFromEnd,
  }

  return measurer
}

// ============================================================================
// Default Measurer (lazy singleton for module-level convenience functions)
// ============================================================================

let _defaultMeasurer: Measurer | undefined

/** Get the default measurer (lazy init, uses default caps). */
function getDefaultMeasurer(): Measurer {
  if (!_defaultMeasurer) {
    _defaultMeasurer = createMeasurer()
  }
  return _defaultMeasurer
}

/**
 * Split a string into grapheme clusters.
 * Each grapheme is a user-perceived character that may consist of
 * multiple Unicode code points.
 *
 * Examples:
 * - "cafe\u0301" (café with combining accent) -> ["c", "a", "f", "e\u0301"]
 * - "👨‍👩‍👧" (family emoji) -> ["👨‍👩‍👧"]
 * - "한국어" -> ["한", "국", "어"]
 */
export function splitGraphemes(text: string): string[] {
  return [...segmenter.segment(text)].map((s) => s.segment)
}

/**
 * Count the number of graphemes in a string.
 */
export function graphemeCount(text: string): number {
  let count = 0
  for (const _ of segmenter.segment(text)) count++
  return count
}

// ============================================================================
// Emoji Width Correction
// ============================================================================

/**
 * The text-presentation emoji correction now lives in `@silvery/ansi`, the
 * lowest package every width consumer can reach. It used to live here, which
 * put it out of reach of `@silvery/ansi`'s own `displayLength` and forced that
 * function to grow a second, uncorrected answer to the same question.
 *
 * Re-exported so existing importers of `@silvery/ag-term/unicode` keep working;
 * the rule itself has exactly one home.
 */
export { isTextPresentationEmoji }

// ============================================================================
// Private Use Area (PUA) — Nerdfont / Powerline Icons
// ============================================================================

/**
 * Append VS16 (U+FE0F) to emoji characters that have default text presentation.
 *
 * Use this to normalize icon characters for consistent terminal rendering.
 * Characters that already have emoji presentation or VS16 are returned unchanged.
 *
 * @example
 * ```ts
 * ensureEmojiPresentation('⚠')  // '⚠\uFE0F' (⚠️)
 * ensureEmojiPresentation('☑')  // '☑\uFE0F' (☑️)
 * ensureEmojiPresentation('☐')  // '☐' (unchanged, not an emoji)
 * ensureEmojiPresentation('📁') // '📁' (unchanged, already emoji presentation)
 * ```
 */
export function ensureEmojiPresentation(char: string): string {
  if (char.includes("\uFE0F")) return char // Already has VS16
  if (isTextPresentationEmoji(char)) return char + "\uFE0F"
  return char
}

// ============================================================================
// Display Width Calculation
// ============================================================================

/**
 * Fast pre-check regex for BMP Private Use Area characters (U+E000-U+F8FF).
 * Used to gate the slow grapheme-by-grapheme path when text sizing is enabled.
 */
const MAY_CONTAIN_PUA = /[\uE000-\uF8FF]/

/**
 * Get the display width of a string (number of terminal columns).
 * Uses string-width which handles:
 * - Wide characters (CJK) -> 2 columns
 * - Regular ASCII -> 1 column
 * - Zero-width characters (combining, ZWJ) -> 0 columns
 * - Emoji -> varies (1 or 2)
 * - ANSI escape sequences -> 0 columns (stripped)
 *
 * Corrects string-width for text-presentation emoji characters
 * (e.g., ⚠ U+26A0) that terminals render as 2 columns wide.
 *
 * Results are cached for performance.
 */
export function displayWidth(text: string): number {
  if (_scopedMeasurer) return _scopedMeasurer.displayWidth(text)
  // Check cache first
  const cached = displayWidthCache.get(text)
  if (cached !== undefined) {
    return cached
  }

  let width: number
  // Fast path: if text cannot contain text-presentation emoji, use string-width directly.
  // Default measurer does not enable text sizing, so PUA check uses the constant default.
  const needsSlowPath =
    MAY_CONTAIN_TEXT_EMOJI.test(text) || (DEFAULT_TEXT_SIZING_ENABLED && MAY_CONTAIN_PUA.test(text))
  if (!needsSlowPath) {
    width = stringWidth(text)
  } else {
    // Slow path: strip ANSI codes first (they'd inflate the grapheme count),
    // then split into graphemes and sum corrected widths
    const stripped = stripAnsi(text)
    width = 0
    for (const grapheme of splitGraphemes(stripped)) {
      width += graphemeWidth(grapheme)
    }
  }

  displayWidthCache.set(text, width)
  return width
}

/**
 * Get the display width of a single grapheme.
 *
 * Overrides string-width for characters that are Extended_Pictographic with
 * default text presentation. These characters (e.g., ⚠ U+26A0, ☑ U+2611)
 * are reported as width 1 by string-width (per Unicode EAW tables), but most
 * modern terminals render them as 2 columns wide using emoji glyphs.
 *
 * The mismatch causes text after these characters to be placed at the wrong
 * column, leading to truncation or overlap.
 */
export function graphemeWidth(grapheme: string): number {
  if (_scopedMeasurer) return _scopedMeasurer.graphemeWidth(grapheme)
  const width = stringWidth(grapheme)
  // If string-width already says 2 (or 0), trust it
  if (width !== 1) return width
  // Check if this is a text-presentation emoji that terminals render wide.
  // Uses DEFAULT_TEXT_EMOJI_WIDE (true) — assumes modern terminal.
  if (DEFAULT_TEXT_EMOJI_WIDE && isTextPresentationEmoji(grapheme)) return 2
  // Default module-level function does not enable text sizing.
  // Scoped measurers handle PUA via their own graphemeWidth.
  if (DEFAULT_TEXT_SIZING_ENABLED) {
    const cp = grapheme.codePointAt(0)
    if (cp !== undefined && isPrivateUseArea(cp)) return 2
  }
  return width
}

/**
 * Check if a grapheme is a wide character (takes 2 columns).
 */
export function isWideGrapheme(grapheme: string): boolean {
  return graphemeWidth(grapheme) === 2
}

/**
 * Check if a grapheme is zero-width (combining character, ZWJ, etc.).
 */
export function isZeroWidthGrapheme(grapheme: string): boolean {
  return stringWidth(grapheme) === 0
}

// ============================================================================
// Text Manipulation
// ============================================================================

/**
 * Truncate a string to fit within a given display width.
 * Handles wide characters and ANSI escape sequences (including OSC 8 hyperlinks) correctly.
 *
 * @param text - The text to truncate (may contain ANSI escape sequences)
 * @param maxWidth - Maximum display width
 * @param ellipsis - Ellipsis to append if truncated (default: "...")
 * @returns Truncated string
 */
export function truncateText(
  text: string,
  maxWidth: number,
  ellipsis = "\u2026", // Unicode ellipsis (single character)
): string {
  const textWidth = displayWidth(text)

  // No truncation needed
  if (textWidth <= maxWidth) {
    return text
  }

  const ellipsisWidth = displayWidth(ellipsis)
  const targetWidth = maxWidth - ellipsisWidth

  if (targetWidth <= 0) {
    // Not enough space for even the ellipsis
    return maxWidth > 0 ? ellipsis.slice(0, maxWidth) : ""
  }

  // Use ANSI-aware grapheme splitting when text contains escape sequences
  // (including OSC 8 hyperlinks) to avoid counting escape bytes as visible width.
  const graphemes = hasAnsi(text) ? splitGraphemesAnsiAware(text) : splitGraphemes(text)
  let result = ""
  let currentWidth = 0

  for (const grapheme of graphemes) {
    const gWidth = graphemeWidth(grapheme)
    if (currentWidth + gWidth > targetWidth) {
      break
    }
    result += grapheme
    currentWidth += gWidth
  }

  return result + ellipsis
}

/**
 * Pad a string to a given display width.
 *
 * @param text - The text to pad
 * @param width - Target display width
 * @param align - Alignment: 'left', 'right', or 'center'
 * @param padChar - Character to use for padding (default: space)
 * @returns Padded string
 */
export function padText(
  text: string,
  width: number,
  align: "left" | "right" | "center" = "left",
  padChar = " ",
): string {
  const textWidth = displayWidth(text)
  const padWidth = width - textWidth

  if (padWidth <= 0) {
    return text
  }

  const padCharWidth = displayWidth(padChar)
  if (padCharWidth === 0) {
    // Can't pad with zero-width characters
    return text
  }

  // Calculate number of pad characters needed
  const padCount = Math.floor(padWidth / padCharWidth)

  switch (align) {
    case "left":
      return text + padChar.repeat(padCount)
    case "right":
      return padChar.repeat(padCount) + text
    case "center": {
      const leftPad = Math.floor(padCount / 2)
      const rightPad = padCount - leftPad
      return padChar.repeat(leftPad) + text + padChar.repeat(rightPad)
    }
  }
}

/**
 * Constrain text to width and height limits.
 * Combines wrapping and truncation to fit text in a box.
 *
 * @param text - Text to constrain (may contain ANSI codes)
 * @param width - Maximum display width per line
 * @param maxLines - Maximum number of lines
 * @param pad - If true, pad lines to full width
 * @param ellipsis - Custom ellipsis character (default: "…")
 * @returns Object with lines array and truncated flag
 */
export function constrainText(
  text: string,
  width: number,
  maxLines: number,
  pad = false,
  ellipsis = "…",
): { lines: string[]; truncated: boolean } {
  const allLines = wrapText(text, width)
  const truncated = allLines.length > maxLines
  let lines = allLines.slice(0, maxLines)

  if (truncated && lines.length > 0) {
    const lastIdx = lines.length - 1
    const lastLine = lines[lastIdx]
    if (lastLine) {
      const ellipsisLen = displayWidth(ellipsis)
      const lastLineLen = displayWidth(lastLine)
      if (lastLineLen + ellipsisLen <= width) {
        lines[lastIdx] = lastLine + ellipsis
      } else {
        lines[lastIdx] = truncateText(lastLine, width, ellipsis)
      }
    }
  }

  if (pad) {
    lines = lines.map((line) => padText(line, width))
  }

  return { lines, truncated }
}

/**
 * Check if a grapheme is a hard word-boundary character — space or tab.
 *
 * Hyphen-minus (`-`) is intentionally NOT a boundary: CSS, browsers, and
 * `@chenglou/pretext` all keep hyphenated tokens together (`cmd-hover` stays
 * one word, not `cmd-` + `hover`). When a hyphenated token is wider than its
 * container the wrap algorithm falls back to the atomic-overflow path
 * (analogous to CSS `overflow-wrap: anywhere`), not a hyphen split. See
 * `@km/silvery/wrap-stop-breaking-at-hyphen` for the rationale.
 */
export function isWordBoundary(grapheme: string): boolean {
  return grapheme === " " || grapheme === "\t"
}

/**
 * Check if a grapheme is a *soft* break point inside a token — a separator
 * that paths and identifiers commonly use, so the wrap algorithm can split
 * `.claude/skills/{claim,do}/SKILL.md` at a `/` (or `,`) instead of either
 * letting it overflow or hard-character-wrapping mid-word.
 *
 * Soft break points are SECONDARY: the wrap algorithm prefers true word
 * boundaries (`isWordBoundary`) and only falls back to soft breaks when no
 * hard boundary fits on the current line. Breaking AFTER the separator
 * keeps the boundary character with its left context — `path/` on one
 * line, `to` on the next — which matches how readers visually parse paths.
 *
 * The set is deliberately conservative:
 *  - filesystem path separators (`/`, `\`)
 *  - namespace / scope separators (`.`, `:`)
 *  - identifier joins (`_`)
 *  - list separators (`,`)
 *
 * Brackets/parens (`{ } [ ] ( )`) are EXCLUDED because they pair —
 * breaking after `(` would orphan the opening delimiter from its
 * matching close. The CSS spec does the same. Operator characters
 * (`= ? & |`) are also excluded — they're either part of structural
 * punctuation (URL query strings, expressions) or already handled by
 * `isBreakBeforeOperatorWith` for orphan suppression.
 */
export function isSoftBreakPoint(grapheme: string): boolean {
  return (
    grapheme === "/" ||
    grapheme === "\\" ||
    grapheme === "." ||
    grapheme === "_" ||
    grapheme === ":" ||
    grapheme === ","
  )
}

/**
 * Line-break class NU (Numeric) for the subset we need: ASCII digits.
 */
function isAsciiDigit(value: string | undefined): boolean {
  return value !== undefined && value.length === 1 && value >= "0" && value <= "9"
}

/**
 * Separators that participate in a UAX #14 numeric expression, by line-break
 * class (verified against `LineBreak-17.0.0.txt`):
 *
 *  - `,` `.` `:` are IS (Infix Numeric Separator)
 *  - `/` is SY (Symbols Allowing Break After)
 *  - `\` is PR (Prefix Numeric)
 *
 * `_` is deliberately absent: it is class AL (Alphabetic), so `1_000` is not a
 * numeric expression to UAX #14 and keeps its soft break.
 */
const NUMERIC_INFIX_SEPARATORS = new Set([",", ".", ":", "/", "\\"])

/** Nearest neighbour with non-zero display width — skips interleaved ANSI tokens. */
function adjacentVisible(
  units: ArrayLike<string>,
  index: number,
  step: -1 | 1,
  width: (value: string) => number,
): string | undefined {
  for (let i = index + step; i >= 0 && i < units.length; i += step) {
    const unit = units[i]
    if (unit !== undefined && width(unit) !== 0) return unit
  }
  return undefined
}

/**
 * Is `units[index]` a separator INSIDE a numeric expression, where UAX #14
 * rule LB25 ("Do not break numbers") forbids a break?
 *
 * The two clauses that bite here are `IS × NU` and `NU ( SY | IS )* × NU`;
 * the spec's own examples are exactly our symptoms — "there is no break in
 * “100.00” or “10,000”, nor in “12:59”". Without this guard
 * `isSoftBreakPoint` treats the `,` in `5,305` as an ordinary intra-token
 * separator and wraps it to `5,` + `305`, which reads as two numbers.
 *
 * Requiring a digit on BOTH sides is a deliberate, conservative subset of
 * LB25: every break it suppresses is one the spec also forbids, and it never
 * suppresses a break the spec allows. (LB25's `IS × NU` needs no preceding
 * digit, so a leading-separator form like `.5` keeps its soft break. That is
 * under-application, never over-application — the safe direction.)
 *
 * Shared by every break-decision site so the min-content measure and the wrap
 * agree. They must: `longestUnbreakableSegment` reported 3 for `5,305`, so a
 * table column was sized to 3 cells and the wrap then had no choice.
 */
export function isNumericInfixSeparator(
  units: ArrayLike<string>,
  index: number,
  width: (value: string) => number,
): boolean {
  const separator = units[index]
  if (separator === undefined || !NUMERIC_INFIX_SEPARATORS.has(separator)) return false
  return (
    isAsciiDigit(adjacentVisible(units, index, -1, width)) &&
    isAsciiDigit(adjacentVisible(units, index, 1, width))
  )
}

/**
 * Longest unbreakable run of one source line under word-aware wrapping — the
 * per-line CSS min-content. Hard break opportunities (space, tab) end
 * a segment BEFORE the breaking character; soft break points
 * (`isSoftBreakPoint`) end the segment INCLUDING the separator, because wrap
 * breaks after it.
 *
 * This is the one home of the segmentation; the reconciler's min-content
 * measure query and table column sizing both call it. The per-character loop
 * is conservative for multi-codepoint graphemes (width still comes from the
 * supplied `dw`), matching the measure path it was extracted from.
 */
export function longestUnbreakableSegment(
  line: string,
  dw: (text: string) => number = displayWidth,
): number {
  let longest = 0
  let segment = 0
  for (let pos = 0; pos < line.length; pos++) {
    const ch = line[pos]!
    if (isWordBoundary(ch)) {
      if (segment > longest) longest = segment
      segment = 0
      continue
    }
    segment += dw(ch)
    if (isSoftBreakPoint(ch) && !isNumericInfixSeparator(line, pos, dw)) {
      if (segment > longest) longest = segment
      segment = 0
    }
  }
  return segment > longest ? segment : longest
}

export type IntrinsicWidths = {
  /** Longest unbreakable run the wrap mode cannot break — the narrowest useful width. */
  minContentWidth: number
  /** Unwrapped natural width — the widest useful width. */
  maxContentWidth: number
}

/**
 * CSS-style intrinsic widths of a text under a Text wrap mode. Mirrors the
 * reconciler's measure-query semantics:
 *
 * - truncate family (`truncate*`, `clip`, `false`): min-content is 1 cell —
 *   the element declares it can collapse to an ellipsis at any width.
 * - `hard`: any character can break, so min-content is 1 cell.
 * - wrappable (everything else): min-content is the longest unbreakable
 *   segment between break opportunities (`longestUnbreakableSegment`).
 *
 * max-content is always the natural (unwrapped) width. Multi-line input takes
 * the max across lines.
 */
export function intrinsicWidths(
  text: string,
  wrap: string | boolean | undefined,
  dw: (text: string) => number = displayWidth,
): IntrinsicWidths {
  const isTruncate =
    wrap === "truncate" ||
    wrap === "truncate-start" ||
    wrap === "truncate-middle" ||
    wrap === "truncate-end" ||
    wrap === "clip" ||
    wrap === false
  const isHardWrap = wrap === "hard"
  let minContentWidth = 0
  let maxContentWidth = 0
  for (const line of text.split("\n")) {
    const lineWidth = dw(line)
    maxContentWidth = Math.max(maxContentWidth, lineWidth)
    const lineMin =
      isTruncate || isHardWrap ? (lineWidth > 0 ? 1 : 0) : longestUnbreakableSegment(line, dw)
    minContentWidth = Math.max(minContentWidth, lineMin)
  }
  return { minContentWidth, maxContentWidth }
}

/**
 * Look ahead from a space to check if the next word is a single-character
 * operator (like +, =, *, /, etc.) followed by another space. Breaking before
 * such operators looks bad — e.g. "$12k\n+ $400" — so we suppress the break
 * point to keep the operator with its left operand.
 *
 * Accepts an explicit graphemeWidth function so it works with both the
 * module-level default and per-measurer instances.
 */
function isBreakBeforeOperatorWith(
  graphemes: string[],
  spaceIndex: number,
  gWidthFn: (g: string) => number,
): boolean {
  // Look for pattern: [current space] [operator] [space]
  // spaceIndex is the index of the current space in the graphemes array
  let j = spaceIndex + 1
  // Skip any zero-width characters (ANSI escapes)
  while (j < graphemes.length && gWidthFn(graphemes[j]!) === 0) j++
  if (j >= graphemes.length) return false
  const nextChar = graphemes[j]!
  // Must be a single visible character that is not alphanumeric or space
  if (gWidthFn(nextChar) !== 1) return false
  if (/^[a-zA-Z0-9\s]$/.test(nextChar)) return false
  // Check that it's followed by a space (it's an infix operator, not a prefix)
  let k = j + 1
  while (k < graphemes.length && gWidthFn(graphemes[k]!) === 0) k++
  if (k >= graphemes.length) return false
  return graphemes[k] === " "
}

/**
 * Check if a grapheme can break anywhere (CJK characters).
 * CJK text doesn't use spaces between words, so any character boundary is valid.
 */
export function canBreakAnywhere(grapheme: string): boolean {
  return isCJK(grapheme)
}

// ANSI CSI pattern: ESC [ (params) (letter)
const ANSI_CSI_RE = /^\x1b\[[0-9;:?]*[A-Za-z]/
// ANSI OSC pattern: ESC ] ... (BEL or ST)
const ANSI_OSC_RE = /^\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/
// Single-char escape: ESC followed by one letter
const ANSI_SINGLE_RE = /^\x1b[DME78(B]/

/**
 * Split text into graphemes, keeping ANSI escape sequences as single zero-width tokens.
 * Without this, `splitGraphemes` would split `\x1b[38;5;1m` into individual characters
 * like `[`, `3`, `8`, `;`, etc., each consuming display width.
 */
export function splitGraphemesAnsiAware(text: string): string[] {
  if (!hasAnsi(text)) {
    return splitGraphemes(text)
  }

  const result: string[] = []
  let pos = 0

  while (pos < text.length) {
    if (text[pos] === "\x1b") {
      // Try to match an ANSI sequence starting at pos
      const remaining = text.slice(pos)
      const csi = remaining.match(ANSI_CSI_RE)
      if (csi) {
        result.push(csi[0])
        pos += csi[0].length
        continue
      }
      const osc = remaining.match(ANSI_OSC_RE)
      if (osc) {
        result.push(osc[0])
        pos += osc[0].length
        continue
      }
      const single = remaining.match(ANSI_SINGLE_RE)
      if (single) {
        result.push(single[0])
        pos += single[0].length
        continue
      }
    }

    // Find the next ESC or end of string
    const nextEsc = text.indexOf("\x1b", pos + 1)
    const chunk = nextEsc === -1 ? text.slice(pos) : text.slice(pos, nextEsc)

    // Split this non-ANSI chunk into graphemes
    for (const g of splitGraphemes(chunk)) {
      result.push(g)
    }
    pos += chunk.length
  }

  return result
}

/**
 * Wrap text to fit within a given width.
 *
 * Implements word-boundary wrapping:
 * 1. Breaks at word boundaries (spaces, hyphens) when possible
 * 2. Falls back to character wrap only when necessary (very long words)
 * 3. Handles CJK text properly (can break anywhere since CJK has no word spaces)
 * 4. Preserves intentional line breaks
 *
 * @param text - The text to wrap (may contain ANSI escape sequences)
 * @param width - Maximum display width per line
 * @param preserveNewlines - Whether to preserve existing newlines
 * @param trim - Trim trailing spaces on broken lines and skip leading spaces on continuation lines (useful for rendering)
 * @param truncateAtomicOverflow - When true, an unbreakable token wider than
 *   `width` (no soft-break separator) ends with a Unicode `…` ellipsis on
 *   the offending line and the rest of the token is dropped, instead of
 *   character-wrapping. Implements the `wrap="wrap-truncate"` mode —
 *   CSS-equivalent `overflow-wrap: break-word` + `text-overflow: ellipsis`.
 *   Default `false` preserves existing character-wrap fallback (`wrap="wrap"`).
 * @returns Array of wrapped lines
 */
export function wrapText(
  text: string,
  width: number,
  preserveNewlines = true,
  trim = false,
  truncateAtomicOverflow = false,
): string[] {
  // When a scoped measurer with its own wrapText is active (e.g., Pretext),
  // delegate to it directly — it uses word-level measurement (layoutWithLines)
  // rather than character-by-character accumulation via wrapTextWithMeasurer.
  if (_scopedMeasurer?.wrapText) {
    return _scopedMeasurer.wrapText(text, width, trim, false, truncateAtomicOverflow)
  }
  return wrapTextWithMeasurer(
    text,
    width,
    _scopedMeasurer ?? undefined,
    trim,
    false,
    preserveNewlines,
    truncateAtomicOverflow,
  )
}

/** Get the active line height (from scoped measurer if set, else 1). */
export function getActiveLineHeight(): number {
  return _scopedMeasurer?.lineHeight ?? 1
}

/**
 * One per-visual-line slice produced by `wrapTextWithOffsets`. The offsets
 * are character indices into the *original* input text, so callers can
 * align selection ranges, syntax highlighting, or any per-cell decoration
 * onto the wrapped layout without re-running the wrap algorithm.
 *
 * Convention: `endOffset` is exclusive — `text === source.slice(start, end)`
 * for hard wraps. Soft wraps that swallow a whitespace boundary keep the
 * boundary char inside the offset window (so consecutive `endOffset`s
 * advance past the swallowed character) but omit it from `text` — see the
 * comment block in `wrapTextWithOffsets` for rationale.
 */
export interface WrapTextSlice {
  readonly text: string
  readonly startOffset: number
  readonly endOffset: number
}

/**
 * Wrap text and return offset-tagged slices — one per visual line.
 *
 * This is the offset-aware sibling of `wrapText`. It implements the same
 * word-boundary algorithm as `wrapTextWithMeasurer` but tracks grapheme
 * indices into the source so the geometry layer (`computeSelectionFragments`
 * in `@silvery/ag`) can project a selection range onto each visual row
 * without ambiguity.
 *
 * **No newline preservation, no trim**: the contract is "one paragraph in,
 * one slice list out." Callers split on `\n` themselves and walk
 * paragraphs through this helper. That keeps the offset mapping simple —
 * paragraph-relative slices translate to source offsets via a single
 * paragraph-start addition. The geometry layer needs neither trim nor
 * newline handling; existing `wrapText` keeps both for the rendering path.
 *
 * **Boundary-character handling**: when a soft wrap drops a boundary
 * (space/hyphen) — e.g. `"hello world"` at width 5 produces visible lines
 * `["hello", "world"]` — the next slice's `startOffset` advances past the
 * dropped char so visual-line indices remain in source-position lockstep.
 * This means `text.length <= endOffset - startOffset` for soft-wrapped
 * lines (selection-range arithmetic uses the offsets, not the slice
 * length).
 *
 * Returns `[]` for empty text. Returns a single-slice passthrough for text
 * that fits in `width` without wrapping. Width `<= 0` is treated as
 * "don't wrap" (single passthrough slice) — callers receive geometry they
 * can project onto a clipped/zero-width content rect without a divide-by-zero.
 */
export function wrapTextWithOffsets(text: string, width: number): WrapTextSlice[] {
  if (text.length === 0) return []
  if (width <= 0) {
    // Edge case: caller gave us a non-positive width (clipped content rect,
    // pre-layout). Don't wrap; emit one passthrough so downstream offset
    // math doesn't have to special-case empty arrays.
    return [{ text, startOffset: 0, endOffset: text.length }]
  }

  const measurer = _scopedMeasurer
  const gWidthFn = measurer ? measurer.graphemeWidth.bind(measurer) : graphemeWidth

  // ANSI-aware grapheme split — zero-width tokens flow through with the
  // previous visible grapheme so they don't disturb the offset count.
  const graphemes = splitGraphemesAnsiAware(text)

  // Pre-compute each grapheme's source offset (start index in `text`).
  // `splitGraphemesAnsiAware` preserves all bytes, so offsets are simply
  // running cumulative lengths.
  const grapheneOffsets: number[] = new Array(graphemes.length)
  {
    let pos = 0
    for (let i = 0; i < graphemes.length; i++) {
      grapheneOffsets[i] = pos
      pos += graphemes[i]!.length
    }
  }

  const out: WrapTextSlice[] = []
  let currentLine = ""
  let currentWidth = 0
  let lineStartGraphemeIdx = 0

  // Last word-boundary break point inside the current line.
  let lastBreakIndex = -1 // char position within currentLine
  let lastBreakWidth = 0
  let lastBreakGraphemeIdx = -1 // index into `graphemes` AFTER the break

  // Last soft (intra-token) break point — used only when no hard break
  // fits. See `isSoftBreakPoint` for the rationale; same triple shape as
  // the hard-break tracker but stays unused unless we'd otherwise
  // character-wrap mid-token.
  let lastSoftBreakIndex = -1
  let lastSoftBreakWidth = 0
  let lastSoftBreakGraphemeIdx = -1

  function pushLine(endGraphemeIdx: number): void {
    // endGraphemeIdx is the FIRST grapheme that does NOT belong to this
    // line. The slice covers source [lineStartOffset, breakOffset).
    const startOffset = grapheneOffsets[lineStartGraphemeIdx] ?? text.length
    const endOffset =
      endGraphemeIdx < graphemes.length
        ? (grapheneOffsets[endGraphemeIdx] ?? text.length)
        : text.length
    out.push({ text: currentLine, startOffset, endOffset })
  }

  for (let i = 0; i < graphemes.length; i++) {
    const grapheme = graphemes[i]!
    const gWidth = gWidthFn(grapheme)

    // Zero-width: append without consuming visible width. Boundary
    // tracking is unaffected — these chars belong to the surrounding
    // grapheme cluster.
    if (gWidth === 0) {
      currentLine += grapheme
      continue
    }

    if (isWordBoundary(grapheme)) {
      // Boundary char: include if it fits, mark as break point.
      if (currentWidth + gWidth <= width) {
        currentLine += grapheme
        currentWidth += gWidth
        if (grapheme !== " " || !isBreakBeforeOperatorWith(graphemes, i, gWidthFn)) {
          lastBreakIndex = currentLine.length
          lastBreakWidth = currentWidth
          lastBreakGraphemeIdx = i + 1
        }
        continue
      }
      // Boundary char doesn't fit: break BEFORE it; the boundary is
      // swallowed (consumed as the break). The next slice's startOffset
      // jumps past it, so source coverage stays monotone.
      if (currentLine) {
        pushLine(i) // line ends just before the boundary
      }
      currentLine = ""
      currentWidth = 0
      // Skip the boundary character itself — start the next line from i+1.
      lineStartGraphemeIdx = i + 1
      lastBreakIndex = -1
      lastBreakWidth = 0
      lastBreakGraphemeIdx = -1
      lastSoftBreakIndex = -1
      lastSoftBreakWidth = 0
      lastSoftBreakGraphemeIdx = -1
      continue
    } else if (canBreakAnywhere(grapheme)) {
      // CJK: can break before this character. Mark and fall through to
      // the overflow check (CJK chars themselves are visible).
      lastBreakIndex = currentLine.length
      lastBreakWidth = currentWidth
      lastBreakGraphemeIdx = i
    }

    if (currentWidth + gWidth > width) {
      if (lastBreakIndex > 0 && lastBreakGraphemeIdx >= 0) {
        // Word-boundary wrap: rewind to last break point.
        const savedLine = currentLine
        // `lastBreakIndex` points just past the boundary grapheme, so the
        // slice INCLUDES the trailing word-boundary char (typically a
        // space). The next slice's `startOffset` already skips that
        // boundary, but the boundary still lives in `text`. Drop trailing
        // whitespace from the text so callers see clean line content
        // (parity with `wrapTextWithMeasurer`'s `trimEnd()`). Non-space
        // boundaries (hyphen, etc.) are not whitespace and pass through
        // untouched. @km/tui/softwrap-leading-space-on-wrap.
        currentLine = savedLine.slice(0, lastBreakIndex).trimEnd()
        pushLine(lastBreakGraphemeIdx)
        // Reset; rewind the loop counter so the rewind-target grapheme is
        // re-processed at the start of the next line.
        lineStartGraphemeIdx = lastBreakGraphemeIdx
        i = lastBreakGraphemeIdx - 1
        currentLine = ""
        currentWidth = 0
        lastBreakIndex = -1
        lastBreakWidth = 0
        lastBreakGraphemeIdx = -1
        lastSoftBreakIndex = -1
        lastSoftBreakWidth = 0
        lastSoftBreakGraphemeIdx = -1
      } else if (lastSoftBreakIndex > 0 && lastSoftBreakGraphemeIdx >= 0) {
        // Soft break inside a token (path/identifier separator): rewind
        // to AFTER the separator so `path/to` becomes `path/` + `to`.
        const savedLine = currentLine
        currentLine = savedLine.slice(0, lastSoftBreakIndex)
        pushLine(lastSoftBreakGraphemeIdx)
        lineStartGraphemeIdx = lastSoftBreakGraphemeIdx
        i = lastSoftBreakGraphemeIdx - 1
        currentLine = ""
        currentWidth = 0
        lastBreakIndex = -1
        lastBreakWidth = 0
        lastBreakGraphemeIdx = -1
        lastSoftBreakIndex = -1
        lastSoftBreakWidth = 0
        lastSoftBreakGraphemeIdx = -1
      } else {
        // No break point: hard char wrap. Push the current line, start a
        // new one with this grapheme.
        if (currentLine) {
          pushLine(i)
        }
        lineStartGraphemeIdx = i
        currentLine = grapheme
        currentWidth = gWidth
        lastBreakIndex = -1
        lastBreakWidth = 0
        lastBreakGraphemeIdx = -1
        lastSoftBreakIndex = -1
        lastSoftBreakWidth = 0
        lastSoftBreakGraphemeIdx = -1
      }
    } else {
      currentLine += grapheme
      currentWidth += gWidth
      // Track soft (intra-token) break points. Only meaningful if there
      // is already content before this separator on the line.
      if (
        currentLine.length > 1 &&
        isSoftBreakPoint(grapheme) &&
        !isNumericInfixSeparator(graphemes, i, gWidthFn)
      ) {
        lastSoftBreakIndex = currentLine.length
        lastSoftBreakWidth = currentWidth
        lastSoftBreakGraphemeIdx = i + 1
      }
    }
  }
  // Suppress unused-variable warning — symmetric bookkeeping for the
  // soft-break triple, kept for parity with the hard-break tracker.
  void lastSoftBreakWidth

  // Trailing content: push as the final line.
  if (currentLine || lineStartGraphemeIdx < graphemes.length) {
    pushLine(graphemes.length)
  }

  // Single-slice passthrough? Tell the caller "no wrap happened" by
  // returning empty — matches the WrapMeasurer contract documented in
  // `@silvery/ag/wrap-measurer`. The caller (geometry layer) synthesizes a
  // single passthrough slice from the source itself, avoiding an
  // allocation for the (very common) "fits in one line" case.
  if (out.length === 1 && out[0]!.startOffset === 0 && out[0]!.endOffset === text.length) {
    return []
  }

  // Suppress unused-variable warning — `lastBreakWidth` is part of the
  // bookkeeping triple that mirrors `wrapTextWithMeasurer`, kept for
  // symmetry / future re-use even though this offset-only variant doesn't
  // read it back.
  void lastBreakWidth

  return out
}

/**
 * Wrap text using an explicit measurer for grapheme width calculations.
 * When measurer is undefined, falls back to the module-level graphemeWidth.
 */
export function wrapTextWithMeasurer(
  text: string,
  width: number,
  measurer: Measurer | undefined,
  trim = false,
  _hard = false,
  preserveNewlines = true,
  truncateAtomicOverflow = false,
): string[] {
  if (width <= 0) {
    return []
  }

  const gWidthFn = measurer ? measurer.graphemeWidth.bind(measurer) : graphemeWidth

  const lines: string[] = []

  // Split by newlines first if preserving
  const inputLines = preserveNewlines ? text.split("\n") : [text.replace(/\n/g, " ")]

  for (const line of inputLines) {
    // Handle empty lines
    if (line === "") {
      lines.push("")
      continue
    }

    // If the line contains ANSI escape sequences, split them out so they
    // don't consume display width.  We interleave visible graphemes with
    // zero-width ANSI "tokens" that are appended to currentLine untouched.
    const graphemes = splitGraphemesAnsiAware(line)
    let currentLine = ""
    let currentWidth = 0
    let isFirstLineOfParagraph = true

    // Track the last valid break point
    let lastBreakIndex = -1 // Index in currentLine (character position)
    let lastBreakWidth = 0 // Width at break point
    let lastBreakGraphemeIndex = -1 // Index in graphemes array

    // Track the last soft break point (intra-token separator like `/`, `.`,
    // `_`, `:`). Soft breaks are SECONDARY: only used when no hard break
    // (space/hyphen) is available within the current line — the
    // `lastBreakIndex` triple takes precedence whenever it exists. Resets
    // alongside the hard-break triple every time a line is pushed.
    let lastSoftBreakIndex = -1
    let lastSoftBreakWidth = 0
    let lastSoftBreakGraphemeIndex = -1

    for (let i = 0; i < graphemes.length; i++) {
      const grapheme = graphemes[i]!
      const gWidth = gWidthFn(grapheme)

      // Handle zero-width characters
      if (gWidth === 0) {
        currentLine += grapheme
        continue
      }

      // In trim mode, skip leading spaces on continuation lines
      if (
        trim &&
        !isFirstLineOfParagraph &&
        currentWidth === 0 &&
        isWordBoundary(grapheme) &&
        grapheme !== "-"
      ) {
        continue
      }

      // Check if this grapheme is a break point
      // Break AFTER spaces/hyphens, or BEFORE CJK characters
      if (isWordBoundary(grapheme)) {
        // Include the boundary character, then mark as break point
        if (currentWidth + gWidth <= width) {
          currentLine += grapheme
          currentWidth += gWidth
          // Suppress break point if the next word is a lone operator (e.g. "+", "=")
          // to avoid orphaning operators at the start of the next line.
          if (grapheme !== " " || !isBreakBeforeOperatorWith(graphemes, i, gWidthFn)) {
            lastBreakIndex = currentLine.length
            lastBreakWidth = currentWidth
            lastBreakGraphemeIndex = i + 1
          }
          continue
        }
        // Space/hyphen doesn't fit — break here (before the boundary char).
        // The current line is complete; the boundary char is consumed as the break.
        if (currentLine) {
          let lineToAdd = currentLine
          if (trim) lineToAdd = lineToAdd.trimEnd()
          lines.push(lineToAdd)
          isFirstLineOfParagraph = false
        }
        currentLine = ""
        currentWidth = 0
        lastBreakIndex = -1
        lastBreakWidth = 0
        lastBreakGraphemeIndex = -1
        lastSoftBreakIndex = -1
        lastSoftBreakWidth = 0
        lastSoftBreakGraphemeIndex = -1
        continue
      } else if (canBreakAnywhere(grapheme)) {
        // CJK: can break before this character
        lastBreakIndex = currentLine.length
        lastBreakWidth = currentWidth
        lastBreakGraphemeIndex = i
      }

      // Would this grapheme overflow?
      if (currentWidth + gWidth > width) {
        if (lastBreakIndex > 0) {
          // We have a valid hard break point - use it.
          // Unconditional `trimEnd()`: `lastBreakIndex` points just past
          // the word-boundary grapheme so the slice INCLUDES the trailing
          // boundary character (typically a space). The next line's
          // `lastBreakGraphemeIndex` already skips past it, so keeping the
          // trailing space here double-counts the boundary — when this
          // wrapped line is rendered inside a Box with `backgroundColor`
          // (common for body cards), the trailing space paints as visible
          // chrome. `trim` controls only continuation-line LEADING-space
          // skipping; trailing whitespace from the rewind boundary always
          // drops. @km/tui/softwrap-leading-space-on-wrap.
          const lineToAdd = currentLine.slice(0, lastBreakIndex).trimEnd()
          lines.push(lineToAdd)
          isFirstLineOfParagraph = false

          // Reset and continue from break point
          currentLine = currentLine.slice(lastBreakIndex)
          currentWidth = currentWidth - lastBreakWidth

          // Rewind to process graphemes after the break
          i = lastBreakGraphemeIndex - 1
          currentLine = ""
          currentWidth = 0
          lastBreakIndex = -1
          lastBreakWidth = 0
          lastBreakGraphemeIndex = -1
          lastSoftBreakIndex = -1
          lastSoftBreakWidth = 0
          lastSoftBreakGraphemeIndex = -1
        } else if (lastSoftBreakIndex > 0) {
          // Soft break available inside the current token (e.g. `path/to`
          // becomes `path/` + `to`). Used only when no hard break fits on
          // the current line — paths and identifiers wrap at separators
          // instead of either overflowing or doing mid-word char wrap.
          // Trailing whitespace dropped unconditionally — see hard-break
          // branch above for rationale.
          const lineToAdd = currentLine.slice(0, lastSoftBreakIndex).trimEnd()
          lines.push(lineToAdd)
          isFirstLineOfParagraph = false

          // Rewind to the soft-break point: re-process graphemes from the
          // position AFTER the separator. This matches the hard-break path
          // so soft-wrapped continuation lines align with the rest of the
          // wrap algorithm (no special start-of-continuation handling).
          i = lastSoftBreakGraphemeIndex - 1
          currentLine = ""
          currentWidth = 0
          lastBreakIndex = -1
          lastBreakWidth = 0
          lastBreakGraphemeIndex = -1
          lastSoftBreakIndex = -1
          lastSoftBreakWidth = 0
          lastSoftBreakGraphemeIndex = -1
        } else if (truncateAtomicOverflow) {
          // No break point found AND wrap-truncate mode is active — emit
          // ellipsis-truncated line and skip the rest of the unbreakable
          // run until we hit a word boundary (where wrapping resumes).
          // Implements `wrap="wrap-truncate"` per Text.md — CSS analogue
          // `overflow-wrap: break-word` + `text-overflow: ellipsis`.
          //
          // Algorithm:
          // 1. Trim trailing graphemes from currentLine until ellipsis fits.
          // 2. Push `<currentLine prefix> + …` as the truncated line.
          // 3. Fast-forward `i` past the unbreakable run (until next
          //    word-boundary grapheme) so subsequent text resumes wrapping.
          const ellipsis = "…"
          const ellipsisWidth = gWidthFn(ellipsis)
          // Build the truncated prefix by trimming graphemes from the end
          // of currentLine until ellipsis fits within `width`. Split once,
          // pop graphemes off the tail (O(n) instead of O(n²) re-split).
          const lineGraphemes = splitGraphemes(currentLine)
          let truncatedWidth = currentWidth
          while (truncatedWidth + ellipsisWidth > width && lineGraphemes.length > 0) {
            const last = lineGraphemes.pop()!
            truncatedWidth -= gWidthFn(last)
          }
          let truncatedLine = lineGraphemes.join("")
          if (trim) truncatedLine = truncatedLine.trimEnd()
          lines.push(truncatedLine + ellipsis)
          isFirstLineOfParagraph = false

          // Fast-forward `i` past the rest of the unbreakable run. We're
          // currently at index `i` (the grapheme that didn't fit). Advance
          // until we find a word-boundary or soft-break grapheme — that's
          // where wrapping can legitimately resume on the next iteration.
          let j = i
          while (
            j < graphemes.length &&
            !isWordBoundary(graphemes[j]!) &&
            !canBreakAnywhere(graphemes[j]!)
          ) {
            j++
          }
          // Resume at the next boundary, consuming the current grapheme
          // when it is itself a too-wide CJK boundary (j === i).
          i = Math.max(i, j - 1)
          currentLine = ""
          currentWidth = 0
          lastBreakIndex = -1
          lastBreakWidth = 0
          lastBreakGraphemeIndex = -1
          lastSoftBreakIndex = -1
          lastSoftBreakWidth = 0
          lastSoftBreakGraphemeIndex = -1
        } else {
          // No break point found - must do character wrap
          if (currentLine) {
            if (trim) currentLine = currentLine.trimEnd()
            lines.push(currentLine)
            isFirstLineOfParagraph = false
          }
          currentLine = grapheme
          currentWidth = gWidth
          lastBreakIndex = -1
          lastBreakWidth = 0
          lastBreakGraphemeIndex = -1
          lastSoftBreakIndex = -1
          lastSoftBreakWidth = 0
          lastSoftBreakGraphemeIndex = -1
        }
      } else {
        currentLine += grapheme
        currentWidth += gWidth
        // Track soft break points (path-style separators). Mark AFTER the
        // separator so `path/to` breaks as `path/` + `to`. Only useful if
        // there's already content before this separator on the line — a
        // leading separator has nothing to keep with its left context.
        if (
          currentLine.length > 1 &&
          isSoftBreakPoint(grapheme) &&
          !isNumericInfixSeparator(graphemes, i, gWidthFn)
        ) {
          lastSoftBreakIndex = currentLine.length
          lastSoftBreakWidth = currentWidth
          lastSoftBreakGraphemeIndex = i + 1
        }
      }
    }
    // Suppress unused-variable warning — `lastSoftBreakWidth` is part of
    // the bookkeeping triple kept symmetric with `lastBreakWidth` for
    // future use; the width itself isn't read back when soft-wrapping.
    void lastSoftBreakWidth

    // Push remaining content
    if (currentLine) {
      lines.push(currentLine)
    }
  }

  // Fix OSC 8 hyperlink state across wrapped lines — each line must be self-contained
  if (text.includes("\x1b]8;;")) {
    fixOsc8AcrossWrappedLines(lines)
  }

  // Fix SGR fg/attr state across wrapped lines — a nested <Text color/bold/…>
  // emits inline push/pop ANSI; without this the colour/attr is lost on every
  // continuation line. Sibling of the OSC 8 fix above.
  // See @km/code/v0.2/19690-status-tuple-wrap-color.
  if (lines.length > 1 && text.includes("\x1b[")) {
    fixSgrAcrossWrappedLines(lines)
  }

  return lines
}

/**
 * Post-process wrapped lines to ensure OSC 8 hyperlink sequences are self-contained per line.
 * When wrapping splits text containing OSC 8 sequences across lines, the open/close sequences
 * may end up on different lines. This closes unclosed hyperlinks at line ends and re-opens
 * them on continuation lines. Mutates the array in place.
 *
 * The greedy `wrapText` path calls this inline; the Knuth-Plass `optimalWrap`
 * path (`wrap="even"`) lives in a sibling module (`pipeline/pretext.ts`) and
 * applies it via `formatTextLines`. Both must run it: a continuation line that
 * carries only an OSC 8 CLOSE (no matching OPEN) makes `parseAnsiText` fall back
 * to un-stripped source text and leak `]8;;\` as literal cells.
 * See `@km/code/v0.2/19654-osc-link-leak`.
 */
export function fixOsc8AcrossWrappedLines(lines: string[]): void {
  let activeHref: string | null = null

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!

    // Re-open hyperlink from previous line
    if (activeHref !== null) {
      line = reopenHyperlink(activeHref) + line
    }

    // Scan line for OSC 8 sequences to determine end-of-line state
    let lineHref: string | null = activeHref
    const osc8Matches = line.matchAll(/\x1b\]8;;([^\x07\x1b]*)(?:\x07|\x1b\\)/g)
    for (const m of osc8Matches) {
      lineHref = m[1] === "" ? null : m[1]!
    }

    // Close unclosed hyperlink at line end
    if (lineHref !== null) {
      line += "\x1b]8;;\x1b\\"
    }

    lines[i] = line
    activeHref = lineHref
  }
}

/**
 * Reconstruct the active SGR style (fg + attributes, never bg) carried by a
 * parsed segment, or null when nothing visual is active.
 *
 * Background is intentionally excluded: nested-`<Text>` backgrounds are tracked
 * as `BgSegment`s and painted at the buffer level (see `collectTextWithBg`),
 * never embedded in the inline ANSI stream this operates on. Re-emitting a bg
 * here would double-paint and bleed.
 */
function activeSgrStyle(seg: StyledSegment): Style | null {
  const fg = seg.fg ?? null
  const underlineColor = seg.underlineColor ?? null
  const attrs = {
    bold: seg.bold,
    dim: seg.dim,
    italic: seg.italic,
    underline: seg.underline,
    underlineStyle: seg.underlineStyle,
    inverse: seg.inverse,
    strikethrough: seg.strikethrough,
    overline: seg.overline,
  }
  const hasAttr =
    Boolean(attrs.bold) ||
    Boolean(attrs.dim) ||
    Boolean(attrs.italic) ||
    Boolean(attrs.underline) ||
    Boolean(attrs.underlineStyle) ||
    Boolean(attrs.inverse) ||
    Boolean(attrs.strikethrough) ||
    Boolean(attrs.overline)
  if (fg === null && underlineColor === null && !hasAttr) return null
  return { fg, bg: null, attrs, underlineColor }
}

/**
 * The active SGR style at the END of a line — after every code, including a
 * trailing close that has no text after it (`…epsilon\x1b[39m`). `parseAnsiText`
 * only emits segments for text runs, so a sentinel space is appended to force a
 * final segment that captures the true end-of-line state.
 */
function endOfLineSgrStyle(line: string): Style | null {
  const segs = parseAnsiText(line + " ")
  const last = segs.length > 0 ? segs[segs.length - 1] : undefined
  return last ? activeSgrStyle(last) : null
}

/**
 * Post-process wrapped lines so each is self-contained for SGR foreground +
 * attributes — the sibling of {@link fixOsc8AcrossWrappedLines}.
 *
 * A nested `<Text color>` / `<Text bold>` emits its style as inline push/pop
 * ANSI inside the parent's collected text (render-text.ts `applyTextStyleAnsi`).
 * When the styled run soft-wraps, the OPEN SGR sits on the first line and every
 * continuation line is rendered independently from `baseStyle` — so the color /
 * attribute is silently lost on all lines after the first (the live symptom in
 * `@km/code/v0.2/19690-status-tuple-wrap-color`: an inline-code status tuple
 * renders coloured on `M` but default on the wrapped `@km/…` path).
 *
 * This re-opens the active style at the start of each continuation line and
 * closes it at line end, so every line stands alone. Background is excluded by
 * construction (see {@link activeSgrStyle}). Mutates `lines` in place.
 *
 * A single (non-nested) coloured `<Text>` never hit this bug: its colour is a
 * node-level `style.color` applied to every cell, independent of inline ANSI.
 */
export function fixSgrAcrossWrappedLines(lines: string[]): void {
  let carry: Style | null = null
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!
    if (carry !== null) line = styleToAnsiCodes(carry) + line
    const end = endOfLineSgrStyle(line)
    if (end !== null) line += styleResetCodes(end)
    lines[i] = line
    carry = end
  }
}

/**
 * Slice text by display width (from start).
 * Returns the first `maxWidth` columns of text.
 * Uses the default measurer for width calculations.
 * Handles both ANSI-styled and plain text.
 *
 * @param text - The text to slice
 * @param maxWidth - Maximum display width to keep from the start
 * @returns Sliced string from the start
 */
export function sliceByWidth(text: string, maxWidth: number): string {
  return (_scopedMeasurer ?? getDefaultMeasurer()).sliceByWidth(text, maxWidth)
}

/**
 * Slice a string by display width range.
 * Like string.slice() but works with display columns.
 *
 * @param text - The text to slice
 * @param start - Start display column (inclusive)
 * @param end - End display column (exclusive)
 * @returns Sliced string
 */
export function sliceByWidthRange(text: string, start: number, end?: number): string {
  const graphemes = splitGraphemes(text)
  let result = ""
  let currentCol = 0
  const endCol = end ?? Number.POSITIVE_INFINITY

  for (const grapheme of graphemes) {
    const gWidth = graphemeWidth(grapheme)

    // Haven't reached start yet
    if (currentCol + gWidth <= start) {
      currentCol += gWidth
      continue
    }

    // Past the end
    if (currentCol >= endCol) {
      break
    }

    // This grapheme is at least partially in range
    result += grapheme
    currentCol += gWidth
  }

  return result
}

/**
 * Slice text by display width from the end.
 * Returns the last `maxWidth` columns of text.
 * Uses the default measurer for width calculations.
 *
 * @param text - The text to slice
 * @param maxWidth - Maximum display width to keep from the end
 * @returns Sliced string from the end
 */
export function sliceByWidthFromEnd(text: string, maxWidth: number): string {
  return (_scopedMeasurer ?? getDefaultMeasurer()).sliceByWidthFromEnd(text, maxWidth)
}

// ============================================================================
// Buffer Writing
// ============================================================================

/**
 * Write styled text to a terminal buffer.
 *
 * Handles:
 * - Multi-byte graphemes (emoji, combining characters)
 * - Wide characters (CJK) that take 2 cells
 * - Zero-width characters (appended to previous cell)
 *
 * @param buffer - The buffer to write to
 * @param x - Starting column
 * @param y - Row
 * @param text - Text to write
 * @param style - Style to apply
 * @returns The ending column (x + display_width)
 */
export function writeTextToBuffer(
  buffer: TerminalBuffer,
  x: number,
  y: number,
  text: string,
  style: Style = { fg: null, bg: null, attrs: {} },
): number {
  // Cells hold printable text.
  const graphemes = splitGraphemes(stripControls(text))
  let col = x
  let combineCell: Cell | null = null

  for (const grapheme of graphemes) {
    const width = graphemeWidth(grapheme)

    if (width === 0) {
      // Zero-width character: combine with previous cell.
      // Use readCellInto to avoid allocating a fresh Cell on each combine.
      if (col > 0 && buffer.inBounds(col - 1, y)) {
        // Lazy-init reusable cell (zero-width combining is uncommon)
        combineCell ??= createMutableCell()
        buffer.readCellInto(col - 1, y, combineCell)
        combineCell.char = combineCell.char + grapheme
        buffer.setCell(col - 1, y, { ...combineCell, preserveHyperlink: true })
      }
    } else if (width === 1) {
      // Normal single-width character
      if (buffer.inBounds(col, y)) {
        buffer.setCell(col, y, {
          char: grapheme,
          fg: style.fg,
          bg: style.bg,
          attrs: style.attrs,
          wide: false,
          continuation: false,
        })
      }
      col++
    } else if (width === 2) {
      // Wide character: takes 2 cells
      // For text-presentation emoji, add VS16 so terminals render at 2 columns
      const outputChar = ensureEmojiPresentation(grapheme)
      if (buffer.inBounds(col, y)) {
        buffer.setCell(col, y, {
          char: outputChar,
          fg: style.fg,
          bg: style.bg,
          attrs: style.attrs,
          wide: true,
          continuation: false,
        })
      }
      if (buffer.inBounds(col + 1, y)) {
        buffer.setCell(col + 1, y, {
          char: "",
          fg: style.fg,
          bg: style.bg,
          attrs: style.attrs,
          wide: false,
          continuation: true,
        })
      }
      col += 2
    }

    // Stop if we've gone past the buffer edge
    if (col >= buffer.width) {
      break
    }
  }

  return col
}

/**
 * Write styled text to a buffer with automatic truncation.
 *
 * @param buffer - The buffer to write to
 * @param x - Starting column
 * @param y - Row
 * @param text - Text to write
 * @param maxWidth - Maximum width (truncate if exceeded)
 * @param style - Style to apply
 * @param ellipsis - Ellipsis for truncated text
 */
export function writeTextTruncated(
  buffer: TerminalBuffer,
  x: number,
  y: number,
  text: string,
  maxWidth: number,
  style: Style = { fg: null, bg: null, attrs: {} },
  ellipsis = "\u2026",
): void {
  const textWidth = displayWidth(text)

  if (textWidth <= maxWidth) {
    writeTextToBuffer(buffer, x, y, text, style)
  } else {
    const truncated = truncateText(text, maxWidth, ellipsis)
    writeTextToBuffer(buffer, x, y, truncated, style)
  }
}

/**
 * Write multiple lines of styled text to a buffer.
 *
 * @param buffer - The buffer to write to
 * @param x - Starting column
 * @param y - Starting row
 * @param lines - Lines to write
 * @param style - Style to apply
 */
export function writeLinesToBuffer(
  buffer: TerminalBuffer,
  x: number,
  y: number,
  lines: string[],
  style: Style = { fg: null, bg: null, attrs: {} },
): void {
  for (let i = 0; i < lines.length; i++) {
    if (y + i >= buffer.height) break
    writeTextToBuffer(buffer, x, y + i, lines[i]!, style)
  }
}

// ============================================================================
// ANSI-Aware Operations
// ============================================================================

/**
 * Strip all ANSI escape codes from a string.
 *
 * Handles:
 * - CSI sequences (cursor movement, colors, SGR, etc.)
 * - OSC sequences (window titles, hyperlinks)
 * - Single-character escape sequences
 * - Character set selection
 */
export function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\[[0-9;:?]*[A-Za-z]/g, "") // ESC CSI sequences (including SGR with colons)
    .replace(/\x9b[0-9;:?]*[A-Za-z]/g, "") // C1 CSI sequences
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "") // ESC OSC sequences
    .replace(/\x9d[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)/g, "") // C1 OSC sequences
    .replace(/\x1b[DME78]/g, "") // Single-char sequences
    .replace(/\x1b\(B/g, "") // Character set selection
}

/**
 * Get display width of text with ANSI sequences.
 * ANSI sequences don't contribute to display width.
 */
export function displayWidthAnsi(text: string): number {
  return displayWidth(stripAnsi(text))
}

/**
 * Truncate text that may contain ANSI sequences.
 * Preserves ANSI codes while truncating visible characters.
 *
 * Note: This is a simplified implementation that strips ANSI before
 * truncation. For proper ANSI-aware truncation, consider using
 * slice-ansi or similar library.
 */
export function truncateAnsi(text: string, maxWidth: number, ellipsis = "\u2026"): string {
  // Simple approach: if text has ANSI, strip and truncate
  // A more sophisticated approach would preserve styles
  const stripped = stripAnsi(text)
  return truncateText(stripped, maxWidth, ellipsis)
}

// ============================================================================
// ANSI Parsing
// ============================================================================

// BG_OVERRIDE_CODE is imported from ansi and re-exported at top of file

/** Styled text segment with associated ANSI colors/attributes */
export interface StyledSegment {
  text: string
  fg?: number | null // SGR color code (30-37, 90-97, or 38;5;N / 38;2;r;g;b)
  bg?: number | null // SGR color code (40-47, 100-107, or 48;5;N / 48;2;r;g;b)
  /**
   * Underline color (SGR 58).
   * Same format as fg/bg: packed RGB with 0x1000000 marker, or 256-color index.
   */
  underlineColor?: number | null
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  /**
   * Underline style variant (SGR 4:x).
   * Uses UnderlineStyle from buffer.ts.
   */
  underlineStyle?: UnderlineStyle
  inverse?: boolean
  /** Strikethrough (SGR 9 on, SGR 29 off). */
  strikethrough?: boolean
  /** Overline (SGR 53 on, SGR 55 off). */
  overline?: boolean
  bgOverride?: boolean // Set when BG_OVERRIDE_CODE (9999) is present
  /**
   * OSC 8 hyperlink URL.
   * Set when the segment is inside an OSC 8 hyperlink sequence.
   */
  hyperlink?: string
  /**
   * True when the foreground color was specified using colon-separated SGR
   * (e.g., `38:2::255:100:0m` instead of `38;2;255;100;0m`).
   * Used to preserve the original format in round-trip output.
   */
  colonFg?: boolean
  /**
   * True when the background color was specified using colon-separated SGR.
   */
  colonBg?: boolean
}

/**
 * Map SGR 4:x subparameter to underline style.
 * 0=none, 1=single, 2=double, 3=curly, 4=dotted, 5=dashed
 */
function parseUnderlineStyle(subparam: number): UnderlineStyle {
  switch (subparam) {
    case 0:
      return false
    case 1:
      return "single"
    case 2:
      return "double"
    case 3:
      return "curly"
    case 4:
      return "dotted"
    case 5:
      return "dashed"
    default:
      return "single" // Unknown, default to single
  }
}

function packRgb(r: number, g: number, b: number): number {
  return 0x1000000 | ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)
}

function parseColonRgb(subparts: number[]): number | null {
  if (subparts.length < 5) return null
  const [r, g, b] = subparts.slice(-3)
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null
  return packRgb(r!, g!, b!)
}

/**
 * Parse text with ANSI escape sequences into styled segments.
 * Handles basic SGR (Select Graphic Rendition) codes including:
 * - Standard colors (30-37, 40-47, 90-97, 100-107)
 * - Extended colors (38;5;N, 48;5;N for 256-color, 38;2;r;g;b, 48;2;r;g;b for RGB)
 * - Underline styles (4:x where x = 0-5)
 * - Underline color (58;5;N for 256-color, 58;2;r;g;b for RGB)
 */
export function parseAnsiText(text: string): StyledSegment[] {
  const segments: StyledSegment[] = []

  // Step 1: Strip non-SGR CSI sequences (cursor movement, erase, etc.) that would
  // otherwise leak through as literal text. SGR sequences end in 'm'; all
  // other CSI sequences (ending in A-L, H, J, K, S, T, etc.) are stripped.
  // Handles both ESC-based CSI (\x1b[) and C1 CSI (\x9b).
  // This must happen BEFORE OSC 8 processing so hyperlink position tracking
  // is based on the cleaned text (no position drift from stripped sequences).
  const sanitizedText = text
    .replace(/\x1b\[[0-9;:]*[A-LN-Za-ln-z@`]/g, "")
    .replace(/\x9b[0-9;:]*[A-LN-Za-ln-z@`]/g, "")

  // Step 2: Strip OSC 8 hyperlink sequences and build a position-to-URL map.
  // OSC 8 format: \x1b]8;;URL(\x1b\\ | \x07) for open, \x1b]8;;(\x1b\\ | \x07) for close.
  // Also handles C1 OSC (\x9d) form: \x9d8;;URL(\x1b\\ | \x07 | \x9c)
  // We strip these from the text before SGR parsing and track which character
  // positions map to which hyperlink URL.
  //
  // Hyperlink format metadata is encoded in the URL using control char prefixes:
  //   \x01c1b\x02  = C1 OSC intro + BEL terminator
  //   \x01c1s\x02  = C1 OSC intro + ST terminator
  //   \x01e7b\x02  = ESC OSC intro + BEL terminator
  //   (no prefix)  = ESC OSC intro + ST terminator (default)
  // bufferToStyledText reads these prefixes to emit the original format.
  const oscPattern = /(?:\x1b\]|\x9d)8;;([^\x07\x1b\x9c]*)(?:\x07|\x1b\\|\x9c)/g
  let currentHyperlink: string | undefined
  // Map from character index in cleaned text to hyperlink URL
  const hyperlinkRanges: Array<{ start: number; end: number; url: string }> = []
  let rangeStart = -1
  let cleaned = ""
  let oscMatch: RegExpExecArray | null
  let oscLastIndex = 0

  while ((oscMatch = oscPattern.exec(sanitizedText)) !== null) {
    // Append text between last OSC and this one (preserving SGR codes)
    cleaned += sanitizedText.slice(oscLastIndex, oscMatch.index)
    const url = oscMatch[1]!

    // Detect format: C1 vs ESC intro, BEL vs ST terminator
    const matchStr = oscMatch[0]
    const isC1 = matchStr.charCodeAt(0) === 0x9d
    const lastChar = matchStr.charCodeAt(matchStr.length - 1)
    const isBel = lastChar === 0x07
    const isSt9c = lastChar === 0x9c

    if (url === "") {
      // Close hyperlink — format prefix matches the open sequence
      if (currentHyperlink && rangeStart >= 0) {
        hyperlinkRanges.push({ start: rangeStart, end: cleaned.length, url: currentHyperlink })
      }
      currentHyperlink = undefined
      rangeStart = -1
    } else {
      // Open hyperlink — encode format metadata in URL prefix
      if (currentHyperlink && rangeStart >= 0) {
        // Close previous unclosed hyperlink
        hyperlinkRanges.push({ start: rangeStart, end: cleaned.length, url: currentHyperlink })
      }
      // Encode hyperlink format as a prefix on the URL:
      //   \x01c1b\x02 = C1 intro + BEL terminator
      //   \x01c1s\x02 = C1 intro + ST terminator (ESC \ or C1 ST \x9c)
      //   \x01e7b\x02 = ESC intro + BEL terminator
      //   no prefix   = ESC intro + ST terminator (default)
      let encodedUrl = url
      if (isC1 && (isBel || isSt9c)) {
        encodedUrl = `\x01c1b\x02${url}`
      } else if (isC1) {
        encodedUrl = `\x01c1s\x02${url}`
      } else if (isBel) {
        encodedUrl = `\x01e7b\x02${url}`
      }
      // else: ESC + ST = default, no prefix needed
      currentHyperlink = encodedUrl
      rangeStart = cleaned.length
    }

    oscLastIndex = oscMatch.index + oscMatch[0].length
  }
  // Append remaining text after last OSC
  cleaned += sanitizedText.slice(oscLastIndex)
  // Close any still-open hyperlink
  if (currentHyperlink && rangeStart >= 0) {
    hyperlinkRanges.push({ start: rangeStart, end: cleaned.length, url: currentHyperlink })
  }

  // A close-only OSC 8 sequence still needs stripping, even without a linked range.
  const processText = cleaned

  // Extended pattern: matches SGR with semicolons AND colons (for 4:x, 58:2::r:g:b)
  // Handles both ESC-based CSI (\x1b[) and C1 CSI (\x9b)
  const ansiPattern = /(?:\x1b\[|\x9b)([0-9;:]*)m/g

  let currentStyle: Omit<StyledSegment, "text"> = {}
  let lastIndex = 0
  let match: RegExpExecArray | null

  // Helper to find hyperlink URL for a position in the cleaned text.
  // Positions in cleaned text map directly to hyperlinkRanges since OSC 8
  // sequences were stripped but SGR sequences remain at the same indices.
  function getHyperlinkAt(pos: number): string | undefined {
    for (const range of hyperlinkRanges) {
      if (pos >= range.start && pos < range.end) return range.url
    }
    return undefined
  }

  while ((match = ansiPattern.exec(processText)) !== null) {
    // Add text before this escape sequence
    if (match.index > lastIndex) {
      const content = processText.slice(lastIndex, match.index)
      if (content.length > 0) {
        if (hyperlinkRanges.length > 0) {
          // Split content into runs by hyperlink URL.
          // lastIndex is the position of content[0] in processText/cleaned.
          let segStart = 0
          for (let ci = 0; ci < content.length; ci++) {
            const hl = getHyperlinkAt(lastIndex + ci)
            const prevHl = ci > 0 ? getHyperlinkAt(lastIndex + ci - 1) : undefined
            if (ci > 0 && hl !== prevHl) {
              const sub = content.slice(segStart, ci)
              if (sub.length > 0) {
                const seg: StyledSegment = { text: sub, ...currentStyle }
                if (prevHl) seg.hyperlink = prevHl
                segments.push(seg)
              }
              segStart = ci
            }
          }
          // Push remaining
          const sub = content.slice(segStart)
          if (sub.length > 0) {
            const hl = getHyperlinkAt(lastIndex + segStart)
            const seg: StyledSegment = { text: sub, ...currentStyle }
            if (hl) seg.hyperlink = hl
            segments.push(seg)
          }
        } else {
          segments.push({ text: content, ...currentStyle })
        }
      }
    }

    // Parse SGR codes - split by semicolon first, then handle colon subparams
    const rawParams = match[1]!

    // Handle colon-separated sequences (like 4:3 for curly underline, 58:2::r:g:b)
    // Split by semicolon first to get top-level params
    const params = rawParams.split(";")

    for (let i = 0; i < params.length; i++) {
      const param = params[i]!

      // Check if this param has colon subparameters (e.g., "4:3", "58:2::255:0:0")
      if (param.includes(":")) {
        const subparts = param.split(":").map((s) => (s === "" ? 0 : Number(s)))
        const mainCode = subparts[0]!

        if (mainCode === 4) {
          // SGR 4:x - underline style
          const styleCode = subparts[1] ?? 1
          currentStyle.underlineStyle = parseUnderlineStyle(styleCode)
          currentStyle.underline = currentStyle.underlineStyle !== false
        } else if (mainCode === 58) {
          // SGR 58 - underline color
          // Format: 58:5:N, 58:2::r:g:b, 58:2:r:g:b, or 58:2:colorspace:r:g:b.
          if (subparts[1] === 5 && subparts[2] !== undefined) {
            currentStyle.underlineColor = subparts[2]
          } else if (subparts[1] === 2) {
            const rgb = parseColonRgb(subparts)
            if (rgb !== null) currentStyle.underlineColor = rgb
          }
        } else if (mainCode === 38) {
          // SGR 38:2::r:g:b or 38:5:N format (colon-separated)
          if (subparts[1] === 5 && subparts[2] !== undefined) {
            currentStyle.fg = subparts[2]
            currentStyle.colonFg = true
          } else if (subparts[1] === 2) {
            const rgb = parseColonRgb(subparts)
            if (rgb !== null) {
              currentStyle.fg = rgb
              currentStyle.colonFg = true
            }
          }
        } else if (mainCode === 48) {
          // SGR 48:2::r:g:b or 48:5:N format (colon-separated)
          if (subparts[1] === 5 && subparts[2] !== undefined) {
            currentStyle.bg = subparts[2]
            currentStyle.colonBg = true
          } else if (subparts[1] === 2) {
            const rgb = parseColonRgb(subparts)
            if (rgb !== null) {
              currentStyle.bg = rgb
              currentStyle.colonBg = true
            }
          }
        }
        continue
      }

      // Standard semicolon-separated params
      const code = Number(param)
      switch (code) {
        case 0:
          // Reset
          currentStyle = {}
          break
        case 1:
          currentStyle.bold = true
          break
        case 2:
          currentStyle.dim = true
          break
        case 3:
          currentStyle.italic = true
          break
        case 4:
          // Plain SGR 4 - simple underline (no subparam)
          currentStyle.underline = true
          currentStyle.underlineStyle = "single"
          break
        case 7:
          currentStyle.inverse = true
          break
        case 9:
          // SGR 9 - strikethrough on
          currentStyle.strikethrough = true
          break
        case 22:
          currentStyle.bold = false
          currentStyle.dim = false
          break
        case 23:
          currentStyle.italic = false
          break
        case 24:
          // SGR 24 - underline off
          currentStyle.underline = false
          currentStyle.underlineStyle = false
          break
        case 27:
          currentStyle.inverse = false
          break
        case 29:
          // SGR 29 - strikethrough off
          currentStyle.strikethrough = false
          break
        case 30:
        case 31:
        case 32:
        case 33:
        case 34:
        case 35:
        case 36:
        case 37:
          currentStyle.fg = code
          break
        case 38: {
          // Extended color: 38;5;N (256 color) or 38;2;r;g;b (true color)
          // Semicolon-separated — clear colonFg flag
          const nextParams = params.slice(i + 1).map(Number)
          currentStyle.colonFg = undefined
          if (nextParams[0] === 5 && nextParams[1] !== undefined) {
            currentStyle.fg = nextParams[1]
            i += 2
          } else if (nextParams[0] === 2 && nextParams[3] !== undefined) {
            // True color - store as RGB values packed
            currentStyle.fg =
              0x1000000 |
              ((nextParams[1]! & 0xff) << 16) |
              ((nextParams[2]! & 0xff) << 8) |
              (nextParams[3]! & 0xff)
            i += 4
          }
          break
        }
        case 39:
          currentStyle.fg = null // Default foreground
          break
        case 40:
        case 41:
        case 42:
        case 43:
        case 44:
        case 45:
        case 46:
        case 47:
          currentStyle.bg = code
          break
        case 48: {
          // Extended color: 48;5;N (256 color) or 48;2;r;g;b (true color)
          // Semicolon-separated — clear colonBg flag
          const nextParams = params.slice(i + 1).map(Number)
          currentStyle.colonBg = undefined
          if (nextParams[0] === 5 && nextParams[1] !== undefined) {
            currentStyle.bg = nextParams[1]
            i += 2
          } else if (nextParams[0] === 2 && nextParams[3] !== undefined) {
            // True color - store as RGB values packed
            currentStyle.bg =
              0x1000000 |
              ((nextParams[1]! & 0xff) << 16) |
              ((nextParams[2]! & 0xff) << 8) |
              (nextParams[3]! & 0xff)
            i += 4
          }
          break
        }
        case 49:
          currentStyle.bg = null // Default background
          break
        case 53:
          // SGR 53 - overline on
          currentStyle.overline = true
          break
        case 55:
          // SGR 55 - overline off
          currentStyle.overline = false
          break
        case 58: {
          // Underline color: 58;5;N (256 color) or 58;2;r;g;b (true color)
          const nextParams = params.slice(i + 1).map(Number)
          if (nextParams[0] === 5 && nextParams[1] !== undefined) {
            currentStyle.underlineColor = nextParams[1]
            i += 2
          } else if (nextParams[0] === 2 && nextParams[3] !== undefined) {
            // True color - store as RGB values packed
            currentStyle.underlineColor =
              0x1000000 |
              ((nextParams[1]! & 0xff) << 16) |
              ((nextParams[2]! & 0xff) << 8) |
              (nextParams[3]! & 0xff)
            i += 4
          }
          break
        }
        case 59:
          currentStyle.underlineColor = null // Default underline color
          break
        case 90:
        case 91:
        case 92:
        case 93:
        case 94:
        case 95:
        case 96:
        case 97:
          currentStyle.fg = code // Bright foreground colors
          break
        case 100:
        case 101:
        case 102:
        case 103:
        case 104:
        case 105:
        case 106:
        case 107:
          currentStyle.bg = code // Bright background colors
          break
        case BG_OVERRIDE_CODE:
          // Private code: signals intentional bg override, skip conflict detection
          currentStyle.bgOverride = true
          break
      }
    }

    lastIndex = match.index + match[0].length
  }

  // Add remaining text
  if (lastIndex < processText.length) {
    const content = processText.slice(lastIndex)
    if (content.length > 0) {
      if (hyperlinkRanges.length > 0) {
        // Split remaining content by hyperlink URL
        let segStart = 0
        for (let ci = 0; ci < content.length; ci++) {
          const hl = getHyperlinkAt(lastIndex + ci)
          const prevHl = ci > 0 ? getHyperlinkAt(lastIndex + ci - 1) : undefined
          if (ci > 0 && hl !== prevHl) {
            const sub = content.slice(segStart, ci)
            if (sub.length > 0) {
              const seg: StyledSegment = { text: sub, ...currentStyle }
              if (prevHl) seg.hyperlink = prevHl
              segments.push(seg)
            }
            segStart = ci
          }
        }
        const sub = content.slice(segStart)
        if (sub.length > 0) {
          const hl = getHyperlinkAt(lastIndex + segStart)
          const seg: StyledSegment = { text: sub, ...currentStyle }
          if (hl) seg.hyperlink = hl
          segments.push(seg)
        }
      } else {
        segments.push({ text: content, ...currentStyle })
      }
    }
  }

  return segments
}

const ANSI_TEST_REGEX = /\x1b(?:\[[0-9;:]*[A-Za-z]|\])|\x9b[\x30-\x3f]*[\x40-\x7e]|\x9d/

/**
 * Check if text contains ANSI escape sequences (SGR or OSC).
 * Detects both ESC-based (7-bit) and C1 (8-bit) forms:
 * - ESC [ params final (CSI)
 * - ESC ] (OSC)
 * - U+009B params final (C1 CSI)
 * - U+009D (C1 OSC)
 */
export function hasAnsi(text: string): boolean {
  // Use a non-global regex for RegExp.test() to avoid lastIndex issues
  return ANSI_TEST_REGEX.test(text)
}

// ============================================================================
// Measurement Utilities
// ============================================================================

/**
 * Measure the dimensions of multi-line text.
 *
 * @param text - Text to measure (may contain newlines)
 * @returns { width, height } in display columns and rows
 */
export function measureText(text: string): { width: number; height: number } {
  const lines = text.split("\n")
  let maxWidth = 0

  for (const line of lines) {
    const lineWidth = displayWidth(line)
    if (lineWidth > maxWidth) {
      maxWidth = lineWidth
    }
  }

  return {
    width: maxWidth,
    height: lines.length,
  }
}

/**
 * Check if a string contains any wide characters.
 */
export function hasWideCharacters(text: string): boolean {
  const graphemes = splitGraphemes(text)
  return graphemes.some(isWideGrapheme)
}

/**
 * Check if a string contains any combining/zero-width characters.
 */
export function hasZeroWidthCharacters(text: string): boolean {
  const graphemes = splitGraphemes(text)
  return graphemes.some(isZeroWidthGrapheme)
}

/**
 * Normalize string for consistent handling.
 * Applies Unicode NFC normalization.
 */
export function normalizeText(text: string): string {
  return text.normalize("NFC")
}

// ============================================================================
// Character Detection
// ============================================================================

/**
 * Common character ranges for quick checks.
 */
const CHAR_RANGES = {
  // Basic Latin (ASCII)
  isBasicLatin: (cp: number) => cp >= 0x0020 && cp <= 0x007f,

  // CJK Unified Ideographs
  isCJK: (cp: number) =>
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK Unified Ideographs Extension A
    (cp >= 0x20000 && cp <= 0x2a6df) || // CJK Unified Ideographs Extension B
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
    (cp >= 0x2f800 && cp <= 0x2fa1f), // CJK Compatibility Ideographs Supplement

  // Japanese Hiragana/Katakana
  isJapaneseKana: (cp: number) =>
    (cp >= 0x3040 && cp <= 0x309f) || // Hiragana
    (cp >= 0x30a0 && cp <= 0x30ff), // Katakana

  // Korean Hangul
  isHangul: (cp: number) =>
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul Syllables
    (cp >= 0x1100 && cp <= 0x11ff), // Hangul Jamo

  // Emoji ranges (simplified)
  isEmoji: (cp: number) =>
    (cp >= 0x1f600 && cp <= 0x1f64f) || // Emoticons
    (cp >= 0x1f300 && cp <= 0x1f5ff) || // Misc Symbols and Pictographs
    (cp >= 0x1f680 && cp <= 0x1f6ff) || // Transport and Map
    (cp >= 0x1f700 && cp <= 0x1f77f) || // Alchemical Symbols
    (cp >= 0x1f900 && cp <= 0x1f9ff) || // Supplemental Symbols and Pictographs
    (cp >= 0x2600 && cp <= 0x26ff) || // Misc symbols
    (cp >= 0x2700 && cp <= 0x27bf), // Dingbats
} as const

/**
 * Get the first code point of a string.
 */
export function getFirstCodePoint(str: string): number {
  const cp = str.codePointAt(0)
  return cp ?? 0
}

/**
 * Check if a grapheme is likely an emoji.
 * Note: This is a heuristic, not comprehensive.
 */
export function isLikelyEmoji(grapheme: string): boolean {
  const cp = getFirstCodePoint(grapheme)
  return CHAR_RANGES.isEmoji(cp) || grapheme.includes("\u200d") // Contains ZWJ
}

/**
 * Check if a grapheme is a CJK character.
 */
export function isCJK(grapheme: string): boolean {
  const cp = getFirstCodePoint(grapheme)
  return CHAR_RANGES.isCJK(cp) || CHAR_RANGES.isJapaneseKana(cp) || CHAR_RANGES.isHangul(cp)
}
