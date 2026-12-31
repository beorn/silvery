# Silvery vs Ink

_External project claims last verified: 2026-12 against Ink 8.0.0 (released Oct 2026; requires Node >= 22 and React >= 19.3). Speed and output-byte benchmarks were measured with Ink 7.1.1, and the compatibility suite runs against Ink 7.0.0's tests; neither has been repeated with Ink 8.0.0 yet. Bundle sizes are measured for both Ink 7.1.1 and Ink 8.0.0 (`yoga-layout@3.2.1`) alongside Silvery 0.34.0 (`flexily@0.8.6`)._

[Ink](https://github.com/vadimdemedes/ink) (2017) brought React to the terminal and defined the category. It is mature, stable, widely used in production, and actively maintained — [v7.0.0](https://github.com/vadimdemedes/ink/releases/tag/v7.0.0) added Kitty keyboard, `useBoxMetrics`, and synchronized output, and [v8.0.0](https://github.com/vadimdemedes/ink/releases/tag/v8.0.0) added `<Box>` `contentOffsetX`/`contentOffsetY` scroll offsets, `clientWidth`/`clientHeight` metrics, prefix-skipping in `incrementalRendering`, and generic `WritableStream`/`ReadableStream` support.

Silvery is a ground-up reimplementation with a different rendering architecture. Same `Box`, `Text`, `useInput` API — [871 of Ink 7.0's 931 tests (93.6%) pass](#compatibility) on Silvery's `silvery/ink` compat layer (with 60 known/expected divergences).

Silvery grew out of building a complex terminal app where components needed layout-aware rendering, updates needed to stay fast on large trees, and scroll containers, mouse events, focus scopes, and terminal-emulator testing needed to work together. Three principles emerged: take the best from the web, stay true to the terminal, and raise the bar for developer ergonomics, architecture composability, and performance. The feature matrix below is what those principles look like in practice.

## Highlights

The biggest differences at a glance:

- **Responsive layout** — `useResponsiveBoxProps()` resolves viewport breakpoints on first paint without a zero-width pass, and `useBoxRectDangerously()` reads committed container dimensions without prop or ref threading (both `useBoxRectDangerously()` and Ink's `useBoxMetrics()` start at `0×0` before the first layout pass).
- **Cell-level ANSI compositing** — style stacking and color blending in a cell buffer. Ink writes into a string grid.
- **Incremental rendering in inline mode** — only changed cells emit; native scrollback is preserved. Ink does a full redraw every frame by default, and offers an `incrementalRendering` option (line-level diff, plus unchanged-prefix skipping on changed lines in Ink 8.0.0).
- **Blurred inline/fullscreen boundary** — inline mode gets cell-level incremental rendering and dynamic scrollback graduation; fullscreen mode gets app-managed scrollback graduation. Ink separates inline and alternate-screen modes.
- **Mounted rerender throughput (3–13× faster per-update render work vs Ink 7.1.1)** — cell-level dirty tracking measured in `benchmarks/plain-bun.ts` with Ink 7.1.1 running `debug: true` (which disables Ink's own diff and throttling to measure per-update render work, not Ink's throttled wall-clock output; not yet re-run on Ink 8.0.0; see [Performance](#performance)). On one-shot cold renders, Ink 7.1.1 is faster on most shapes measured.
- **Bundle size trade-off** — standalone `flexily@0.8.6` (29.2 KB gzip) is ~1.8× smaller than `yoga-layout@3.2.1` (52.1 KB gzip), while the full `silvery/ink@0.34.0` (327.3 KB gzip, 1.97× Ink 8.0.0) and `silvery/runtime@0.34.0` (381.1 KB gzip, 2.29× Ink 8.0.0) entrypoints are larger than `ink@8.0.0` (166.4 KB gzip) and `ink@7.1.1` (157.7 KB gzip) because Silvery bundles themes, Unicode tables, terminal protocols, and component machinery (see [Bundle size](#bundle-size)).
- **Managed scroll containers** — `overflow="scroll"` + `position="sticky"` + virtualized `ListView`. Ink 8.0.0 provides `contentOffsetX`/`contentOffsetY` offsets with `overflow="hidden"` where you manage scroll state and bounds yourself.
- **Mouse, drag, selection, find, clipboard** — SGR mouse protocol, `onClick`/`onWheel`, text selection, `Ctrl+F` search, OSC 52 clipboard. Ink core does not include these features.
- **Built-in components** — vs Ink's 6 core components + [`@inkjs/ui`](https://github.com/vadimdemedes/ink-ui)'s 13.
- **Multi-backend test matrix** — [Termless](https://termless.dev) runs tests across 12 terminal backends (`xterm.js`, `Ghostty`, `vt100`, `vt220`, `vterm.js`, `Alacritty`, `WezTerm`, `Peekaboo`, `vt100-rust`, `libvterm`, `Ghostty Native`, and `Kitty` — see [termless.dev/guide/backends](https://termless.dev/guide/backends)). Ink has no built-in terminal-emulator test runner.
- **Pure TypeScript, no WASM** — synchronous import, standard JS GC, no WASM binary required.

**Where Ink is stronger:**

- **Community & ecosystem** — widely adopted since 2017 with an established third-party ecosystem ([community list](https://github.com/vadimdemedes/ink#community)). Silvery is newer and has a smaller community.
- **Smaller renderer bundle** — `ink@8.0.0` (166.4 KB gzip with Yoga WASM; `ink@7.1.1` is 157.7 KB) is roughly half the size of `silvery/ink` (327.3 KB) or `silvery/runtime` (381.1 KB).
- **Accessibility** — Ink has `aria-role`, `aria-label`, `aria-state`, and `useIsScreenReaderEnabled`. Silvery has basic support.
- **Documentation** — Ink's README and community examples are extensive. Silvery's docs site is growing.
- **Cold-render performance** — when a tree is rendered once into a string with no mounted frame to diff, Ink 7.1.1 is ahead on flat lists, styled lists, kanban boards, and indented trees; a wide flat list and deeply nested borders come out in Silvery's favour. See [Cold render](#cold-render-one-shot) below.

**What's the same:** React 19, `Box`/`Text`/`useInput`, flexbox layout, `Static`, `Transform`, `renderToString`, `useFocus`/`useFocusManager`, `usePaste`, `useAnimation`, `useWindowSize`, `useCursor`, `measureElement`, Kitty keyboard, synchronized output (DEC 2026), alternate screen, concurrent mode, Suspense. Most Ink code runs with an import change to `silvery/ink`.

## Feature Matrix

Ink first, Silvery second. Features marked "core" are built into the framework; "ecosystem" means available via official or third-party packages.

### Rendering

| Feature                                 | Ink 8.0.0                                                                                                                    | Silvery 0.34.0                                                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ANSI compositing**                    | String grid; no cell-level compositing layer                                                                                 | Cell-level buffer with style stacking + color blending                                                                                                                    |
| **Incremental rendering (fullscreen)**  | Line-level diff (`incrementalRendering` skips unchanged lines and unchanged line prefixes in 8.0.0)                          | Cell-level dirty tracking (7 flags/node), cell-level buffer diff                                                                                                          |
| **Incremental rendering (inline mode)** | Full redraw every frame by default (`incrementalRendering` option for line + prefix diff)                                    | Cell-level diff works in inline mode with native scrollback                                                                                                               |
| **Responsive layout**                   | `useBoxMetrics()` — post-layout via `useEffect`, returns zeros on first render (`clientWidth`/`clientHeight` added in 8.0.0) | `useResponsiveBoxProps()` for first-paint viewport breakpoints; `useBoxRectDangerously()` for container rects (also `0×0` before first layout pass, updated in one batch) |
| **Scrollable containers**               | `overflow="hidden"` + `contentOffsetX`/`contentOffsetY` (8.0.0): you manage scroll position, bounds, and input yourself      | `overflow="scroll"` + `scrollTo` + virtualized `ListView` — framework manages scrolling and clipping                                                                      |
| **Sticky headers**                      | None in core                                                                                                                 | `position="sticky"` in scroll containers                                                                                                                                  |
| **Dynamic scrollback**                  | All items stay in render tree (except `<Static>`)                                                                            | Items automatically graduate to terminal history; Cmd+F works                                                                                                             |
| **Fullscreen-like inline**              | Separate modes: inline redraws lines, alternate screen drops scrollback                                                      | Inline mode with cell-level incremental rendering + scrollback graduation — fullscreen performance, inline UX                                                             |
| **Inline-like fullscreen**              | None in core                                                                                                                 | Alt-screen with app-managed scrollback graduation — fullscreen control, inline history access                                                                             |
| **Render targets**                      | Terminal only                                                                                                                | Terminal, Canvas 2D, DOM (experimental)                                                                                                                                   |

### Performance & Size

| Metric                         | Ink (7.1.1 timings; 8.0.0 bundle)                                                                           | Silvery 0.34.0                                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Speed (mounted rerender)**   | Baseline (`Ink 7.1.1`, `debug: true` in `benchmarks/plain-bun.ts`; not yet re-run on 8.0.0)                 | 3–13× faster per-update render work vs Ink 7.1.1 (Ink `debug: true`, disabling Ink's diff/throttle; [details below](#performance))                    |
| **Speed (cold one-shot)**      | 1.2–3.3× faster on flat, styled, kanban, and indented trees (`Ink 7.1.1`; not yet re-run on 8.0.0)          | 1.1–2.1× faster on 200-col flat list and nested borders vs Ink 7.1.1 ([details below](#cold-render-one-shot))                                         |
| **Output efficiency**          | Line-level diff (`incrementalRendering`) or full frame (default), measured with `Ink 7.1.1`                 | Fewer bytes per update for a document taller than the screen; level with Ink 7.1.1's `incrementalRendering` when it fits (Ink ahead on 50-row 200×60) |
| **Full package bundle (gzip)** | **166.4 KB** (`ink@8.0.0`, 503.5 KB min) · **157.7 KB** (`ink@7.1.1`, 474.2 KB min; both include Yoga WASM) | 327.3 KB (`silvery/ink`, 999.2 KB min) · 381.1 KB (`silvery/runtime`, 1,180.7 KB min) — [reproduce below](#bundle-size)                               |
| **Layout engine alone (gzip)** | `yoga-layout@3.2.1` WASM: 52.1 KB gzip / 127.5 KB min (async init)                                          | [`flexily@0.8.6`](https://beorn.codes/flexily): **29.2 KB gzip** / 90.0 KB min (pure JS, sync), or optional `yoga-wasm-web`                           |
| **Layout caching**             | Full tree layout per pass                                                                                   | Fingerprint + cache unchanged subtrees                                                                                                                |
| **Memory model**               | WASM linear memory (Yoga) + JS heap                                                                         | Normal JS GC; graduated scrollback frees React tree                                                                                                   |
| **Native/WASM dependencies**   | `yoga-layout` WASM binary                                                                                   | None — pure TypeScript                                                                                                                                |
| **Initialization**             | Async WASM loading                                                                                          | Synchronous import                                                                                                                                    |

### Interaction

| Feature                               | Ink 8.0.0                                                                                                                                      | Silvery 0.34.0                                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Mouse + drag-and-drop**             | None in core                                                                                                                                   | SGR mouse, `onClick`/`onWheel`, hit testing, drag                                                                           |
| **Input layering**                    | Flat `useInput` hooks with per-handler `{ isActive }` option                                                                                   | `InputLayerProvider` with DOM-style bubbling, modal isolation, `stopPropagation`                                            |
| **Focus system**                      | Tab-order (`useFocus`, `useFocusManager`)                                                                                                      | Tree-based: `focusScope`, spatial nav (arrow keys), click-to-focus, `useFocusWithin`                                        |
| **Text selection + find + copy-mode** | None in core                                                                                                                                   | Mouse drag, `Ctrl+F` search, `Esc,v` keyboard selection                                                                     |
| **TextInput / TextArea**              | Ecosystem: [`@inkjs/ui`](https://github.com/vadimdemedes/ink-ui) TextInput, [`ink-text-input`](https://github.com/vadimdemedes/ink-text-input) | Core: built-in readline, cursor, selection, undo/redo                                                                       |
| **Command + keybinding system**       | None in core                                                                                                                                   | Named commands, context-aware keys, `parseHotkey("⌘K")`                                                                     |
| **Clipboard**                         | None in core                                                                                                                                   | OSC 52 — works across SSH; auto-copy on mouse-up (`copyOnSelect`, default on) writes to tmux paste buffer or host clipboard |
| **Image rendering**                   | Not built-in (ecosystem packages or raw terminal escape sequences)                                                                             | Core: `<Image>` — Kitty graphics + Sixel + text fallback                                                                    |
| **Hyperlinks**                        | Preserves OSC 8 sequences in text (`sanitize-ansi`); no built-in `<Link>` component                                                            | Core `<Link>` component emitting OSC 8 clickable URLs                                                                       |

### Components & Framework

| Feature                        | Ink 8.0.0                                                                                                                                                                                                              | Silvery 0.34.0                                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Built-in components**        | 6 core (`Box`, `Text`, `Static`, `Newline`, `Spacer`, `Transform`)                                                                                                                                                     | Built-in core (`ListView`, `Table`, `CommandPalette`, `TreeView`, `ToastContainer`, `Tabs`, `SplitView`, ...)                                             |
| **Official component library** | [`@inkjs/ui`](https://github.com/vadimdemedes/ink-ui): 13 input-focused components (TextInput, Select, MultiSelect, Spinner, ProgressBar, ConfirmInput, EmailInput, PasswordInput, Badge, Alert, StatusMessage, lists) | Built-in component library — includes `Table`, `TreeView`, `CommandPalette`, `ToastContainer`, `SplitView`, `ModalDialog`, `Tabs`, `TextArea`, `ListView` |
| **Third-party ecosystem**      | Established community ecosystem ([community list](https://github.com/vadimdemedes/ink#community))                                                                                                                      | Newer, smaller community                                                                                                                                  |
| **Theme system**               | Manual styling (e.g. Chalk)                                                                                                                                                                                            | 84 color schemes, Sterling semantic tokens (`$fg-accent`, `$fg-muted`), auto-detect                                                                       |
| **Accessibility**              | `aria-role`, `aria-label`, `aria-state`, `useIsScreenReaderEnabled`                                                                                                                                                    | Basic support                                                                                                                                             |
| **State & app wiring**         | BYO React state                                                                                                                                                                                                        | BYO React state + `createApp`/`useApp` in `silvery/runtime` (optional TEA slices/plugins in `@silvery/create` are planned, not yet released)              |
| **Animation**                  | `useAnimation` (frame/time/delta, v7.0+)                                                                                                                                                                               | `useAnimation` + easing functions + `useAnimatedTransition`                                                                                               |
| **Resource cleanup**           | Manual `unmount()`                                                                                                                                                                                                     | `using` / Disposable — automatic teardown                                                                                                                 |

### Testing

| Feature                           | Ink 8.0.0                                                                                           | Silvery 0.34.0                                                                                                                                                                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Test library**                  | [`ink-testing-library`](https://github.com/vadimdemedes/ink-testing-library) (official)             | Built-in `silvery/test` with `createRenderer()`, Playwright-style locators, `press()`, buffer assertions                                                                                                                                                                                                    |
| **Headless rendering**            | Built-in `renderToString()` for one-shot strings; interactive rendering uses stdout or mock streams | `createTerm({ cols, rows })` and `createRenderer()` — headless interactive rendering without a TTY                                                                                                                                                                                                          |
| **Terminal emulator in tests**    | None in core                                                                                        | `createTermless()` via [Termless](https://termless.dev/guide/backends) (install `@termless/xtermjs`, plus `@termless/test` for Vitest matchers) — 12 backends: `xterm.js`, `Ghostty`, `vt100`, `vt220`, `vterm.js`, `Alacritty`, `WezTerm`, `Peekaboo`, `vt100-rust`, `libvterm`, `Ghostty Native`, `Kitty` |
| **Render invariant checks**       | None in core                                                                                        | `SILVERY_STRICT=1` verifies incremental = fresh on every frame                                                                                                                                                                                                                                              |
| **Multi-backend verification**    | None in core                                                                                        | STRICT checks against vt100, xterm.js, and Ghostty backends                                                                                                                                                                                                                                                 |
| **Visual snapshots + recordings** | None in core                                                                                        | `bufferToHTML()`, Playwright capture, and Termless `.tape` recordings → animated GIF, PNG, SVG with built-in themes and window chrome                                                                                                                                                                       |

### API & DX

| Feature               | Ink 8.0.0                                        | Silvery 0.34.0                                                                                                                                                                  |
| --------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Simple API**        | `render(<App />)`                                | `render(<App />).run()` or `run(<App />)` from `silvery/runtime` (`createApp` for shared state)                                                                                 |
| **React DevTools**    | Supported                                        | `SILVERY_DEV=1` inspector (tree visualization, dirty flags, focus path)                                                                                                         |
| **Unicode utilities** | Third-party (`string-width`, `slice-ansi`, etc.) | Built-in in `silvery`: `splitGraphemes`, `displayWidth`, `truncateText`, `wrapText`, `sliceByWidth`, `stripAnsi`, `truncateAnsi`, `isCJK`, `isLikelyEmoji`, and related helpers |
| **Console capture**   | `patchConsole()` (intercept-only)                | Built-in `<Console />` component (composable, embeddable)                                                                                                                       |
| **Non-TTY detection** | Terminal size for piped processes (v6.7.0)       | `isTTY()`, `resolveNonTTYMode()`, `renderString()` fallback                                                                                                                     |
| **Community**         | Mature ecosystem, wide production adoption       | Newer, smaller community                                                                                                                                                        |
| **Documentation**     | Extensive README, many community examples        | Growing docs site (silvery.dev)                                                                                                                                                 |

### Both have

React 19, Box/Text, flexbox, `useInput`, `useApp`/exit, `Static`, `Transform`, border styles, `measureElement`, Kitty keyboard, `renderToString`, `useCursor`, `usePaste`, `useAnimation`, `useWindowSize`, DEC mode 2026 (synchronized output), `useFocus`/`useFocusManager`, alternate screen, concurrent mode, Suspense.

## Performance

_Reproduce, from the package root: `NODE_ENV=production SILVERY_DIST=1 bun benchmarks/plain-bun.ts`. `SILVERY_DIST=1` loads Silvery's published build (`dist/*.mjs`, made by `bun run build`); without it the harness times the TypeScript source. Ink comes from its own built package, and no test runner is in the path._

Two axes, measured separately and never mixed. **Mounted rerender** — both frameworks keep an app mounted and call `rerender()` with the same prop change. **Cold render** — both build a tree into a string with no mounted frame to diff.

Measured 2026-12-25 on a shared 32-core machine (AMD Ryzen 9 9950X), load average 6.8–7.5, Bun 1.4.5, React 19.3.1, Ink 7.1.1, `NODE_ENV=production`, built packages on both sides, no test runner. Every value is a mean, and each cell gives the range across three consecutive runs. The two indented-tree rows were added later, three runs at load 10.6–12.

### Mounted rerender throughput

Both keep the app mounted and the same prop changes; the time is the `rerender()` call. Ink runs with `debug: true` here, so it draws every update at once and skips its own diff: this measures the work each framework does per update, not Ink's throttled wall-clock output. Silvery is ahead on every mounted shape measured.

| Case                           | Silvery      | Ink 7.1.1    | Ink ÷ Silvery |
| ------------------------------ | ------------ | ------------ | ------------- |
| Cursor move, 20 items          | 0.11–0.13 ms | 0.59–0.64 ms | 4.9–5.7×      |
| Cursor move, 100 items         | 0.47–0.62 ms | 2.9–3.4 ms   | 5.2–7.1×      |
| Memo'd cursor move, 100 items  | 0.37–0.39 ms | 4.0–4.3 ms   | 10.6–11.1×    |
| Memo'd cursor move, 1000 items | 3.3–4.3 ms   | 40.7–44.1 ms | 9.4–12.8×     |
| Kanban 5×20, editing marker    | 0.60–0.82 ms | 2.5–2.7 ms   | 3.3–4.1×      |

### Cold render (one-shot)

Both render a tree from scratch into a string: Ink's `renderToString` against Silvery's `renderStringSync`. Two caveats decide the result:

- Ink's `renderToString` takes **`columns` only**; it has no height, so it lays out and prints every line. Silvery's `renderStringSync` defaults to `height: 24` and **clips**, so each case hands it a height it cannot clip at.
- These are one-shot costs, not throughput. An app that redraws continuously is the mounted table; an app that prints a frame and exits is this one.

| Case                         | Silvery      | Ink 7.1.1    | Faster by        |
| ---------------------------- | ------------ | ------------ | ---------------- |
| Flat 10 items, 80 cols       | 0.79–0.82 ms | 0.47–0.48 ms | **Ink 1.6–1.8×** |
| Flat 100 items, 80 cols      | 5.5–5.9 ms   | 3.5–3.9 ms   | **Ink 1.4–1.6×** |
| Styled 100 items, 80 cols    | 5.0–5.1 ms   | 3.8–4.2 ms   | **Ink 1.2–1.3×** |
| Kanban 5×10, 80 cols         | 3.7–3.8 ms   | 1.8 ms       | **Ink 2.0–2.1×** |
| Kanban 5×20, 200 cols        | 6.3 ms       | 3.3–4.4 ms   | **Ink 1.4–1.9×** |
| Flat 100 items, 200 cols     | 5.7–6.6 ms   | 7.0–8.1 ms   | Silvery 1.1–1.2× |
| Nested border tree, depth 20 | 0.92–1.31 ms | 1.55–2.21 ms | Silvery 1.5–1.8× |
| Nested border tree, depth 50 | 2.8–3.5 ms   | 5.6–7.4 ms   | Silvery 1.8–2.1× |
| Indented tree, depth 20      | 0.50–0.78 ms | 0.24–0.57 ms | **Ink 1.4–2.1×** |
| Indented tree, depth 50      | 1.07–2.30 ms | 0.48–0.69 ms | **Ink 2.2–3.3×** |

So cold rendering is Ink's side of the trade: on flat, styled, kanban and indented trees it is ahead by up to about 3×, and it is behind only on a wide flat list and on deeply nested borders. Say it in that order — Ink's lead is the common case, ours is the specialised one. Why indenting or bordering a tree moves the result is not measured here, so no cause is claimed.

Earlier versions of this page quoted a vitest harness that loaded Silvery's TypeScript through the test runner's module proxy. That proxy warns "accessed module export getters too many times" on Silvery's cases only and slows that side; those numbers are not used here.

### Output efficiency

An incremental update that moves one row's highlight, counted on a mock stdout by `benchmarks/output-bytes.ts`. Byte counts are deterministic — three runs agree exactly. Ink runs the way an app runs it (`debug: false`, `interactive: true`); with `debug: true` Ink writes a full frame every time and its own diff never runs, so a `debug: true` run cannot tell us how Ink behaves.

| Scenario                                          | Silvery | Ink 7.1.1 (default) | Ink 7.1.1 `incrementalRendering` |
| ------------------------------------------------- | ------- | ------------------- | -------------------------------- |
| 10 items, 80×24                                   | 188 B   | 582 B               | 162 B                            |
| 20 items, 80×24                                   | 188 B   | 1,142 B             | 192 B                            |
| 50 items, 200×60                                  | 428 B   | 2,822 B             | 282 B                            |
| 100 items, 80×24                                  | 188 B   | 4,825 B             | 4,825 B                          |
| 100 items, 200×60                                 | 428 B   | 4,825 B             | 4,825 B                          |
| 1000 items, 80×24                                 | 188 B   | 48,925 B            | 48,925 B                         |
| 1000 items, 200×60                                | 428 B   | 48,925 B            | 48,925 B                         |
| 1000 items, 80×1000 (nothing clipped either side) | 188 B   | 56,913 B            | 3,130 B                          |

What the rows say, and what they do not:

- **When the list fits the screen the two are the same order of magnitude.** Silvery emits 188–428 bytes; Ink emits 162–282 with `incrementalRendering` and 582–2,822 without it, which is Ink's default. Against default Ink that is 3.1–6.6× fewer bytes; against `incrementalRendering` the two are level, and **Ink is ahead of Silvery on the 50-row 200×60 case** (282 vs 428).
- **The large ratios (114–260×) hold only for a document taller than the terminal.** There Ink writes the whole frame with either setting — `incrementalRendering` changes nothing once the output fills the screen — while Silvery writes only the rows that changed. Ink is not doing less work in those rows: it prints every line of the document.
- **The advantage is the diff, not clipping.** In the last row the viewport is 1000 rows tall, so neither side clips anything: Silvery still emits 188 bytes, Ink 56,913 by default or 3,130 with `incrementalRendering`.

Reproduce: `NODE_ENV=production FORCE_COLOR=3 bun benchmarks/output-bytes.ts`. Colour matters here: with chalk's level at 0 the highlighted row renders identical to the plain one, both updates disappear, and Ink's numbers become full-frame rewrites of an unchanged frame.

### Bundle size

Measured 2026-12-30 with `bun build <entry> --minify --target=node` (with `react`, `react/jsx-runtime`, and separate optional packages externalized) piped to `gzip -9c`:

| Package                                         | Minified   | Gzipped  | vs Ink 8.0.0 (gzip) |
| ----------------------------------------------- | ---------- | -------- | ------------------- |
| `ink@8.0.0` (includes `yoga-layout@3.2.1` WASM) | 503.5 KB   | 166.4 KB | 1.00×               |
| `ink@7.1.1` (includes `yoga-layout@3.2.1` WASM) | 474.2 KB   | 157.7 KB | 0.95×               |
| `silvery/ink@0.34.0` (Ink compat layer)         | 999.2 KB   | 327.3 KB | 1.97×               |
| `silvery/runtime@0.34.0` (full runtime + core)  | 1,180.7 KB | 381.1 KB | 2.29×               |

Ink's renderer bundle is smaller because Ink is a minimal rendering layer without a built-in component library, theme catalog, Unicode table suite, or terminal protocol layer. Comparing the standalone layout engines on their own (`bun build --minify --target=browser` + `gzip -9c`), `flexily@0.8.6` is **90.0 KB minified / 29.2 KB gzip** vs `yoga-layout@3.2.1` at **127.5 KB minified / 52.1 KB gzip** (~1.8× smaller gzipped).

### Methodology

- **Two throughput harnesses, one that may be quoted.** `benchmarks/plain-bun.ts` loads both frameworks the way a user does — built packages, `NODE_ENV=production`, no test runner in the path. `benchmarks/silvery-vs-ink.bench.ts` is the older vitest harness: it loads Silvery's TypeScript through the test runner's module proxy, which warns "accessed module export getters too many times" on Silvery's cases only, so it slows one side and its ratios are not published.
- **Cold render**: Ink's `renderToString` (one-shot) against Silvery's `renderStringSync` (one-shot — a container built and released per call). Ink's takes `columns` only and has no height; Silvery's defaults to `height: 24` and clips, so it is given a height it cannot clip at.
- **Output bytes**: `benchmarks/output-bytes.ts`, Ink 7.1.1 with `debug: false` and `interactive: true`, both sides with colour on (`FORCE_COLOR=3`) — at chalk level 0 neither renders the highlight that the update changes, and the measurement silently disappears. Neither throughput nor output bytes have been re-run on Ink 8.0.0 yet.
- **Bundle size**: `bun build <entry> --minify --target=node` + `gzip -9c` on published `ink@8.0.0`, `ink@7.1.1` (`node_modules/ink/build/index.js`), and published `silvery@0.34.0` (`dist/ink.mjs`, `dist/runtime.mjs`), with `react`, `react/jsx-runtime`, and separate optional packages externalized; standalone layout engines (`flexily@0.8.6` and `yoga-layout@3.2.1`) measured with `bun build --minify --target=browser` + `gzip -9c`.
- **I/O**: mocked stdout on both sides; no terminal I/O is measured.
- **Host**: each timing run records the load average it ran under. A number taken on a busy shared host is a direction, not a magnitude.

## Compatibility

In `tests/compat/ink/RESULTS.md` (run against Ink 7.0.0's test suite), Silvery passes **871 of 931 tests (93.6% strict)**, with **51 marked known failures** (`test.failing`) and **9 known cursor-test divergences** (134 interactive PTY tests remain skipped in the non-PTY compat runner). Chalk compat passes **32/32 (100%)**. Run `bun run compat` from the repository root to verify.

### What we chose to do differently {#what-we-chose-differently}

The known divergences in the Ink 7.0 compatibility suite fall into three groups:

- **W3C flexbox spec over Yoga quirks** — Flexily follows the W3C flexbox specification for `flex-wrap`, `aspect-ratio`, and default `flexDirection`, where Yoga diverges. If you need exact Yoga parity, Silvery supports Yoga as a pluggable engine (`npm install yoga-wasm-web`).
- **Package layout** — Ink tests inspect a `./build/` directory. Published `silvery` ships pre-built ESM bundles in `dist/*.mjs` plus `.d.mts` declarations.
- **Minor rendering differences & newer Ink 7.0 edge cases** — SGR attribute ordering (dim+bold emission order differs), `measureElement` timing in synchronous render, `renderToString` effect ordering, cursor test harness specifics, and newer Ink 7.0 features not yet shimmed.

[Full API mapping →](/reference/compatibility)

## Key Differences Explained

### Responsive Layout

Think [CSS container queries](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries) for terminals: components often need to adapt to the space their container gives them.

In Ink, `useBoxMetrics(ref)` measures a node after layout via `useEffect`, returning `{ width: 0, height: 0 }` on the first render before measurement arrives. In Silvery, `useResponsiveBoxProps()` resolves viewport breakpoints on the very first paint without a zero-width pass, while `useBoxRectDangerously()` reads a component's committed container rect without passing refs or widths down through props (like `useBoxMetrics`, `useBoxRectDangerously()` sees `{ x: 0, y: 0, width: 0, height: 0 }` on the initial render before layout commits, then updates in one pipeline batch):

```tsx
// Ink: useBoxMetrics returns 0x0 on first render, updates via effect
function Card() {
  const ref = useRef(null)
  const { width, hasMeasured } = useBoxMetrics(ref)
  if (!hasMeasured)
    return (
      <Box ref={ref}>
        <Text>Loading...</Text>
      </Box>
    )
  return (
    <Box ref={ref}>
      <Text>{truncate(title, width)}</Text>
    </Box>
  )
}

// Silvery: useBoxRectDangerously reads committed container width without a ref
function Card() {
  const { width } = useBoxRectDangerously()
  if (width === 0) return null
  return <Text>{truncate(title, width)}</Text>
}
```

### Scrolling

Ink 8.0.0 adds `contentOffsetX` and `contentOffsetY` on `<Box>` (together with `clientWidth`/`clientHeight` on `useBoxMetrics`) so you can build a scrollable view with `overflow="hidden"`, while keeping scroll position, clamping, and keyboard input in your own component state. Silvery's `overflow="scroll"` manages scrolling, `scrollTo`, sticky headers (`position="sticky"`), and virtualized lists (`ListView`) directly:

```tsx
// Ink 8.0.0: offset primitive — you measure content/viewport and track scrollTop yourself
<Box ref={viewportRef} height={height} overflow="hidden" contentOffsetY={scrollTop} flexDirection="column">
  <Box ref={contentRef} flexDirection="column" flexShrink={0}>
    {items.map((item) => (
      <Card key={item.id} item={item} />
    ))}
  </Box>
</Box>

// Silvery: managed scroll container with scrollTo (and ListView for virtualized lists)
<Box overflow="scroll" scrollTo={selectedIdx}>
  {items.map((item) => (
    <Card key={item.id} item={item} />
  ))}
</Box>
```

### Input Layering

Ink's `useInput(handler, { isActive })` lets you disable individual handlers, which works well when each component knows whether a modal or dialog is open. In larger apps with nested overlays, every underlying handler still needs to wire `isActive` to shared modal state. Silvery's `<InputLayerProvider>` isolates a top layer automatically without threading modal flags through underlying components:

```tsx
// Ink: wire isActive to modal state in each handler that should pause
useInput(
  (input) => {
    if (input === "j") moveDown()
  },
  { isActive: !isDialogOpen },
)

// Silvery: input layers isolate automatically
<InputLayerProvider>
  <Board /> {/* receives input when dialog is closed */}
  {isOpen && <Dialog />} {/* consumes input, board never sees it */}
</InputLayerProvider>
```

### Focus System

Ink provides tab-order focus with `useFocus()` — components register in a flat list and cycle via Tab/Shift+Tab. Silvery provides tree-based focus with `focusScope` boundaries on `<Box>`, spatial navigation (arrow keys move focus directionally based on layout position), click-to-focus, `useFocusWithin`, and DOM-style focus/blur events:

```tsx
// Silvery: spatial focus navigation inside a focusScope
<Box focusScope testID="cards" flexDirection="row">
  <FocusableCard /> {/* Left arrow → previous, Right arrow → next */}
  <FocusableCard />
  <FocusableCard />
</Box>
```

Apps using Ink's `useFocus()` / `useFocusManager()` through `silvery/ink` work unchanged. For new code, Silvery's `useFocusable()` adds spatial awareness, focus scopes, and event dispatch. See [Compat Layer Architecture](/reference/compatibility#compat-layer-architecture).

### Mouse Support

Silvery implements SGR mouse protocol (modes 1003/1006, with automatic 1016 SGR-Pixels upgrade when terminal cell metrics are available) with DOM-style event handling:

```tsx
// Silvery: DOM-style mouse events
<Box
  onClick={(e) => selectItem(e.target)}
  onMouseDown={(e) => startDrag(e)}
  onWheel={(e) => scroll(e.deltaY)}
>
  <Text>Click me</Text>
</Box>
```

Ink core has no built-in mouse event system.

## Layout Engines

Silvery supports pluggable layout engines with the same flexbox API. Standalone sizes below were measured 2026-12-30 with `bun build --minify --target=browser` + `gzip -9c`:

|                    | `flexily@0.8.6` (default) | `yoga-layout@3.2.1` (Ink's WASM engine) |
| ------------------ | ------------------------- | --------------------------------------- |
| Size (minified)    | 90.0 KB                   | 127.5 KB                                |
| Size (gzip)        | 29.2 KB                   | 52.1 KB                                 |
| Language           | Pure JS / TypeScript      | C++ → WASM                              |
| Initialization     | Synchronous               | Async                                   |
| RTL direction      | Supported                 | Supported                               |
| Baseline alignment | Supported                 | Supported                               |

In standalone minified+gzip builds, `flexily@0.8.6` (29.2 KB) is about 1.8× smaller than `yoga-layout@3.2.1` (52.1 KB), with synchronous startup and no WASM binary. See the [Flexily docs](https://beorn.codes/flexily) for details.

### Flexily vs Yoga Philosophy

Flexily intentionally follows the **W3C CSS Flexbox specification** where Yoga diverges from it. These aren't bugs — they're design choices that make Flexily behave like browsers do:

| Behavior                           | Flexily (CSS spec)         | Yoga (Ink)                   | Why it matters                                                                                                                                                                        |
| ---------------------------------- | -------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Default `flexDirection`            | `row`                      | `column`                     | CSS §9.1: initial value is `row`. Ink chose `column` for document-flow convenience, but it surprises anyone coming from web CSS.                                                      |
| `overflow:hidden` + `flexShrink:0` | Item shrinks to fit parent | Item expands to content size | CSS §4.5: overflow containers have `min-size: auto = 0`. Without this, an `overflow:hidden` child with 30 lines inside a height-10 parent computes as height 30 — defeating clipping. |
| `alignContent` distribution        | Matches browser behavior   | Slightly different spacing   | Minor differences in how cross-axis space is distributed across flex lines.                                                                                                           |

**If you prefer browser-standard flexbox**, use Flexily (the default). **If you need exact Ink layout parity**, install Yoga and switch:

::: code-group

```bash [npm]
npm install yoga-wasm-web
```

```bash [bun]
bun add yoga-wasm-web
```

:::

```tsx
import { render } from "silvery"

await render(<App />, { layoutEngine: "yoga" }).run()
```

Or set `SILVERY_ENGINE=yoga` to switch globally without code changes.

Most Ink apps use simple layouts (`flexDirection="column"`, padding, borders) that work identically in both engines. The differences surface with advanced flexbox features like `flexWrap`, `alignContent`, and percentage-based `flexBasis`.

## Terminal Protocol Coverage

Silvery implements a comprehensive set of terminal protocols. This matters for cross-terminal compatibility, modern features (images, clipboard, extended keyboard), and correct rendering in multiplexers like tmux and Zellij.

### Escape Sequences

| Category                | Protocol                                                                        | Silvery | Ink 8.0.0 |
| ----------------------- | ------------------------------------------------------------------------------- | ------- | --------- |
| **SGR Styling**         | 16/256/Truecolor, bold, italic, dim, underline, strikethrough, inverse          | Full    | Full      |
| **Extended Underlines** | ISO 8613-6: single, double, curly, dotted, dashed + underline color (SGR 58/59) | Full    | None      |
| **Cursor Control**      | CUP, CUU/D/F/B, EL, ED, DECSCUSR (block/underline/bar cursors)                  | Full    | Partial   |
| **Scroll Regions**      | DECSTBM (set/reset), SU/SD (scroll up/down)                                     | Full    | None      |

### DEC Private Modes

| Mode         | What                                        | Silvery | Ink 8.0.0    |
| ------------ | ------------------------------------------- | ------- | ------------ |
| 25 (DECTCEM) | Cursor visibility                           | Yes     | Yes          |
| 1000 (X10)   | Basic mouse tracking                        | Yes     | No           |
| 1002         | Button event tracking (press + drag)        | Yes     | No           |
| 1004         | Focus in/out reporting                      | Yes     | No           |
| 1006 (SGR)   | Extended mouse protocol (large coordinates) | Yes     | No           |
| 1049         | Alternate screen buffer                     | Yes     | Yes          |
| 2004         | Bracketed paste mode                        | Yes     | Yes (v7.0.0) |
| 2026         | Synchronized output (flicker-free)          | Yes     | Yes (v7.0.0) |
| DECRPM       | Mode query (`CSI ? mode $ p`)               | Yes     | No           |

### OSC Sequences

| OSC | What                                                | Silvery        | Ink 8.0.0                                                   |
| --- | --------------------------------------------------- | -------------- | ----------------------------------------------------------- |
| 0/2 | Window title                                        | Yes            | No                                                          |
| 4   | Palette color query/set                             | Yes            | No                                                          |
| 7   | Directory reporting (shell integration)             | Yes            | No                                                          |
| 8   | Hyperlinks (clickable URLs)                         | Yes (`<Link>`) | Passthrough (preserves OSC 8 in text; no built-in `<Link>`) |
| 9   | iTerm2 notifications                                | Yes            | No                                                          |
| 22  | Mouse cursor shape (pointer, text, crosshair, etc.) | Yes            | No                                                          |
| 52  | Clipboard access (copy/paste over SSH)              | Yes            | No                                                          |
| 66  | Text sizing protocol (Kitty v0.40+, Ghostty)        | Yes            | No                                                          |
| 99  | Kitty notifications                                 | Yes            | No                                                          |
| 133 | Semantic prompt markers (shell integration)         | Yes            | No                                                          |

### Keyboard & Input

| Protocol           | What                                                          | Silvery | Ink 8.0.0                |
| ------------------ | ------------------------------------------------------------- | ------- | ------------------------ |
| Kitty keyboard     | All 5 flags (disambiguate, events, alternate, all keys, text) | Full    | Full (v7.0.0)            |
| Modifier detection | Shift, Alt, Ctrl, Super/Cmd, Hyper, CapsLock, NumLock         | Full    | Basic                    |
| Key event types    | Press, repeat, release                                        | Full    | Press only               |
| Bracketed paste    | `usePaste` hook with auto-enable                              | Full    | `usePaste` hook (v7.0.0) |
| Focus reporting    | Focus in/out events                                           | Full    | None                     |

### Graphics

| Protocol       | What                                                         | Silvery | Ink 8.0.0 |
| -------------- | ------------------------------------------------------------ | ------- | --------- |
| Kitty graphics | PNG transmission with chunking, ID-based management          | Full    | None      |
| Sixel          | RGBA-to-Sixel encoder with color quantization                | Full    | None      |
| Auto-detect    | Try Kitty, fall back to Sixel, fall back to text placeholder | Yes     | N/A       |

### Terminal Queries

| Query       | What                       | Silvery | Ink 8.0.0 |
| ----------- | -------------------------- | ------- | --------- |
| CPR (DSR 6) | Cursor position            | Yes     | No        |
| CSI 14t     | Pixel dimensions           | Yes     | No        |
| CSI 18t     | Text area size (rows/cols) | Yes     | No        |
| DA1/DA2/DA3 | Device attributes          | Yes     | No        |
| XTVERSION   | Terminal identification    | Yes     | No        |

Silvery uses these queries at startup for capability detection — automatically enabling Kitty keyboard, SGR mouse, synchronized output, and other features based on what the terminal supports.

## When to Choose What

Both are good tools. The right choice depends on what you're building.

### Choose Ink when:

- **Simpler CLIs and prompts**: One-shot interactions, confirmation dialogs, progress indicators, setup wizards — Ink handles these well with minimal setup and a smaller bundle
- **Ecosystem matters**: Ink has been widely adopted since 2017 with an established community ecosystem (`@inkjs/ui` and third-party packages)
- **Battle-tested stability**: Ink is a known quantity with well-understood behavior across production CLIs
- **Team familiarity**: If your team already knows Ink, the context switch cost may not be worth it for a simple app
- **One-shot string rendering**: Ink's `renderToString` is faster on most one-shot cold-render shapes measured

### Choose Silvery when:

- **Complex interactive TUIs**: Kanban boards, text editors, multi-pane dashboards — apps where components adapt to container or viewport dimensions
- **Scrollable containers**: `overflow="scroll"` with native measurement, rather than manual virtualization
- **Mouse support and spatial focus**: Click-to-focus, arrow-key navigation between components, drag support
- **Command system**: Named commands with keybindings, help text, and runtime introspection
- **Interactive update performance**: Per-node dirty tracking for large mounted component trees
- **Built-in component library**: Without assembling third-party packages
- **Multi-target rendering**: Terminal today, Canvas 2D and DOM experimentally

## Real-World Scenarios

### Dashboard with Resizable Panes

Components need to know their dimensions to render content appropriately (charts, tables, wrapped text).

- **Ink**: Use `useBoxMetrics(ref)` (post-layout, starts at `0×0`). Re-render the tree on resize.
- **Silvery**: Use `useResponsiveBoxProps()` for viewport breakpoints on first paint or `useBoxRectDangerously()` for container-measured panes without ref/prop threading.

### Scrollable Task List

A list of 500+ items where the user navigates with `j`/`k`.

- **Ink**: Ink 8.0.0 lets you build a scrollable viewport with `overflow="hidden"` and `contentOffsetY`, managing scroll state, clamping, and virtualization yourself.
- **Silvery**: `overflow="scroll"` handles clipping and scrolling out of the box, and `ListView` virtualizes large lists.

### Kanban Board

3+ columns of cards, each column independently scrollable, cards showing truncated content.

- **Ink**: Wire `useBoxMetrics` + `contentOffsetY` scroll state per column, manual truncation, and width-threading through props.
- **Silvery**: Columns and cards auto-size. Each column scrolls independently with `overflow="scroll"` and sticky headers. Text truncates to available width.

### Search with Live Filtering

Type-ahead search with debounced results rendering.

- **Ink**: `useInput` with `isActive` flags for text capture, manual list rendering.
- **Silvery**: `InputLayerProvider` for text input isolation, `useBoxRectDangerously` for result count fitting, `useDeferredValue` for responsive filtering.

### Simple CLI Prompt

One-shot question, answer, exit.

- **Ink**: Excellent — established ecosystem of prompt components (`@inkjs/ui`, `ink-select-input`, `ink-text-input`, `ink-spinner`).
- **Silvery**: Built-in `TextInput`, `SelectList`, `Spinner` components. Works well, though the community ecosystem is smaller.

## Compatibility Coverage

Tested scenarios derived from common Ink issues:

| Scenario                                            | Silvery Test                                           | Ink Issue                                               |
| --------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------- |
| CJK character rendering (Chinese, Japanese, Korean) | `ime.test.tsx`                                         | [#759](https://github.com/vadimdemedes/ink/issues/759)  |
| Double-width character alignment                    | `ime.test.tsx`, `wide-char-truncate.test.ts`           | [#759](https://github.com/vadimdemedes/ink/issues/759)  |
| Emoji ZWJ sequences                                 | `ime.test.tsx`                                         | --                                                      |
| ANSI-aware text truncation                          | `text-truncate-width.test.ts`                          | [#584](https://github.com/vadimdemedes/ink/issues/584)  |
| Rapid keystrokes (burst input)                      | `input.test.tsx`                                       | [PR #782](https://github.com/vadimdemedes/ink/pull/782) |
| borderDimColor                                      | `border-dim-color.test.tsx`                            | [#840](https://github.com/vadimdemedes/ink/issues/840)  |
| Large component counts (1000+)                      | `performance.test.tsx`, `memory.test.tsx`              | [#694](https://github.com/vadimdemedes/ink/issues/694)  |
| Home/End key support                                | `keys.test.ts`                                         | [PR #829](https://github.com/vadimdemedes/ink/pull/829) |
| Process exit timing                                 | `exit.test.tsx`                                        | [#796](https://github.com/vadimdemedes/ink/issues/796)  |
| tmux rendering                                      | `terminal-multiplexers.test.ts`, `sync-update.test.ts` | [PR #846](https://github.com/vadimdemedes/ink/pull/846) |
| Zellij rendering                                    | `terminal-multiplexers.test.ts`                        | [PR #846](https://github.com/vadimdemedes/ink/pull/846) |
