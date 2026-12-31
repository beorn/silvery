# Silvery — React for modern terminal apps

**Powerful apps. Polished UIs. Proudly terminal.**

```console
$ npm install silvery react
```

```tsx
import { useState } from "react"
import { render, Box, Text, useInput } from "silvery"

function Counter() {
  const [count, setCount] = useState(0)
  useInput((input) => {
    if (input === "j") setCount((c) => c + 1)
  })
  return (
    <Box borderStyle="round" padding={1}>
      <Text>Count: {count}</Text>
    </Box>
  )
}

await render(<Counter />).run()
```

![Silvery counter rendered in a terminal](docs/public/screenshots/counter-readme-static.svg)

React 19.3+ with concurrent mode, Suspense, and flexbox layout. [Drop-in Ink compatible](https://silvery.dev/guide/silvery-vs-ink#compatibility) via `silvery/ink` and `silvery/chalk` — same `Box`, `Text`, `useInput` API (871/931 Ink 7.0 tests passing in the compatibility suite, 32/32 Chalk tests passing).

### What's included

- **[Measured performance](https://silvery.dev/guide/silvery-vs-ink#performance)** — cell-level dirty tracking emits only changed cells, with per-node skipping for unchanged subtrees. Works in inline mode with native scrollback as well as fullscreen. Measured update timings, output bytes, methodology, and reproduce commands are on the [Silvery vs Ink benchmarks](https://silvery.dev/guide/silvery-vs-ink#performance) page.
- **Pure TypeScript** — no WASM, no build steps, no native code required to install or run. [Layout via Flexily](https://silvery.dev/guide/layout-engine) (or optional Yoga). Works on Alpine, CI, and Docker.
- **[Responsive layout](https://silvery.dev/guide/responsive-layout)** — `useBoxRectDangerously()` reads a container's committed layout rect without prop drilling (starts at `{ x: 0, y: 0, width: 0, height: 0 }` on first render, then updates with measured dimensions). Also includes:
  - [Scroll containers](https://silvery.dev/guide/scrolling) — `overflow="scroll"` and `ListView` with virtualization
  - [Sticky positioning](https://silvery.dev/guide/layout-coordinates) — `position="sticky"` for headers and footers
  - [ANSI-aware compositing](https://silvery.dev/guide/ansi-layering) — color blending with alpha across overlapping layers
- **[Inline, fullscreen, or both](https://silvery.dev/guide/runtime-layers)** — same components, one-line switch, all with incremental rendering:
  - [Fullscreen](https://silvery.dev/guide/runtime-getting-started) — alt screen, traditional TUI
  - [Inline with dynamic scrollback](https://silvery.dev/examples/scrollback) — live React zone at bottom, completed items graduate to terminal-owned scrollback with native Cmd+F and text selection
  - [Virtual inline](https://silvery.dev/design/dynamic-scrollback) — alt screen + app-managed scrollback history, scrollable and searchable
- **[Keyboard and mouse interaction](https://silvery.dev/guide/event-handling)** — modifier keys, mouse clicks, wheel, and drag in one event model:
  - [Focus scopes](https://silvery.dev/guide/silvery-vs-ink#focus-system) — spatial arrow-key nav, Tab/Escape, click-to-focus
  - [Text selection](https://silvery.dev/guide/text-selection) — mouse drag, word/line, `userSelect` boundaries, Alt+drag override
  - [Find](https://silvery.dev/guide/find) — `Ctrl+F` with match highlighting and `n`/`N` navigation
  - [Copy-mode](https://silvery.dev/guide/clipboard) — `Esc, v` for vim-style keyboard selection and yanking
  - [Drag-and-drop](https://silvery.dev/guide/event-handling) — mouse drag with hit testing
- **[Component library](https://silvery.dev/guide/components)** — `TextInput`, `SelectList`, `ListView`, `Table`, `TreeView`, `Tabs`, `CommandPalette`, `ModalDialog`, `ToastContainer`, and more. Components participate in focus, mouse, and readline/vim keybindings out of the box. [84 built-in color schemes](https://silvery.dev/guide/styling) with semantic tokens (`$fg-primary`, `$fg-muted`, `$accent`) and auto-detected terminal colors.
- **[Testing](https://silvery.dev/guide/testing)** — full access to terminal internals (scrollback buffer, cursor position, cell styles, window dimensions):
  - `createRenderer` (`silvery/test`) — unit tests with CSS locators, cell-level color assertions, and frame-by-frame inspection
  - [Termless](https://termless.dev) — headless terminal testing across [swappable terminal emulator backends](https://termless.dev/guide/backends) (xterm.js, Ghostty, Alacritty, WezTerm, Kitty, and more)
  - [`SILVERY_STRICT`](https://silvery.dev/guide/debugging) — multi-level verification: buffer (incremental vs fresh), ANSI (internal parser), terminal (cross-backend), and accumulated replay
- **[Modern terminal protocols](https://silvery.dev/guide/silvery-vs-ink#terminal-protocol-coverage)** — auto-negotiated and gracefully degraded: Kitty keyboard + SGR mouse become structured events with modifiers; OSC 8 hyperlinks are `<Link>` props; OSC 52 clipboard is a function call. Supports truecolor, underline styles, synchronized output (DEC 2026), bracketed paste, focus reporting, resize detection, and inline images.

### Why Silvery?

Silvery grew out of building a multi-pane terminal workspace. Components needed to know their size, updates needed to stay fast on large trees, and scroll containers, mouse events, focus scopes, and structured testing needed to work together cleanly. What started as a renderer grew into a layout engine, component library, theming system, and testing stack.

[The Silvery Way](https://silvery.dev/guide/the-silvery-way) · [Silvery vs Ink](https://silvery.dev/guide/silvery-vs-ink) · [About](https://silvery.dev/about)

### Next steps

- [Quick start](https://silvery.dev/getting-started/quick-start) — install, first app, run with npm or Bun
- [Building an app](https://silvery.dev/guide/terminal-apps) — from a single counter to shared state and mouse events
- [Silvery vs Ink](https://silvery.dev/guide/silvery-vs-ink) — feature comparison, benchmarks, and migration guide

> Install from npm; a git install resolves the TypeScript source and runs only under Bun.

## Packages & Subpaths

Install `silvery` (and `react`) — most features ship as built-in subpaths of `silvery`:

| Package / Subpath                      | Description                                                            |
| -------------------------------------- | ---------------------------------------------------------------------- |
| `silvery`                              | Components, hooks, renderer, themes — the one package you need         |
| `silvery/runtime`                      | `run()`, `createApp()`, `useApp()`, `useInput()`, `useExit()`          |
| `silvery/ink` / `silvery/chalk`        | Ink & Chalk compatibility subpaths (871/931 Ink 7.0, 32/32 Chalk)      |
| `silvery/test`                         | `createRenderer()` testing — locators, `press()`, buffer assertions    |
| `silvery/ui/cli` & `/wrappers`         | Standalone CLI spinners, progress bars, and async wrappers             |
| `@silvery/color`                       | Color math; `/design` adds Sterling tokens, theme factories, and CSS   |
| `@silvery/commander`                   | CLI argument parsing with Silvery-rendered help                        |
| `@silvery/ansi`                        | Terminal primitives; `/schemes` adds 84 palettes and theme tooling     |
| `@silvery/signals` / `@silvery/syntax` | Signals primitives and Shiki-backed syntax helpers (`languageForPath`) |

## Ecosystem

Standalone projects Silvery builds on — each stands on its own:

| Project                                | What                                                       |
| -------------------------------------- | ---------------------------------------------------------- |
| [Flexily](https://beorn.codes/flexily) | Pure JS flexbox layout engine (Yoga-compatible, zero WASM) |
| [Termless](https://termless.dev)       | Headless terminal testing for terminal apps                |
| [terminfo.dev](https://terminfo.dev)   | Terminal feature compatibility database                    |
| [Loggily](https://loggily.dev)         | Structured logging + tracing + metrics                     |

## Planned (not released yet)

- **Renderers** — Canvas 2D, Web DOM
- **Frameworks** — Svelte, Solid.js, Vue adapters
- **Composable app builders** — operations-as-data slices, command registries, and effect runners

**Runtimes:** Node.js >= 24.0 or Bun >= 1.0, React >= 19.3. The `silvery` CLI requires Bun.

## Inspirations

Silvery builds on ideas from [Ink](https://github.com/vadimdemedes/ink) (React for terminals), [Ratatui](https://ratatui.rs/) (cell-level buffer model), [shadcn/ui](https://ui.shadcn.com/) (polished defaults, semantic theming), [SlateJS](https://www.slatejs.org/) (plugin composition, operations-as-data), [The Elm Architecture](https://guide.elm-lang.org/architecture/) / [BubbleTea](https://github.com/charmbracelet/bubbletea) (TEA state machines), the CSS/Web platform (flexbox, container queries, DOM events, focus scopes), [VS Code](https://code.visualstudio.com/) (command palette, keybindings), [Playwright](https://playwright.dev/) (locator-based testing), [ProseMirror](https://prosemirror.net/) (selection model), [Blessed](https://github.com/chjj/blessed) (rich terminal UIs in JS), and [Textual](https://textual.textualize.io/) (CSS-like terminal theming).

## License

MIT
