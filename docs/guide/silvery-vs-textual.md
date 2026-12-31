# Silvery vs Textual

_External project claims last verified: 2026-12 against Textual `8.2.8` (`github.com/Textualize/textual/tree/v8.2.8`, released June 30, 2026)._

[Textual](https://github.com/Textualize/textual) (2021, [Textualize](https://www.textualize.io)) is the leading TUI framework for Python. Created by Will McGugan — author of [Rich](https://github.com/Textualize/rich), the library that made rich terminal output mainstream — Textual brings CSS-like styling (TCSS), a reactive widget tree, and asyncio event handling to Python. Large widget library (dozens of built-in widgets), active development, strong documentation, and a genuine web deployment story via [Textual Web](https://textual.textualize.io). Excellent engineering from a team that deeply understands terminal rendering.

Silvery (2025) is a React-based terminal UI framework for TypeScript. Same broad goal — bring web-style development patterns to the terminal — but different language, different rendering architecture, and different trade-offs.

Silvery grew out of building a complex terminal app where components needed layout-aware rendering, updates needed to stay fast on large trees, and scroll containers, mouse events, focus scopes, and terminal-emulator testing needed to work together. Three principles emerged: take the best from the web, stay true to the terminal, and raise the bar for developer ergonomics, architecture composability, and performance.

## Highlights

The biggest differences at a glance:

- **React ecosystem** — JavaScript/TypeScript, npm, hooks, context, Suspense, concurrent mode. Textual is Python with its own widget lifecycle and reactive attributes.
- **Responsive layout** — `useResponsiveBoxProps()` resolves viewport breakpoints on first paint and `useBoxRectDangerously()` reads committed container rects without prop threading (returning `0×0` on the initial render before layout commits). Textual widgets query `self.size` after layout, similar to web components.
- **Cell-level incremental rendering** — per-node dirty tracking (7 flags/node), cell-level buffer diff. Textual uses Rich's rendering pipeline with caching. We have not directly benchmarked against Textual; in practice, both are built for interactive terminal apps.
- **Multi-target** — terminal, Canvas 2D, DOM (experimental). Textual has a mature web target via Textual Web (serve TUI in browser).
- **Termless testing** — [Termless](https://termless.dev/guide/backends) runs tests across 12 terminal backends (`xterm.js`, `Ghostty`, `vt100`, `vt220`, `vterm.js`, `Alacritty`, `WezTerm`, `Peekaboo`, `vt100-rust`, `libvterm`, `Ghostty Native`, and `Kitty`) to verify resolved RGB colors and cell state, not just widget state.
- **Ink compatibility layer** — 871 of Ink 7.0's 931 tests pass on Silvery's `silvery/ink` compat layer ([details](/guide/silvery-vs-ink#compatibility)). If you're in the JS ecosystem and have Ink code, most of it runs with an import change.
- **Blurred inline/fullscreen boundary** — inline mode gets cell-level incremental rendering and dynamic scrollback graduation; fullscreen mode gets app-managed scrollback history.

**Where Textual is stronger:**

- **Python ecosystem** — huge community, data science libraries, automation tools. If your project is Python, Textual is the natural choice.
- **CSS-like styling** — TCSS (a CSS subset) with selectors, pseudo-classes (`:focus`, `:hover`, `:disabled`), hot-reload during development, and separation of concerns. Silvery uses inline props.
- **Web deployment** — `textual serve myapp.py` serves any Textual app in a browser with no client installation. Silvery's multi-target rendering is experimental.
- **Grid layout** — TCSS supports CSS Grid-style layouts alongside horizontal/vertical and dock. Silvery is flexbox-only.
- **Documentation** — Textual's docs site is comprehensive and well-organized. Silvery's docs are growing.
- **Hot reload** — CSS changes apply instantly during development without restarting.
- **Mature widget library** — dozens of built-in widgets with consistent styling, including DataTable, Markdown viewer, DirectoryTree, Sparkline, and RichLog.

**What's the same:** component trees, flexible layout, mouse support, scrollable containers, focus system, rich text styling, reactive state management, headless testing, OSC 52 clipboard, synchronized output (DEC mode 2026), hyperlinks, pure interpreted language, no native code required. Both aim to make terminal UIs feel like web development.

## At a Glance

| Aspect              | Textual 8.2.8                                                                                                                           | Silvery 0.34.0                                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Language**        | Python                                                                                                                                  | TypeScript                                                                                                                                                  |
| **Architecture**    | Widget tree + TCSS + reactive attributes                                                                                                | React component tree + CSS flexbox                                                                                                                          |
| **Styling**         | TCSS (CSS subset in `.tcss` files)                                                                                                      | Sterling semantic theme tokens + inline props                                                                                                               |
| **Layout**          | Dock, grid, horizontal, vertical                                                                                                        | CSS flexbox (Flexily engine)                                                                                                                                |
| **Components**      | Dozens of built-in widgets (DataTable, Input, Button, Select, Tree, TextArea, Markdown, RichLog, Sparkline, Tabs, CommandPalette, etc.) | Built-in (`ListView`, `TextArea`, `SelectList`, `Table`, `CommandPalette`, `ModalDialog`, `Tabs`, `TreeView`, `ToastContainer`, `Image`, `SplitView`, etc.) |
| **Testing**         | Pilot mode (async, simulated events)                                                                                                    | `silvery/test` (headless renderer, locators) + Termless (12 terminal backends)                                                                              |
| **Mouse support**   | Full (click, scroll, hover)                                                                                                             | SGR protocol with DOM-style events                                                                                                                          |
| **Keyboard**        | Standard terminal input + Kitty keyboard (`\x1b[>25u`: disambiguate, all keys, associated text)                                         | Kitty keyboard protocol (all 5 flags)                                                                                                                       |
| **Focus system**    | Tab-based with focusable widgets                                                                                                        | Tree-based with `focusScope`, spatial navigation                                                                                                            |
| **Scrolling**       | Built-in per-widget, ScrollableContainer                                                                                                | `overflow="scroll"`, `ListView`                                                                                                                             |
| **Clipboard**       | Built-in `App.copy_to_clipboard()` (OSC 52, works over SSH)                                                                             | OSC 52 (`createOsc52Backend`, works over SSH)                                                                                                               |
| **Image rendering** | Not built-in (ecosystem libraries such as `textual-image`)                                                                              | Core `<Image>`: Kitty graphics + Sixel with auto-detect                                                                                                     |
| **Web target**      | Textual Web (serve TUI in browser)                                                                                                      | Experimental (Canvas 2D, DOM)                                                                                                                               |
| **Theme system**    | TCSS variables + built-in themes                                                                                                        | 84 color schemes, Sterling semantic tokens (`$fg-accent`, `$fg-muted`), auto-detect                                                                         |
| **Runtime**         | CPython / PyPy                                                                                                                          | Node.js 24+ / Bun 1.0+                                                                                                                                      |
| **Native deps**     | None                                                                                                                                    | None                                                                                                                                                        |
| **Community**       | Large (Python TUI standard)                                                                                                             | Newer, smaller community                                                                                                                                    |

## CSS: TCSS vs Flexbox Props

Both frameworks bring CSS concepts to the terminal, but in different ways.

### Textual's TCSS

Textual has its own CSS dialect (TCSS) written in `.tcss` files. It supports selectors, pseudo-classes, and a subset of CSS properties adapted for terminals:

```python
# Python widget
class Sidebar(Widget):
    pass

class MainApp(App):
    CSS = """
    Sidebar {
        dock: left;
        width: 30;
        background: $surface;
    }

    Sidebar:focus-within {
        border: tall $accent;
    }

    #content {
        height: 1fr;
    }
    """

    def compose(self):
        yield Sidebar()
        yield Container(id="content")
```

TCSS supports type selectors, ID selectors (`#id`), class selectors (`.class`), pseudo-classes (`:focus`, `:hover`, `:disabled`), and combinators. Properties include `dock`, `width`, `height`, `margin`, `padding`, `background`, `color`, `border`, `display`, `visibility`, `overflow`, and layout-specific properties like `grid-size-columns` and `grid-size-rows`.

The separation of styling from code is a strength — you can restyle widgets without changing Python code, and TCSS hot-reloads during development.

### Silvery's Flexbox Props

Silvery uses React props for styling, with Sterling semantic theme tokens:

```tsx
function App() {
  return (
    <Box flexDirection="row">
      <Box width={30} borderStyle="round" borderColor="$border-default">
        <Sidebar />
      </Box>
      <Box flexGrow={1} flexDirection="column">
        <Header />
        <Content />
      </Box>
    </Box>
  )
}
```

Layout is CSS flexbox via the Flexily engine — `flexDirection`, `flexGrow`, `flexShrink`, `flexWrap`, `gap`, `alignItems`, `justifyContent`, `padding`, `margin`, and `border` all work as they do in browser CSS.

Silvery does not have external stylesheet files. Styling is inline (props) or via theme tokens (`$fg-accent`, `$fg-muted`, `$border-default`). This is closer to React Native or Tailwind than traditional CSS.

**Trade-off:** TCSS gives you selector-based styling with hot-reload and separation of concerns. Silvery's inline props are more explicit and co-located with components but lack the cascading and selector power of TCSS.

## Layout

### Textual

Textual offers several layout systems:

- **Vertical** — stack widgets top-to-bottom (default)
- **Horizontal** — arrange widgets left-to-right
- **Grid** — CSS Grid-style rows and columns
- **Dock** — pin widgets to screen edges (top, bottom, left, right)

```python
class MyApp(App):
    CSS = """
    #sidebar { dock: left; width: 30; }
    #main { height: 1fr; }
    #footer { dock: bottom; height: 3; }
    """

    def compose(self):
        yield Sidebar(id="sidebar")
        yield Container(id="main")
        yield Footer(id="footer")
```

The `fr` (fraction) unit distributes remaining space proportionally, similar to CSS Grid. Dock pulls widgets to edges before remaining space is calculated.

### Silvery

Silvery uses CSS flexbox exclusively:

```tsx
<Box flexDirection="row" height="100%">
  <Box width={30}>
    <Sidebar />
  </Box>
  <Box flexGrow={1} flexDirection="column">
    <Box flexGrow={1}>
      <Content />
    </Box>
    <Box height={3}>
      <Footer />
    </Box>
  </Box>
</Box>
```

No grid layout, no dock. Everything is flexbox. This is limiting compared to Textual's layout variety, but flexbox handles most TUI layouts well — and if you know CSS flexbox from web development, there is nothing new to learn.

Silvery provides `useResponsiveBoxProps()` for first-paint viewport breakpoints and `useBoxRectDangerously()` to read committed container dimensions without prop threading (like `self.size` in Textual, container dimensions settle once layout runs).

## Widget Libraries

Both frameworks have substantial widget libraries.

### Textual Widgets

Textual ships dozens of built-in widgets. A representative sample:

| Widget                                | What                                            |
| ------------------------------------- | ----------------------------------------------- |
| `Button`                              | Clickable button with variants                  |
| `Input`                               | Single-line text input                          |
| `TextArea`                            | Multi-line text editor with syntax highlighting |
| `DataTable`                           | Sortable, scrollable data grid                  |
| `Tree`                                | Expandable tree view                            |
| `Select` / `SelectionList`            | Dropdown and multi-select                       |
| `Markdown` / `MarkdownViewer`         | Markdown rendering                              |
| `RichLog`                             | Scrollable log output with Rich formatting      |
| `Tabs` / `TabbedContent`              | Tabbed container                                |
| `Sparkline`                           | Inline data visualization                       |
| `ProgressBar` / `LoadingIndicator`    | Progress feedback                               |
| `Header` / `Footer`                   | App chrome                                      |
| `ListView` / `OptionList`             | Scrollable item lists                           |
| `DirectoryTree`                       | File browser                                    |
| `Switch` / `Checkbox` / `RadioButton` | Toggle controls                                 |
| `CommandPalette`                      | Built-in fuzzy command search (Ctrl+P)          |
| `Toast` / notifications               | Built-in `notify()` API                         |

### Silvery Components

Silvery ships a built-in component library:

| Component                 | What                                              |
| ------------------------- | ------------------------------------------------- |
| `TextInput`               | Single-line with readline (Ctrl+A/E/K/U, Alt+B/F) |
| `TextArea`                | Multi-line with word wrap, scroll, undo/redo      |
| `SelectList`              | Interactive list with j/k navigation              |
| `ListView`                | Virtualized scrolling for large datasets          |
| `Table`                   | Tabular data display                              |
| `TreeView`                | Expandable tree                                   |
| `Tabs`                    | Tabbed navigation                                 |
| `CommandPalette`          | Fuzzy command search (VS Code-style)              |
| `ModalDialog`             | Modal with focus trapping                         |
| `ToastContainer`          | Notification popups (with `useToast()`)           |
| `Spinner` / `ProgressBar` | Progress feedback                                 |
| `Image`                   | Kitty graphics / Sixel with auto-detect           |
| `SplitPane`               | Controlled resizable two-child pane               |
| `SplitView`               | Recursive binary-tree pane renderer               |
| `Console`                 | Composable console output                         |
| `Link`                    | OSC 8 clickable hyperlinks                        |

Textual's widget library is more mature, with some unique components (DataTable with sorting, Markdown viewer, DirectoryTree, Sparkline, RichLog). Both frameworks have a built-in command palette and toast/notification system. Silvery has built-in `Image`, `SplitPane`, and `SplitView` components, and all components integrate with the framework's focus system and input layering.

## Reactive State

### Textual

Textual uses reactive attributes — decorated properties that automatically trigger UI updates:

```python
class Counter(Widget):
    count = reactive(0)

    def watch_count(self, new_value: int) -> None:
        self.query_one("#display").update(str(new_value))

    def on_button_pressed(self, event: Button.Pressed) -> None:
        self.count += 1
```

The `reactive` descriptor + `watch_*` pattern is similar to Vue's watchers. State changes automatically invalidate the widget for re-rendering.

### Silvery

Silvery uses React's standard state model:

```tsx
import { useState } from "react"
import { Box, Button, Text } from "silvery"

function Counter() {
  const [count, setCount] = useState(0)
  return (
    <Box gap={1}>
      <Text>{count}</Text>
      <Button label="+1" onPress={() => setCount((c) => c + 1)} />
    </Box>
  )
}
```

React hooks (`useState`, `useReducer`, `useContext`, `useMemo`, `useCallback`) work as expected, and `createApp`/`useApp` from `silvery/runtime` provide shared app state without extra boilerplate (optional TEA slices in `@silvery/create` are planned, not yet released).

Both approaches work well. Textual's reactive attributes are more implicit (mutation triggers updates). React's hooks are more explicit (state updates go through setter functions).

## Testing

### Textual Pilot

Textual's `pilot` mode runs the app headlessly for testing:

```python
async def test_counter():
    app = CounterApp()
    async with app.run_test() as pilot:
        await pilot.press("up")
        assert app.query_one("#count").renderable == "1"
        await pilot.click("#reset")
        assert app.query_one("#count").renderable == "0"
```

You can press keys, click widgets by CSS selector, and assert widget state. The app runs with a simulated terminal.

### Silvery Testing

Silvery has two testing layers (install `vitest` to run `npx vitest run`, plus `@termless/xtermjs` and `@termless/test` for the Termless layer):

```tsx
// Fast: headless renderer with Playwright-style locators
import { createRenderer } from "silvery/test"

const render = createRenderer({ cols: 80, rows: 24 })
const app = render(<App />)
expect(app.text).toContain("Count: 0")
await app.press("ArrowUp")
expect(app.text).toContain("Count: 1")
```

```tsx
// Full: Termless — in-process terminal emulator across 12 backends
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

[Termless](https://termless.dev/guide/backends) runs a real terminal emulator in-process — `xterm.js`, `Ghostty`, `vt100`, `vt220`, `vterm.js`, `Alacritty`, `WezTerm`, `Peekaboo`, `vt100-rust`, `libvterm`, `Ghostty Native`, and `Kitty`. Matrix-test across real parsers to verify resolved RGB colors per cell, bold/italic/underline attributes, cursor position, and scrollback content — not just widget state. `SILVERY_STRICT=1` verifies incremental rendering matches fresh rendering on every frame.

## Terminal Protocol Support

Both frameworks support modern terminal protocols; the main differences are in image protocols, full 5-flag Kitty keyboard negotiation, and terminal query depth:

| Feature                 | Textual 8.2.8                                                                        | Silvery 0.34.0                                                  |
| ----------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| **True color**          | Yes                                                                                  | Yes                                                             |
| **256 color**           | Yes                                                                                  | Yes                                                             |
| **Color downsampling**  | Yes (automatic)                                                                      | Yes (via `@silvery/ansi`)                                       |
| **Mouse support**       | Yes (click, scroll, hover)                                                           | Yes (SGR protocol, DOM-style events, drag)                      |
| **Kitty keyboard**      | 3 flags (`\x1b[>25u`: disambiguate, all keys, associated text) on Linux/macOS driver | All 5 flags (disambiguate, events, alternate, all keys, text)   |
| **Key event types**     | Press                                                                                | Press, repeat, release                                          |
| **Synchronized output** | Yes (DEC mode 2026)                                                                  | Yes (DEC mode 2026)                                             |
| **Extended underlines** | Curly, dotted, dashed                                                                | Full ISO 8613-6 (single, double, curly, dotted, dashed + color) |
| **Clipboard**           | Built-in `App.copy_to_clipboard()` (OSC 52, works over SSH)                          | OSC 52 (`createOsc52Backend`, works over SSH)                   |
| **Hyperlinks**          | Dedicated `Link` widget                                                              | OSC 8 with `<Link>` component                                   |
| **Images**              | Not built-in (ecosystem libraries such as `textual-image`)                           | Core `<Image>`: Kitty graphics + Sixel with auto-detect         |
| **Window title**        | Yes                                                                                  | OSC 0/2                                                         |
| **Terminal queries**    | Limited                                                                              | DA1/DA2/DA3, XTVERSION, CPR, pixel dimensions                   |
| **Bracketed paste**     | Yes                                                                                  | Yes (`usePaste` hook)                                           |
| **Scroll regions**      | No                                                                                   | DECSTBM                                                         |
| **Cursor styles**       | Limited                                                                              | Full DECSCUSR (block, underline, bar, blinking)                 |

Silvery's core terminal protocol coverage goes further on full 5-flag Kitty keyboard (including repeat/release events), built-in Kitty/Sixel image rendering, scroll regions, and startup capability queries. Textual compensates with a mature web target — Textual Web can serve any Textual app in a browser, which is a different kind of cross-platform story.

## Performance

Python and TypeScript are both dynamically executed runtimes, so neither has Go or Rust-level native startup. In practice, terminal rendering is rarely the bottleneck — network I/O, file access, and computation dominate.

**Textual** uses asyncio and careful caching. Widget rendering is optimized with Rich's rendering pipeline, and `DataTable` supports virtual scrolling for large tables.

**Silvery** uses incremental rendering with per-node dirty tracking and cell-level buffer diffing. See [Silvery vs Ink → Performance](/guide/silvery-vs-ink#performance) for Silvery's measured benchmarks against Ink. We have not directly benchmarked against Textual (different language runtimes make apples-to-apples comparison difficult); in practice, both are built to handle interactive terminal apps smoothly.

## Web Target

**Textual Web** can serve any Textual app as a web application — users access it via a browser with no installation. This is a genuine differentiator for deployment scenarios (internal tools, dashboards, remote access):

```bash
textual serve myapp.py
```

**Silvery** has experimental Canvas 2D and DOM render targets. These are not production-ready yet. The architecture supports multi-target rendering because the layout and rendering pipeline is decoupled from terminal output.

## When to Choose What

Both are good tools. The right choice depends primarily on your language ecosystem.

### Choose Textual when:

- **Your project is in Python** — Textual integrates naturally with Python data science, web, and automation ecosystems
- **You want CSS-like styling** — separate stylesheet files with selectors, pseudo-classes, and hot-reload during development
- **Web deployment matters** — Textual Web serves TUI apps in the browser with no client installation
- **Rich widget library** — dozens of built-in widgets with consistent styling and behavior
- **Data-oriented apps** — DataTable, Sparkline, RichLog, and Rich formatting are well-suited for dashboards and data tools
- **Grid layout** — TCSS supports CSS Grid-style layouts alongside horizontal/vertical and dock

### Choose Silvery when:

- **Your project is in TypeScript/JavaScript** — React components, npm packages, TypeScript type safety
- **Complex interactive UIs** — kanban boards, text editors, multi-pane dashboards where React + flexbox fit naturally
- **React ecosystem** — hooks, context, component composition, Suspense, and the full React mental model
- **Terminal protocol depth** — full 5-flag Kitty keyboard, built-in Kitty/Sixel image rendering, terminal capability detection
- **Testing terminal output** — [Termless](https://termless.dev/guide/backends) verifies actual ANSI sequences and resolved colors across 12 real terminal backends, not just widget state
- **Input isolation** — `InputLayerProvider` with DOM-style bubbling and `stopPropagation` for modal dialogs and layered UIs
- **Dynamic scrollback** — inline mode with cell-level incremental rendering and scrollback graduation; fullscreen mode with app-managed history
