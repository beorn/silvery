# Why Silvery?

Silvery started from a single frustration — **React terminal components can't know their own size during render** — and grew into a ground-up reimplementation with a different architectural commitment: **atomic frame rendering**. Every frame is either fully committed to the terminal or not at all. No intermediate states. No flicker. No component dropout on scroll. No half-updated trees.

## The Core Problem

In existing React terminal frameworks, React renders components first, then a layout engine (like Yoga) calculates positions and sizes. Components render at `width: 0` on the first pass, layout runs, and then components re-render with real dimensions. This "two-pass dance" means intermediate states are observable — and when the renderer is interrupted (by React fiber, by the terminal painting mid-emission, by a scroll event triggering re-layout), those broken intermediate states end up on screen.

You see this in real apps: flicker during streaming. Components appearing and disappearing during scroll. Blank cells in the middle of a layout. The app works fine in demo videos but falls apart under real interaction.

This has been a [known limitation](https://github.com/vadimdemedes/ink/issues/5) in existing frameworks since 2016. Addressing it requires a fundamentally different rendering pipeline — one where layout runs before render, and where frame emission commits atomically.

## Silvery's Approach

Silvery separates viewport-driven layout from container-measured layout:

- Use `useResponsiveBoxProps()` / `useResponsiveValue()` for layout chrome driven by terminal width — these resolve on the first paint with no zero-width fallback.
- When a component genuinely depends on its parent container's measured size, `useBoxRectDangerously()` reads the committed layout rect without prop drilling (it returns `{ x: 0, y: 0, width: 0, height: 0 }` on the initial render before layout commits, then updates in one batch):

```tsx
function Card({ item }: { item: Item }) {
  const { width } = useBoxRectDangerously()
  if (width === 0) return null
  return <Text>{truncate(item.title, width - 4)}</Text>
}
```

Together with cell-level dirty tracking and atomic frame output, this supports native scrollable containers (`overflow="scroll"`) and responsive truncation cleanly.

## Performance

Measured update timings, cold-render timings (including cases where Ink is ahead), output-byte counts, methodology, and reproduce commands are all on the [Silvery vs Ink benchmarks page](/guide/silvery-vs-ink#performance).

### Bundle size

Measured with `bun build --minify --target=node` + `gzip -9c` (React and separate optional packages externalized; see [Silvery vs Ink → Bundle size](/guide/silvery-vs-ink#bundle-size) for the reproduce command):

| Package                                 | Minified   | Gzipped  |
| --------------------------------------- | ---------- | -------- |
| `flexily@0.8.6` (layout engine alone)   | 90.0 KB    | 29.2 KB  |
| `yoga-layout@3.2.1` (Ink's WASM engine) | 127.5 KB   | 52.1 KB  |
| `ink@8.0.0` (renderer + Yoga WASM)      | 503.5 KB   | 166.4 KB |
| `ink@7.1.1` (renderer + Yoga WASM)      | 474.2 KB   | 157.7 KB |
| `silvery/ink@0.34.0` (Ink compat layer) | 999.2 KB   | 327.3 KB |
| `silvery/runtime@0.34.0` (full runtime) | 1,180.7 KB | 381.1 KB |

Pure TypeScript, zero WASM, no native code required, synchronous initialization (no async WASM load). The full Silvery entrypoints are larger than Ink because they bundle the terminal protocol layer, themes, Unicode tables, and built-in component machinery.

### Why the speedup

Silvery tracks 7 independent dirty flags per node. When a user presses a key, only the nodes that actually changed are re-rendered — React reconciliation, layout, and content generation are all skipped for unchanged nodes. The cell-level output phase then emits only the cells that differ from the previous frame, using relative cursor positioning to keep the wire size minimal.

## Components

Silvery ships a component library organized across several categories:

**Layout:** Box, Spacer, Fill, Newline, Divider, SplitView

**Input:** TextInput, TextArea, SelectList, CommandPalette, Form, Toggle, SearchBar

**Display:** Text, Badge, Spinner, ProgressBar, Table, Tabs, ToastContainer, Tooltip, Skeleton, Typography

**Navigation:** TreeView, ListView, Breadcrumb

**Containers:** Screen, ModalDialog, PickerDialog, ErrorBoundary, Console

**Interaction:** Mouse events, spatial focus navigation (`focusScope` on Box), input layer stack

**Theming:** 84 color schemes with Sterling semantic color tokens (`$fg-accent`, `$fg-success`, `$fg-muted`, `$fg-error`; legacy `$primary`/`$muted` also resolve), auto-detection of terminal background color, WCAG-aware contrast. See the [theme explorer](/themes) to preview all palettes.

## Terminal Protocol Coverage

Silvery implements comprehensive terminal protocol support for cross-terminal compatibility and modern features:

**Styling:** 16/256/truecolor SGR, bold, italic, dim, underline, strikethrough, inverse, extended underlines (curly, dotted, dashed) with underline color.

**Keyboard:** Full Kitty keyboard protocol (all 5 flags -- disambiguate, event types, alternate keys, all keys, associated text), press/repeat/release events, modifier detection including Super/Cmd.

**Mouse:** X10, button event tracking, SGR extended protocol (coordinates beyond 223), focus in/out reporting, mouse cursor shape via OSC 22.

**Graphics:** Kitty graphics protocol (PNG transmission with chunking), Sixel encoding with color quantization, automatic fallback (Kitty to Sixel to text placeholder).

**Clipboard & Links:** OSC 52 clipboard access (works over SSH), OSC 8 hyperlinks.

**Output:** Synchronized output (DEC mode 2026) for flicker-free rendering, alternate screen buffer, scroll regions (DECSTBM), cursor shape control (DECSCUSR).

**Queries:** Cursor position (CPR), pixel dimensions (CSI 14t), text area size (CSI 18t), device attributes (DA1/DA2/DA3), terminal identification (XTVERSION). Used at startup for automatic capability detection.

For a feature-by-feature comparison with Ink, see the [protocol tables in the detailed comparison](/guide/silvery-vs-ink#terminal-protocol-coverage).

## What Else Comes With It

Beyond responsive layout, the renderer provides:

- **Atomic frame commit** — every frame wrapped in DEC mode 2026 (synchronized output). The terminal either sees old frame or new frame, never a half-drawn mixture. No flicker, no tearing, no component dropout during scroll.
- **ANSI-aware cell compositing** — proper style stacking, not just string concatenation
- **Pure TypeScript** — no WASM, no C++, no native code required. Runs on Node, Bun, and Deno
- **Stable memory** — normal JavaScript garbage collection, no WASM heap growth
- **Ink 7.0 test compatibility** — 871/931 tests pass in the compatibility suite (`silvery/ink` and `silvery/chalk`). Existing Ink code works with minimal changes via the `silvery/ink` compatibility layer

Built-in capabilities extend the renderer into a full framework:

- **Interaction** — mouse events, spatial focus navigation, and input layer stack
- **Theming** — 84 color schemes with semantic color tokens, auto-detects terminal colors
- **Planned (not released yet):** composable state slices, commands, and effect runners (`@silvery/create`)

If you know React, you know Silvery -- the core API (`Box`, `Text`, `useInput`, `render`) is familiar. See the [Getting Started guide](/getting-started/quick-start) to try it, or the [detailed comparison](/guide/silvery-vs-ink) for the full technical breakdown.

## Get Started

Ready to try Silvery? The [quick start guide](/getting-started/quick-start) gets you from zero to a running terminal app in under 5 minutes.
