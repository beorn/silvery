---
title: FAQ
description: "Frequently asked questions about Silvery — installation, Ink compatibility, performance, components, testing, and terminal support."
faq:
  - q: "What is Silvery?"
    a: "Polished terminal apps in React. Silvery provides a component library, per-node dirty tracking, responsive layout via useResponsiveBoxProps() and useBoxRectDangerously(), and support for modern terminal protocols. It runs on Node.js 24.0+ and Bun 1.0+."
  - q: "How does Silvery compare to Ink?"
    a: "Both use React for terminal UIs. Silvery adds viewport-responsive hooks (useResponsiveBoxProps), container rect reads (useBoxRectDangerously), cell-level dirty tracking, a built-in component library, and terminal protocol support (Kitty keyboard, SGR mouse, graphics, synchronized output). Ink has a larger ecosystem and is the established standard. Measured timings and bundle sizes are on the Silvery vs Ink page."
  - q: "Is Silvery compatible with existing Ink code?"
    a: "Yes. Silvery provides compatibility subpaths via silvery/ink and silvery/chalk (871/931 Ink 7.0 tests and 32/32 Chalk tests passing in the compatibility suite). Most Ink code works by changing import paths."
  - q: "How fast is Silvery compared to Ink?"
    a: "Both are fast enough for 60fps at typical terminal sizes. For an update in a document taller than the screen, Silvery's cell-level output phase sends fewer bytes than Ink. When the document fits the screen, Ink's default sends more bytes, while with Ink's incrementalRendering option enabled the two are close and Ink is ahead on the widest case. Measured mounted-rerender, cold-render, and output-byte numbers (with methodology) are on the Silvery vs Ink benchmarks page."
  - q: "What components does Silvery include?"
    a: "A component library across layout (Box, SplitView, Divider), input (TextInput, TextArea, SelectList, CommandPalette, Form), display (Text, Badge, Spinner, ProgressBar, Table, Tabs, ToastContainer), navigation (TreeView, ListView, Breadcrumb), and containers (Screen, ModalDialog). See the component catalog for the full list."
  - q: "Does Silvery work with Node.js and Bun?"
    a: "Yes. Silvery is pure TypeScript compiled to ESM (dist/*.mjs) with full TypeScript declarations, no native code, and no WASM. It runs on Node.js 24.0+ (with tsx for TSX files) and Bun 1.0+."
  - q: "How do I test Silvery apps?"
    a: "Silvery provides two testing approaches. For fast unit tests, use createRenderer() from silvery/test for headless rendering with text assertions. For full terminal verification (ANSI output, colors, scrollback, cursor positioning), use createTermless() which runs a real terminal emulator in-process."
  - q: "Does Silvery support mouse input?"
    a: "Yes. Silvery supports X10, button event tracking, and SGR extended mouse protocol (coordinates beyond 223). Components can handle onClick, onMouseDown, onMouseUp, and onMouseMove. Focus in/out reporting and mouse cursor shape (via OSC 22) are also supported."
  - q: "What terminal emulators does Silvery support?"
    a: "Silvery works with any terminal that supports basic ANSI escape sequences. Modern features like Kitty keyboard protocol, truecolor, synchronized output, and graphics are auto-detected at startup and enabled when available. Tested with Ghostty, Kitty, iTerm2, WezTerm, Alacritty, Windows Terminal, and others. See terminfo.dev for detailed compatibility data."
  - q: "How does theming work in Silvery?"
    a: "Silvery ships 84 color palettes with Sterling — silvery's canonical design system. Sterling exposes nested role objects (theme.accent.bg, theme.surface.raised) plus flat hyphen-key tokens ($fg-accent, $fg-success, $fg-muted, $fg-error, $bg-surface-subtle, etc.). Themes auto-detect the terminal's palette via OSC queries and adjust for WCAG-compliant contrast via OKLCH auto-lift. Use ThemeProvider to set a palette, then reference tokens in your components."
  - q: "Is Silvery production-ready?"
    a: "Silvery is actively developed and used in production for multi-pane terminal applications. The API surface is stabilizing and may have breaking changes before 1.0. It ships with unit, compatibility, and property-invariant tests for the rendering pipeline."
  - q: "Does Silvery have TypeScript support?"
    a: "Silvery is written in TypeScript with strict mode enabled and ships full .d.mts type declarations alongside compiled ESM bundles on npm."
  - q: "How does the layout engine work?"
    a: "Silvery uses Flexily, a Yoga-compatible flexbox layout engine written in pure TypeScript. Components can use useResponsiveBoxProps() for first-paint viewport breakpoints or useBoxRectDangerously() to read committed container dimensions."
  - q: "Can I use Silvery for fullscreen terminal apps?"
    a: "Yes. Silvery supports both fullscreen mode (alternate screen buffer, absolute positioning, incremental diff) and inline mode (normal scrollback, relative positioning). Both modes use incremental rendering for efficient updates."
---

# FAQ

Frequently asked questions about Silvery.

## What is Silvery?

Polished terminal apps in React. Silvery provides a component library, per-node dirty tracking, responsive layout via `useResponsiveBoxProps()` and `useBoxRectDangerously()`, and support for modern terminal protocols. It runs on Node.js 24.0+ and Bun 1.0+.

If you know React, you know Silvery — the core API (`Box`, `Text`, `useInput`, `render`) is familiar.

Three principles guide the project: take the best from the web, stay true to the terminal, and raise the bar for developer ergonomics, architecture composability, and performance.

## How does Silvery compare to Ink?

Both use React for terminal UIs. Silvery differs in several key ways:

- **Responsive layout** — `useResponsiveBoxProps()` resolves viewport breakpoints on first paint, and `useBoxRectDangerously()` reads committed container dimensions without prop drilling (first render sees `{ x: 0, y: 0, width: 0, height: 0 }`, then updates in one batch). See [Silvery vs Ink](/guide/silvery-vs-ink#responsive-layout).
- **Incremental rendering** — cell-level dirty tracking and diffed output. See the [detailed benchmarks](/guide/silvery-vs-ink#performance) for measured mounted-rerender, cold-render, and output-byte numbers with methodology.
- **Pure TypeScript, zero WASM** — the standalone `flexily@0.8.6` layout engine is 29.2 KB gzipped vs `yoga-layout@3.2.1` at 52.1 KB gzipped, while the full `silvery/runtime` (381.1 KB gzipped) and `silvery/ink` (327.3 KB gzipped) entrypoints are larger than `ink@8.0.0` (166.4 KB gzipped; `ink@7.1.1` is 157.7 KB) because they include the built-in component library, themes, and terminal protocol layer. See [Silvery vs Ink → Bundle size](/guide/silvery-vs-ink#bundle-size).
- **Built-in component library** — includes `ListView`, `CommandPalette`, `TreeView`, `SplitView`, `Table`, and `Form`.
- **Terminal protocol support** — Kitty keyboard, SGR mouse, synchronized output (DEC 2026), Sixel/Kitty graphics, clipboard, and more.
- **Inline mode** — render into the terminal's normal buffer, so output that leaves the live region stays in history and Cmd+F works natively.

Ink has a larger community ecosystem and is the established standard. For a detailed breakdown, see [Silvery vs Ink](/guide/silvery-vs-ink).

## Is Silvery compatible with existing Ink code?

Yes. Silvery provides compatibility subpaths via `silvery/ink` and `silvery/chalk` (871/931 Ink 7.0 tests and 32/32 Chalk tests passing in the compatibility suite). Most Ink code works by changing import paths:

```ts
// Before
import { Box, Text } from "ink"
import chalk from "chalk"

// After
import { Box, Text } from "silvery/ink"
import chalk from "silvery/chalk"
```

For new code, use Silvery's native APIs to take advantage of responsive layout and the built-in component library.

## How fast is Silvery compared to Ink?

Measured mounted-rerender timings, cold-render timings (including cases where Ink is ahead), methodology, and reproduce commands live in one place: [Silvery vs Ink → Performance](/guide/silvery-vs-ink#performance).

On output bytes: for updates in documents taller than the terminal screen, Silvery's cell-level output phase sends fewer bytes than Ink. When the document fits on screen, Ink's default sends more bytes, while with Ink's `incrementalRendering` option enabled the two are close and Ink sends fewer bytes on the widest measured case. All byte counts are on the [benchmarks page](/guide/silvery-vs-ink#performance).

## What components does Silvery include?

Components across several categories:

- **Layout:** Box, Spacer, Fill, Newline, Divider, SplitView
- **Input:** TextInput, TextArea, SelectList, CommandPalette, Form, Toggle, SearchBar
- **Display:** Text, Badge, Spinner, ProgressBar, Table, Tabs, ToastContainer, Tooltip, Skeleton
- **Navigation:** TreeView, ListView, Breadcrumb
- **Containers:** Screen, ModalDialog, PickerDialog, ErrorBoundary, Console

See the [component catalog](/guide/components) for usage examples and API documentation.

## Does Silvery work with Node.js and Bun?

Yes. Silvery is pure TypeScript compiled to ESM (`dist/*.mjs`) with full `.d.mts` declarations — no native code required and no WASM. It works with:

- **Node.js 24.0+** — install `tsx` (`npm install -D tsx typescript @types/react`) and add `"jsx": "react-jsx"` in `tsconfig.json` to run `.tsx` apps directly with `npx tsx app.tsx` (see [Quick Start](/getting-started/quick-start)).
- **Bun 1.0+** — runs `.tsx` natively with `bun app.tsx`.

## How do I test Silvery apps?

Silvery provides two testing approaches:

**Fast unit tests** with `createRenderer()` from `silvery/test`. `createRenderer()` returns a `render` function that renders headless and auto-cleans between tests:

```tsx
import { createRenderer } from "silvery/test"
import { Text } from "silvery"

const render = createRenderer()
const app = render(<Text>Hello</Text>)
expect(app.text).toContain("Hello")
```

**Full terminal tests** with `createTermless()`, which runs a real terminal emulator in-process to verify ANSI output, colors, scrollback, and cursor positioning. Install the default xterm.js backend first (`npm install -D @termless/xtermjs`), and add `@termless/test` if you want the `@termless/test/matchers` assertions:

```bash
npm install -D vitest @termless/xtermjs @termless/test
```

```tsx
import { expect, test } from "vitest"
import "@termless/test/matchers"
import { Text } from "silvery"
import { createTermless } from "silvery/test"
import { run } from "silvery/runtime"

test("renders text", async () => {
  const term = createTermless({ cols: 80, rows: 24 })
  const handle = await run(<Text>Hello</Text>, term)
  await new Promise((r) => setTimeout(r, 50))
  expect(term.screen).toContainText("Hello")
  await handle.unmount()
})
```

Install Vitest (`npm install -D vitest`) and run tests with `npx vitest run` (npm / Node) or `bunx --bun vitest run` (Bun). See the [testing guide](/guide/testing) for more patterns.

## Does Silvery support mouse input?

Yes. Silvery supports the full SGR extended mouse protocol:

- **Click events:** `onClick`, `onMouseDown`, `onMouseUp` on `Box` components
- **Movement:** `onMouseMove` for hover effects and drag interactions
- **Scroll:** Mouse wheel events via the mouse protocol
- **Extended coordinates:** SGR mode supports coordinates beyond column/row 223
- **Focus reporting:** Focus in/out events when the terminal window gains or loses focus
- **Cursor shape:** OSC 22 mouse cursor shape control (pointer, text, crosshair)

Mouse support is enabled by default in fullscreen `run()` and in `createApp().run(<App />, { alternateScreen: true })`.

## What terminal emulators does Silvery support?

Silvery works with any terminal that supports basic ANSI escape sequences. Modern features are auto-detected at startup using terminal queries (DA1, DA2, XTVERSION) and enabled when available:

- **Full support:** Ghostty, Kitty, WezTerm, iTerm2
- **Good support:** Alacritty, Windows Terminal, Hyper
- **Basic support:** Terminal.app, older xterm builds

Auto-detected features include Kitty keyboard protocol, truecolor, synchronized output, graphics protocols, and clipboard access. See [terminfo.dev](https://terminfo.dev) for detailed compatibility data across terminal emulators.

## How does theming work in Silvery?

Silvery ships 84 color palettes with [Sterling](/reference/sterling) tokens:

```tsx
<Box borderStyle="round" borderColor="$border-default">
  <Text color="$fg-success">Saved</Text>
  <Text color="$fg-muted">Last updated 2 min ago</Text>
</Box>
```

Themes auto-detect the terminal's palette (via OSC 4 / 10 / 11 queries) and adjust for WCAG-compliant contrast via OKLCH auto-lift. Use `ThemeProvider` (from `silvery`) to set a palette globally, or override per-component.

See the [styling guide](/guide/styling) for token reference and the [theme explorer](/themes) to preview all 84 color schemes.

## Is Silvery production-ready?

Silvery is actively developed and used in production for multi-pane terminal applications. The rendering pipeline is exercised by property-invariant fuzz tests that verify idempotence, no-op stability, inverse operations, and viewport clipping.

The API surface is stabilizing and may have breaking changes before 1.0. If you need long-term API stability, pin your version and watch the changelog.

## Does Silvery have TypeScript support?

Silvery is written in TypeScript with strict mode enabled. The published npm package ships compiled ESM (`dist/*.mjs`) alongside full `.d.mts` declaration files so editors and `tsc` get complete type information.

## How does the layout engine work?

Silvery uses [Flexily](https://beorn.codes/flexily), a Yoga-compatible flexbox layout engine written in pure TypeScript:

1. **Standard flexbox model** — `flexDirection`, `justifyContent`, `alignItems`, `flexGrow`, `flexShrink`, `gap`, `overflow="scroll"`, and CSS length expressions (`calc()`, `min()`, `max()`, `clamp()`)
2. **Responsive hooks** — `useResponsiveBoxProps()` for first-paint viewport breakpoints and `useBoxRectDangerously()` for committed container dimensions
3. **Pure TypeScript, zero WASM** — synchronous initialization, no WASM binary or native build step (see [Silvery vs Ink](/guide/silvery-vs-ink#layout-engines) for measured sizes and timings)

## Can I use Silvery for fullscreen terminal apps?

Yes. Silvery supports both fullscreen mode (alternate screen buffer, absolute positioning, incremental diff) and inline mode (normal scrollback, relative positioning). Both modes use incremental rendering for efficient updates.
