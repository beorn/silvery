# Silvery vs Blessed

_External project claims last verified: 2026-12 against `blessed@0.1.81` (September 2015), `neo-blessed@0.2.0` (June 2018), `@terminal-junkies/neo-blessed@1.0.5` (October 2020), and `reblessed@0.2.1` (February 2023)._

[Blessed](https://github.com/chjj/blessed) (2013) pioneered rich terminal UIs in Node.js by reimplementing ncurses entirely in JavaScript (~16,000 lines). Its curses-like API — screens, boxes, lists, forms, tables, and a terminal-within-terminal widget — was state-of-the-art for its era. The last tagged release (`v0.1.81`) was in 2015; the last commit to the main repository was January 2016. Community forks ([neo-blessed](https://github.com/embarklabs/neo-blessed), `reblessed`, `@terminal-junkies/neo-blessed`) have kept the API working on newer Node.js releases while keeping its curses-style architecture. Many existing production CLIs still depend on Blessed or its forks.

Silvery (2025) is a ground-up reimplementation with a React component model, CSS flexbox layout, and an incremental rendering pipeline. Different era, different architecture, different trade-offs.

Silvery grew out of building a complex terminal app where components needed layout-aware rendering, updates needed to stay fast on large trees, and scroll containers, mouse events, focus scopes, and terminal-emulator testing needed to work together. Three principles emerged: take the best from the web, stay true to the terminal, and raise the bar for developer ergonomics, architecture composability, and performance.

## Highlights

The biggest differences at a glance:

- **React declarative vs curses imperative** — Silvery uses JSX, hooks, and React's component model. Blessed uses `create → set → append → render()` with manual state mutation. The declarative approach reduces a common class of imperative UI bugs: forgetting to call `screen.render()` after mutating a widget, out-of-order widget mutations, or screen state drifting out of sync with app state.
- **CSS flexbox layout** — `flexGrow`, `flexWrap`, `gap`, `alignItems`, `justifyContent` via the Flexily engine. Blessed uses manual absolute/percentage positioning with coordinate math.
- **Responsive layout** — `useResponsiveBoxProps()` resolves viewport breakpoints on first paint and `useBoxRectDangerously()` reads committed container rects without manual resize math. Blessed relies on manual resize handlers.
- **Cell-level incremental rendering** — per-node dirty tracking (7 flags/node), cell-level buffer diff, relative cursor addressing. Blessed uses a screen damage buffer with region-level diffing (`smartCSR`/`fastCSR`).
- **Modern terminal protocols** — Kitty keyboard (all 5 flags), SGR mouse, OSC 52 clipboard, Kitty graphics + Sixel, synchronized output (DEC 2026), extended underlines. Blessed was built for the 2013 terminal landscape.
- **Built-in components** — `ListView`, `Table`, `TreeView`, `CommandPalette`, `ToastContainer`, `Tabs`, `SplitView`, `TextArea`, `ModalDialog`, and more.
- **Multi-backend test matrix** — [Termless](https://termless.dev/guide/backends) runs tests across 12 terminal backends (`xterm.js`, `Ghostty`, `vt100`, `vt220`, `vterm.js`, `Alacritty`, `WezTerm`, `Peekaboo`, `vt100-rust`, `libvterm`, `Ghostty Native`, and `Kitty`). Blessed has no built-in testing support.
- **Dynamic scrollback** — items graduate to terminal history automatically; inline/fullscreen hybrid modes blur the boundary. Blessed is fullscreen-only.
- **Incremental rendering** — cell-level dirty tracking skips unchanged subtrees. See [Silvery vs Ink → Performance](/guide/silvery-vs-ink#performance) for measured Silvery benchmarks.
- **84 color schemes, Sterling semantic tokens** — theme system with `$fg-accent`, `$fg-muted`, auto-detection. Blessed uses manual styling.

**Where Blessed is stronger:**

- **Familiar to systems programmers** — Blessed's curses-like API (`screen.key(...)`, `box.on('click', ...)`, `screen.render()`) maps directly to ncurses concepts. If you're coming from C/Python curses, Blessed feels natural.
- **Extensive widget set for its era** — form controls, a built-in terminal emulator widget, video player widget, IRC client widgets — specialized components that Silvery doesn't replicate.
- **Direct screen buffer manipulation** — Blessed exposes low-level screen buffer access for custom rendering. Silvery abstracts through a pipeline.
- **Frozen API stability** — existing Blessed apps keep working without framework churn if they don't need modern terminal protocols.
- **Zero-config terminal compatibility** — Blessed's terminfo/termcap parser handles obscure legacy terminals. Silvery targets modern terminals (Kitty, Ghostty, WezTerm, iTerm2, Windows Terminal).

**What's the same:** both are pure JavaScript/TypeScript with no native code required. Both abstract over raw terminal I/O. Both provide a widget/component tree model. Both handle padding, margin, and borders. Both work with Node.js.

## Architecture: Imperative vs Declarative

This is the fundamental difference. Blessed uses an imperative, curses-style API. Silvery uses React's declarative model.

### Blessed: Imperative Widgets

```javascript
const blessed = require("blessed")

const screen = blessed.screen({ smartCSR: true })

const box = blessed.box({
  top: "center",
  left: "center",
  width: "50%",
  height: "50%",
  content: "Hello {bold}world{/bold}!",
  tags: true,
  border: { type: "line" },
  style: {
    fg: "white",
    bg: "magenta",
    border: { fg: "#f0f0f0" },
    hover: { bg: "green" },
  },
})

screen.append(box)
box.focus()
screen.render()

screen.key(["escape", "q", "C-c"], () => process.exit(0))
```

You create widget objects, set properties, append them to a screen, and call `screen.render()`. State changes mean mutating widget properties and calling `screen.render()` again.

### Silvery: Declarative Components

```tsx
import { Box, Text, render } from "silvery"

function App() {
  return (
    <Box alignItems="center" justifyContent="center" width="100%" height="100%">
      <Box borderStyle="single" borderColor="$border-default" padding={1} width="50%" height="50%">
        <Text bold>Hello world!</Text>
      </Box>
    </Box>
  )
}

await render(<App />).run()
```

You describe what the UI should look like and mount it once. React handles diffing and updates automatically whenever state changes through hooks.

The declarative approach reduces a common class of imperative UI bugs — forgetting to call `screen.render()` after mutating a widget, mutating widgets in the wrong order, or letting screen state drift out of sync with application state.

## Feature Matrix

Blessed first, Silvery second. Features marked "core" are built into the framework.

### Layout

| Feature                   | Blessed 0.1.81                                                | Silvery 0.34.0                                                                                    |
| ------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Positioning model**     | Manual absolute/percentage (`top`, `left`, `width`, `height`) | CSS flexbox (Flexily engine)                                                                      |
| **Flex layout**           | Experimental Layout element (inline/grid); no flexbox         | `flexGrow`, `flexShrink`, `flexWrap`, `gap`, `alignItems`, `justifyContent`                       |
| **Responsive layout**     | Manual resize handling                                        | `useResponsiveBoxProps()` for viewport breakpoints; `useBoxRectDangerously()` for container rects |
| **Scrollable containers** | Built-in scroll on widgets (`.scrollTo()`, `.scroll()`)       | `overflow="scroll"` + `scrollTo` — framework-level, handles clipping                              |
| **Sticky headers**        | Not supported                                                 | `position="sticky"` in scroll containers                                                          |
| **Nested layouts**        | Careful coordinate math for each level                        | Nested flex containers — automatic                                                                |

### Rendering

| Feature                    | Blessed 0.1.81                                                                                                     | Silvery 0.34.0                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| **Rendering model**        | Screen damage buffer with two buffers — only draws changes (CSR/BCE); `smartCSR`/`fastCSR` optimize scroll regions | 5-phase pipeline: `reconciliation → measure → layout → content → diff & output`                |
| **Incremental rendering**  | Region-level via `smartCSR` / `fastCSR`                                                                            | Cell-level dirty tracking (7 flags/node), cell-level buffer diff                               |
| **Output efficiency**      | Region-level diff via damage buffer                                                                                | Cell-level buffer diff + relative cursor addressing (no direct byte benchmark against Blessed) |
| **Inline mode**            | Not supported — always fullscreen                                                                                  | Cell-level incremental with native scrollback preserved                                        |
| **Dynamic scrollback**     | Not supported                                                                                                      | Items graduate to terminal history; Cmd+F works                                                |
| **Fullscreen-like inline** | Not supported                                                                                                      | Inline mode with fullscreen performance — cell-level incremental + scrollback graduation       |
| **Synchronized output**    | Not supported                                                                                                      | DEC mode 2026 — flicker-free in tmux/Zellij                                                    |

### Interaction

| Feature                   | Blessed 0.1.81                                             | Silvery 0.34.0                                                                       |
| ------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Mouse**                 | SGR (?1006), URxvt (?1015), and X10 protocols              | SGR 1003/1006 with optional 1016 SGR-Pixels (precise tracking, drag, wheel)          |
| **Event model**           | EventEmitter with bubbling (cancel via `return false`)     | DOM-style bubbling, `stopPropagation`, input layering                                |
| **Input isolation**       | Manual state checking in every handler                     | `InputLayerProvider` — modal dialogs consume input automatically                     |
| **Focus system**          | Widget-level `.focus()`                                    | Tree-based: `focusScope`, spatial nav (arrow keys), click-to-focus, `useFocusWithin` |
| **Text selection + find** | Not in core                                                | Mouse drag, `Ctrl+F` search, `Esc,v` keyboard selection                              |
| **Command system**        | Not in core                                                | Named commands, context-aware keys, `parseHotkey("⌘K")`                              |
| **Clipboard**             | Built-in `copyToClipboard()` via iTerm2 sequence (limited) | OSC 52 — works over SSH, no external tools                                           |

### Terminal Protocol Support

Blessed was state-of-the-art for 2013. The terminal landscape has changed substantially since then.

| Feature                 | Blessed 0.1.81             | Silvery 0.34.0                                                                         |
| ----------------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| **Color**               | 16/256 (truecolor partial) | 16/256/truecolor with automatic downsampling                                           |
| **Keyboard**            | Traditional input parsing  | Kitty keyboard protocol (all 5 flags: disambiguate, events, alternate, all keys, text) |
| **Underline styles**    | Single only                | ISO 8613-6 (single, double, curly, dotted, dashed + color)                             |
| **Hyperlinks**          | Not supported              | OSC 8 clickable URLs                                                                   |
| **Images**              | Not supported              | Kitty graphics + Sixel with auto-detect and text fallback                              |
| **Bracketed paste**     | Not supported              | `usePaste` hook with automatic mode toggling                                           |
| **Focus events**        | Supported (focus/blur)     | DEC mode 1004 (focus in/out reporting)                                                 |
| **Window title**        | Via `screen.title`         | OSC 0/2                                                                                |
| **Terminal detection**  | terminfo/termcap parsing   | DA1/DA2/DA3, XTVERSION + terminfo queries                                              |
| **Cursor styles**       | Limited                    | Full DECSCUSR (block, underline, bar, blinking)                                        |
| **Synchronized output** | Not supported              | DEC mode 2026 (flicker-free in tmux/Zellij)                                            |

Modern terminals (Kitty, Ghostty, WezTerm, iTerm2, Windows Terminal) support protocols that didn't exist when Blessed was written. Applications built with Blessed cannot take advantage of these without significant patching.

For compatibility data across terminals, see [terminfo.dev](https://terminfo.dev).

### Components & Framework

| Feature                         | Blessed 0.1.81                                           | Silvery 0.34.0                                                                                                                           |
| ------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Built-in widgets/components** | ~40 widgets (list, table, form, textbox, terminal, etc.) | Built-in components (`ListView`, `Table`, `CommandPalette`, `TreeView`, `ToastContainer`, `Tabs`, `SplitView`, ...)                      |
| **Specialized widgets**         | Terminal emulator, video player, IRC widgets             | Focused on general-purpose UI components                                                                                                 |
| **Theme system**                | Manual styling                                           | 84 color schemes, Sterling semantic tokens (`$fg-accent`, `$fg-muted`), auto-detect                                                      |
| **State & app wiring**          | Imperative widget state                                  | React hooks + `createApp`/`useApp` in `silvery/runtime` (optional TEA slices/plugins in `@silvery/create` are planned, not yet released) |
| **Animation**                   | Not built-in                                             | `useAnimation` + easing functions + `useAnimatedTransition`                                                                              |
| **Resource cleanup**            | Manual                                                   | `using` / Disposable — automatic teardown                                                                                                |

### Unicode & Emoji

| Feature                  | Blessed 0.1.81                                                                        | Silvery 0.34.0                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **CJK characters**       | `fullUnicode` mode for double-width chars and surrogate pairs                         | Full support (East Asian Width, display width)                                                                                             |
| **Emoji**                | `fullUnicode` mode adds double-width/surrogate handling; behavior varies across forks | Grapheme cluster splitting (`Intl.Segmenter`) for ZWJ and modifier sequences                                                               |
| **Combining characters** | `fullUnicode` mode handles combining chars                                            | UAX #29 grapheme cluster splitting                                                                                                         |
| **ANSI-aware text ops**  | Basic                                                                                 | Built-in in `silvery`: `splitGraphemes`, `displayWidth`, `truncateText`, `wrapText`, `sliceByWidth`, `stripAnsi`, `truncateAnsi`, and more |

### Testing

| Feature                        | Blessed 0.1.81 | Silvery 0.34.0                                                                                                                                                                                                                                                                                              |
| ------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Test library**               | Not built-in   | Built-in `silvery/test` with `createRenderer()`, Playwright-style locators, `press()`, buffer assertions                                                                                                                                                                                                    |
| **Headless rendering**         | Not supported  | `createTerm({ cols, rows })` and `createRenderer()` — no terminal needed                                                                                                                                                                                                                                    |
| **Terminal emulator in tests** | Not supported  | `createTermless()` via [Termless](https://termless.dev/guide/backends) (install `@termless/xtermjs`, plus `@termless/test` for Vitest matchers) — 12 backends: `xterm.js`, `Ghostty`, `vt100`, `vt220`, `vterm.js`, `Alacritty`, `WezTerm`, `Peekaboo`, `vt100-rust`, `libvterm`, `Ghostty Native`, `Kitty` |
| **Render invariant checks**    | Not supported  | `SILVERY_STRICT=1` verifies incremental = fresh on every frame                                                                                                                                                                                                                                              |
| **Visual snapshots**           | Not supported  | `bufferToHTML()`, Playwright capture, and Termless `.tape` recordings → animated GIF, PNG, SVG with built-in themes                                                                                                                                                                                         |

## Layout

### Blessed: Manual Positioning

Blessed uses absolute and percentage-based positioning:

```javascript
const sidebar = blessed.box({
  top: 0,
  left: 0,
  width: "30%",
  height: "100%",
})

const content = blessed.box({
  top: 0,
  left: "30%",
  width: "70%",
  height: "100%-2", // Leave room for status bar
})

const statusBar = blessed.box({
  bottom: 0,
  left: 0,
  width: "100%",
  height: 2,
})
```

Layout is manual arithmetic — you calculate positions and sizes yourself. Percentage-based sizing helps, but there is no automatic `flexGrow`, no wrapping, no `gap` spacing, no alignment. Nested layouts require careful coordinate math.

### Silvery: CSS Flexbox

```tsx
<Box flexDirection="row" height="100%">
  <Box width="30%">
    <Sidebar />
  </Box>
  <Box flexGrow={1} flexDirection="column">
    <Box flexGrow={1}>
      <Content />
    </Box>
    <Box height={2}>
      <StatusBar />
    </Box>
  </Box>
</Box>
```

The Flexily layout engine handles flexbox automatically — `flexGrow`, `flexShrink`, `flexWrap`, `gap`, `alignItems`, `justifyContent`, `padding`, `margin`, and `border`. Components can use `useResponsiveBoxProps()` for viewport breakpoints or read their committed container dimensions via `useBoxRectDangerously()`.

For anything beyond trivial layouts, the difference is substantial. A three-column kanban board with variable-height cards in Blessed requires tracking positions for every element. In Silvery, it's nested flex containers.

## Event Handling

### Blessed

Blessed uses Node.js EventEmitter-style events:

```javascript
box.on("click", function (mouse) {
  // Handle click
})

screen.key(["q", "C-c"], function () {
  process.exit(0)
})

box.key("enter", function () {
  // Handle enter on this widget
})
```

Events bubble from child to parent; propagation can be cancelled by returning `false`. There is no capturing phase or `stopPropagation`. Key handlers on the screen receive all input. Managing focus and input isolation requires manual state tracking.

### Silvery

Silvery uses DOM-style event handling with input layering:

```tsx
<InputLayerProvider>
  <Box onClick={(e) => selectItem(e.target)}>
    <Text>Click me</Text>
  </Box>

  {isDialogOpen && (
    <ModalDialog onClose={() => setDialogOpen(false)}>
      {/* Dialog consumes input, parent never sees it */}
    </ModalDialog>
  )}
</InputLayerProvider>
```

Input layers isolate automatically — a modal dialog captures all input without every other handler needing guard checks. Focus scopes (`focusScope` on `<Box>`) provide spatial navigation (arrow keys move between adjacent components).

## Testing

Blessed has no built-in testing support. Testing a Blessed app means either testing business logic separately from the UI, or building custom test harnesses around the screen object.

Silvery provides two testing layers (install `vitest` to run `npx vitest run`, plus `@termless/xtermjs` and `@termless/test` for the Termless layer):

```tsx
// Fast: headless renderer
import { createRenderer } from "silvery/test"

const render = createRenderer({ cols: 80, rows: 24 })
const app = render(<App />)
expect(app.text).toContain("Hello")
await app.press("j")
expect(app.getByRole("listitem", { selected: true })).toHaveTextContent("Item 2")
```

```tsx
// Full: terminal emulator (Termless)
// Requires: npm install -D vitest @termless/xtermjs @termless/test
import "@termless/test/matchers"
import { run } from "silvery/runtime"
import { createTermless } from "silvery/test"

const term = createTermless({ cols: 80, rows: 24 })
const handle = await run(<App />, term)
await new Promise((r) => setTimeout(r, 50))

expect(term.screen).toContainText("Dashboard")
expect(term.cell(0, 10)).toBeBold()
await handle.unmount()
```

## Community Forks

Blessed has several community forks on npm:

- **[neo-blessed](https://github.com/embarklabs/neo-blessed)** — drop-in fork with compatibility and bug fixes (`0.2.0` on npm, released June 2018).
- **[@terminal-junkies/neo-blessed](https://www.npmjs.com/package/@terminal-junkies/neo-blessed)** — fork of `neo-blessed` (`1.0.5` on npm, released October 2020).
- **[reblessed](https://www.npmjs.com/package/reblessed)** — community fork (`0.2.1` on npm, released February 2023).

These forks keep the Blessed API usable on newer Node.js versions while retaining its curses-style imperative architecture.

## When to Choose What

Both tools serve different needs. The right choice depends on your situation.

### Keep Blessed when:

- **Legacy maintenance** — an existing Blessed app is stable and only needs minor fixes
- **No resources to migrate** — the migration effort is not justified for an app that is working and not actively developed
- **Specific Blessed widgets** — you depend on Blessed-specific widgets (terminal emulator, video player, IRC client widgets) that have no Silvery equivalent
- **Obscure terminal support** — you target legacy terminals that rely on terminfo/termcap rather than modern terminal protocols

### Choose Silvery when:

- **New project** — Blessed was built for the 2013 terminal landscape; Silvery targets modern terminals with active maintenance
- **Active development** — if you're building features, not just maintaining, modern tooling and testing pay for themselves
- **Complex UIs** — multi-pane layouts, scrollable containers, and responsive design are much easier with flexbox
- **Modern terminals** — if your users have Kitty, Ghostty, WezTerm, or iTerm2, Silvery can take advantage of their capabilities
- **Unicode content** — international text, emoji, and CJK characters work out of the box
- **Testing** — [Termless](https://termless.dev/guide/backends) provides test coverage across 12 terminal backends
- **TypeScript** — type safety, editor support, and modern JavaScript patterns
- **Incremental rendering** — per-node dirty tracking and cell-level output diff. See [Silvery vs Ink → Performance](/guide/silvery-vs-ink#performance) for measured Silvery benchmarks
