---
title: Migrate from Ink
description: Switch an Ink 7.0 app to Silvery — drop-in silvery/ink compat subpath, then opt into Silvery-native features at your own pace.
---

# Migrate from Ink

Silvery includes a drop-in compatibility subpath for Ink (`silvery/ink`). Change your `ink` imports to `silvery/ink` and most apps keep running — same `Box`, `Text`, `useInput`, `useApp`, `useFocus`, `usePaste`, `useAnimation`, `useWindowSize`, `useStdout`, `Static`. **871 of Ink 7.0's 931 tests (93.6%) pass on the compat layer** (with 60 known/expected divergences; see [Compatibility](#what-changes-and-what-doesn-t)). Then opt into Silvery-native features (responsive layout, scroll containers, mouse, find, clipboard, the component library) one at a time.

## Prerequisites

- **Runtime:** Node.js >= 24.0 or Bun >= 1.0 (Ink 8.0.0 requires Node.js >= 22)
- **React:** React >= 19.3 (same requirement as Ink 8.0.0)
- **TypeScript / TSX on Node:** if you don't already have a TSX runner configured, install `tsx`, `typescript`, and `@types/react` and set `"jsx": "react-jsx"` in `tsconfig.json` (see [Quick Start](/getting-started/quick-start)).

## The 60-second migration

::: code-group

```bash [npm]
npm uninstall ink && npm install silvery react
```

```bash [bun]
bun remove ink && bun add silvery react
```

```bash [pnpm]
pnpm remove ink && pnpm add silvery react
```

```bash [yarn]
yarn remove ink && yarn add silvery react
```

:::

Change every `from "ink"` import to `from "silvery/ink"`:

```diff
- import { Box, Text, render, useInput } from "ink"
+ import { Box, Text, render, useInput } from "silvery/ink"
```

That's it. Run your app with your normal runner (`npx tsx app.tsx` or `bun app.tsx`).

If you used Chalk, swap that too:

```diff
- import chalk from "chalk"
+ import chalk from "silvery/chalk"
```

The Chalk compat layer passes **32 of 32 tests (100%)**.

## What changes (and what doesn't)

**Most component code carries over unchanged.** `<Box>`, `<Text>`, `useInput`, `useFocus`, `useFocusManager`, `useApp`, `useStdout`, `useStdin`, `useAnimation`, `useWindowSize`, `useCursor`, `usePaste`, `Static`, `Transform`, and `render()` keep the same names and props.

**What's different** — 60 known/expected divergences in the 931-test Ink 7.0.0 compatibility suite (51 marked `test.failing` plus 9 cursor-test cases; 134 interactive PTY tests are skipped in the non-PTY compat runner; the compat suite has not yet been re-run against Ink 8.0.0):

- **W3C flexbox spec over Yoga quirks** — Silvery's [Flexily](https://beorn.codes/flexily) layout engine follows the W3C CSS flexbox spec strictly where Yoga has non-standard behaviors (such as `flex-wrap`, `aspect-ratio`, and default `flexDirection`). If you need exact Yoga parity, [Silvery supports Yoga as a pluggable layout engine](/guide/layout-engine) (`npm install yoga-wasm-web`).
- **Package layout** — Ink's own tests inspect a `./build/` directory. Published `silvery` ships pre-built ESM bundles in `dist/*.mjs` alongside `.d.mts` declarations.
- **Unshimmed Ink 7.0 edge cases & minor output differences** — SGR attribute emission order (such as dim+bold), `measureElement` timing in synchronous renders, `renderToString` effect ordering, and newer Ink 7.0 edge cases not yet shimmed.

[Full compatibility breakdown →](/guide/silvery-vs-ink#compatibility)

## What you gain (opt-in, when you're ready)

Once the import swap works, you can adopt Silvery-native features incrementally. None of these break your existing Ink-style code.

### Switch one component to native imports

```diff
- import { Box, Text } from "silvery/ink"
+ import { Box, Text } from "silvery"
```

The native `silvery` exports are the same `Box` and `Text` — the compat layer is a thin shim. Imports from `silvery` give you access to the broader API (`useResponsiveBoxProps`, `useBoxRectDangerously`, native focus, scroll containers, etc.) in the same file.

### Responsive layout — `useResponsiveBoxProps()` and `useBoxRectDangerously()`

For layouts driven by terminal width, `useResponsiveBoxProps()` resolves breakpoints on the first paint with no zero-width pass.

When a component needs its parent container's measured size without prop drilling, `useBoxRectDangerously()` reads the committed layout rect (it returns `{ x: 0, y: 0, width: 0, height: 0 }` on the very first render before layout commits, then updates in one pipeline batch):

```tsx
import { Box, Text, useBoxRectDangerously } from "silvery"

function Card({ title }: { title: string }) {
  const { width } = useBoxRectDangerously()
  if (width === 0) return null
  return (
    <Box>
      <Text>{width >= 32 ? title : title.slice(0, Math.max(1, width - 1)) + "…"}</Text>
    </Box>
  )
}
```

[Responsive Layout guide →](/guide/responsive-layout)

### Managed scroll containers — `overflow="scroll"` with virtualization

Ink 8.0.0 lets you build scrollable views with `overflow="hidden"` and `contentOffsetX`/`contentOffsetY` while managing scroll state and bounds yourself. Silvery ships managed scroll containers (`overflow="scroll"`), sticky positioning (`position="sticky"`), virtualized lists (`ListView`), and arrow-key/wheel scrolling out of the box:

```tsx
<Box height={20} overflow="scroll">
  <LongList items={items} />
</Box>
```

[Scrolling guide →](/guide/scrolling) · [Sticky positioning →](/guide/layout-coordinates)

### Mouse, text selection, find, clipboard

Ink core does not include these features. Silvery ships them built in:

- **Mouse events** — `onClick`, `onWheel`, drag-and-drop, hit testing. [Event Handling →](/guide/event-handling)
- **Text selection** — mouse drag, word/line selection, `userSelect` boundaries. [Text Selection →](/guide/text-selection)
- **Find** — `Ctrl+F` with match highlighting and `n`/`N` navigation. [Find guide →](/guide/find)
- **Clipboard** — OSC 52 paste/copy, `Esc, v` copy-mode for vim-style yanking. [Clipboard guide →](/guide/clipboard)

### Built-in components

Ink core has 6 components, and [`@inkjs/ui`](https://github.com/vadimdemedes/ink-ui) adds 13 more. Silvery ships a component library in core — `SelectList`, `TextInput`, `TextArea`, `Table`, `TreeView`, `Tabs`, `CommandPalette`, `ModalDialog`, `PickerDialog`, `ToastContainer`, `Spinner`, `ProgressBar`, `Form`, `SplitView`, and more. Every component participates in focus, mouse, and keybindings automatically.

[Components overview →](/guide/components)

### Performance — cell-level incremental rendering

Cell-level dirty tracking skips unchanged subtrees and diffs output at the cell level, preserving native scrollback in inline mode. See the measured mounted-rerender, cold-render, output-byte, and bundle-size comparisons (including cases where Ink is ahead) on the benchmarks page:

[Benchmarks →](/guide/silvery-vs-ink#performance)

## What about Ink plugins?

After running `npm uninstall ink`, third-party `ink-*` packages that import `"ink"` directly will no longer find the `ink` package unless you map `"ink"` to `"silvery/ink"` (for example with a bundler/runtime alias or an adapter shim). Packages that stick to Ink's public API work through that mapping; packages that depend on Ink's private DOM-tree internals need a replacement.

When swapping an Ink ecosystem component, check if Silvery has a native equivalent first — built-in components integrate with Silvery's focus, mouse, and theming systems without needing an alias.

| Ink ecosystem          | Silvery native      | Notes                                                                                                                                    |
| ---------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `ink-select-input`     | `SelectList`        | Search, multi-select, virtualization, keyboard + mouse                                                                                   |
| `ink-text-input`       | `TextInput`         | Readline bindings, full Unicode, paste, IME                                                                                              |
| `ink-spinner`          | `Spinner`           | Built-in component from `silvery`; imperative `Spinner.start("…")` helper from `silvery/ui/cli`                                          |
| `ink-table`            | `Table`             | Responsive columns, search/filter                                                                                                        |
| `ink-progress-bar`     | `ProgressBar`       | Theme-aware progress bar                                                                                                                 |
| `ink-syntax-highlight` | `SyntaxHighlighter` | `languageForPath` is in `@silvery/syntax` (installed as a dependency of `silvery`; on strict managers run `npm install @silvery/syntax`) |

## Want the full feature comparison?

The [Silvery vs Ink](/guide/silvery-vs-ink) page has the full feature matrix, measured performance and bundle numbers, compatibility breakdown, and migration scenarios:

- [Compatibility coverage](/guide/silvery-vs-ink#compatibility) — Ink 7.0 compatibility suite breakdown and known divergences
- [Performance & bundle size](/guide/silvery-vs-ink#performance) — benchmarks for mounted rerender, cold render, output bytes, and bundle size
- [Compat Layer Architecture](/reference/compatibility#compat-layer-architecture) — how the adapters bridge Ink APIs to silvery-native systems

## Need help?

- Open an [issue on GitHub](https://github.com/beorn/silvery/issues) — happy to look at your migration
- See [Troubleshooting](/guide/troubleshooting) for common gotchas
- Browse [Imports & Subpaths](/guide/imports) for the full mapping between `silvery`, `silvery/ink`, `silvery/chalk`, and `silvery/runtime`
