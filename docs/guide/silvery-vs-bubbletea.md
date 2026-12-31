# Silvery vs Bubble Tea

_External project claims last verified: 2026-12 against Bubble Tea `v2.4.2` (`charm.land/bubbletea/v2`, released Dec 29, 2026) and Lip Gloss `v2.1.2` (`charm.land/lipgloss/v2`, released Dec 29, 2026)._

[Bubble Tea](https://github.com/charmbracelet/bubbletea) (2020, [Charm](https://charm.sh)) is a Go framework for building terminal UIs using The Elm Architecture. Programs are defined by three methods: `Init`, `Update`, and `View`. The [Charm ecosystem](https://charm.sh) includes [Bubbles](https://github.com/charmbracelet/bubbles) (reusable components), [Lip Gloss](https://github.com/charmbracelet/lipgloss) (styling and joining), [Huh](https://github.com/charmbracelet/huh) (form building), and [Wish](https://github.com/charmbracelet/wish) (SSH server for TUI apps). Widely adopted, well-documented, and actively maintained — Bubble Tea v2 ships cell-based rendering, `tea.View`, SGR mouse, Kitty keyboard, and OSC 52 clipboard. Bubble Tea is the standard TUI framework for Go.

Silvery is a ground-up React-based terminal UI framework for TypeScript. It combines React's component model (`useState`/`useReducer` or `createApp` from `silvery/runtime`), CSS flexbox layout (via Flexily), and a cell-level incremental rendering pipeline. Newer, smaller community, with a broad built-in component and protocol layer.

Silvery grew out of building a complex terminal app where components needed layout-aware rendering, updates needed to stay fast on large trees, and scroll containers, mouse events, focus scopes, and terminal-emulator testing needed to work together. Three principles emerged: take the best from the web, stay true to the terminal, and raise the bar for developer ergonomics, architecture composability, and performance.

## Highlights

The biggest differences at a glance:

- **CSS flexbox layout** — components auto-size with `flexGrow`, wrapping, `gap`, and alignment via Flexily. Bubble Tea core has no CSS flexbox engine; you compose regions with Lip Gloss (`JoinHorizontal`, `JoinVertical`, `Place`, `Align`) and pass widths/heights down through model state.
- **Responsive hooks** — `useResponsiveBoxProps()` resolves viewport breakpoints on first paint and `useBoxRectDangerously()` reads committed container rects without threading sizes through props (first render sees `0×0` before layout commits). Bubble Tea v2's `View()` returns a `tea.View` struct, with layout sizes passed down through model state.
- **React component model** — hooks, context, Suspense, third-party React libraries all work. Bubble Tea uses Go structs with explicit message routing.
- **Built-in components** — `ListView`, `Table`, `CommandPalette`, `TreeView`, `ToastContainer`, `Tabs`, `SplitView`, `ModalDialog`, `Image`, `TextArea`, and more. Bubbles provides ~12 core components.
- **Incremental rendering** — cell-level dirty tracking skips unchanged subtrees. Bubble Tea v2's cell-based renderer diffs at the cell level too, after running `View()` for the model tree.
- **DOM-style mouse events** — `onClick`, `onWheel`, `onMouseDown` with hit testing and drag support. Bubble Tea v2 has SGR mouse with typed messages (`MouseClickMsg`, `MouseReleaseMsg`, etc.) routed through `Update`.
- **84 color schemes with semantic tokens** — Sterling tokens (`$fg-accent`, `$fg-muted`, `$border-default`) with auto-detection. Lip Gloss provides chainable style functions with automatic color downsampling.
- **Multi-backend test matrix** — [Termless](https://termless.dev/guide/backends) runs tests across 12 terminal backends (`xterm.js`, `Ghostty`, `vt100`, `vt220`, `vterm.js`, `Alacritty`, `WezTerm`, `Peekaboo`, `vt100-rust`, `libvterm`, `Ghostty Native`, and `Kitty`). Bubble Tea supports direct pure `Update` testing plus `teatest` integration and golden-file checks.
- **Dynamic scrollback** — items graduate to terminal history; inline/fullscreen hybrid modes. Bubble Tea v2 supports inline mode and per-view `AltScreen`, without automatic scrollback graduation.

**Where Bubble Tea is stronger:**

- **Compiled Go** — single static binary, fast native startup, no external runtime dependency. Ideal for distributing CLI tools. Silvery requires Node.js 24+ or Bun 1.0+.
- **TEA is native** — The Elm Architecture is Bubble Tea's core, not an optional layer. Every program is a pure `(Msg, Model) → (Model, Cmd)` function. Silvery is React-based (`useState`/`useReducer` or `createApp` today; optional TEA slices in `@silvery/create` are planned, not yet released).
- **Community** — the Charm ecosystem (Bubble Tea, Bubbles, Lip Gloss, Huh, Wish, Log) is cohesive, well-documented, and widely adopted across Go CLIs. Silvery is newer with a smaller community.
- **No React overhead** — Bubble Tea has no reconciler, no virtual tree, no hooks lifecycle. The update loop is a simple Go function. For simple TUIs, this directness is an advantage.
- **Go ecosystem** — any Go library works alongside Bubble Tea. Strong concurrency primitives (goroutines, channels) are built into the language.

**What's the same:** both support Kitty keyboard protocol (Bubble Tea requests basic key disambiguation and event types by default), SGR mouse protocol, OSC 52 clipboard, bracketed paste, alternate screen, synchronized output (DEC 2026), built-in terminal image protocols (Kitty graphics / Sixel), and cell-based rendering. Both are pure implementations with no C/native code required in their respective languages.

## Feature Matrix

Bubble Tea first, Silvery second. Features marked "core" are built into the framework; "ecosystem" means available via official packages.

### Layout & Rendering

| Feature                      | Bubble Tea v2                                                                                                         | Silvery 0.34.0                                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Layout engine**            | No CSS flexbox engine in core — compose and align with Lip Gloss (`JoinHorizontal`, `JoinVertical`, `Place`, `Align`) | CSS flexbox (Flexily) — `flexGrow`, wrap, `gap`, padding, margin, alignment                                                         |
| **Responsive layout**        | Manual: pass `SetWidth`/`SetHeight` to child models, recalculate on `WindowSizeMsg`                                   | `useResponsiveBoxProps()` for viewport breakpoints; `useBoxRectDangerously()` for container rects (commits after first layout pass) |
| **Rendering approach**       | Cell-based renderer (v2): `View()` returns `tea.View` struct, framework diffs cells                                   | Cell-level buffer with style stacking, 7 dirty flags/node, incremental skip                                                         |
| **Incremental rendering**    | Runs `View()` on updates, then cell-diffs the output                                                                  | Per-node dirty tracking — unchanged subtrees skip render + diff                                                                     |
| **Scrollable containers**    | Viewport bubble (explicit sizing, scroll offset management)                                                           | `overflow="scroll"` + `scrollTo` — core framework, handles clipping                                                                 |
| **Sticky headers**           | Not in core                                                                                                           | `position="sticky"` in scroll containers                                                                                            |
| **Dynamic scrollback**       | Not in core — v2 supports inline mode, without automatic scrollback graduation                                        | Items graduate to terminal history; Cmd+F works on graduated content                                                                |
| **Inline/fullscreen hybrid** | v2 supports inline, full-window, or a mix; `View.AltScreen` is a per-view setting                                     | Inline mode with cell-level incremental rendering; fullscreen with scrollback graduation                                            |
| **Render targets**           | Terminal only                                                                                                         | Terminal, Canvas 2D, DOM (experimental)                                                                                             |

### Interaction

| Feature                   | Bubble Tea v2                                                                                               | Silvery 0.34.0                                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Mouse support**         | SGR mouse — typed `MouseClickMsg`, `MouseReleaseMsg`, `MouseMotionMsg`, `MouseWheelMsg` through `Update`    | SGR mouse with DOM-style events: `onClick`, `onWheel`, `onMouseDown`, hit testing, drag |
| **Input handling**        | All messages go through single `Update` function                                                            | DOM-style bubbling, modal isolation, `stopPropagation`, input layers                    |
| **Focus system**          | Manual — manage focused component in model state                                                            | Tree-based: `focusScope`, spatial nav (arrow keys), click-to-focus, `useFocusWithin`    |
| **Text selection + find** | Not in core                                                                                                 | Mouse drag, `Ctrl+F` search, `Esc,v` keyboard selection                                 |
| **Command system**        | Not in core                                                                                                 | Named commands, context-aware keys, `parseHotkey("⌘K")`                                 |
| **Clipboard**             | OSC 52 (v2)                                                                                                 | OSC 52 via `createOsc52Backend` (pluggable `ClipboardBackend`)                          |
| **Image rendering**       | Core: built-in image protocol support with terminal detection (`WithImageProtocol`, Kitty graphics + Sixel) | Core: `<Image>` — Kitty graphics + Sixel + text fallback                                |

### Components & Framework

| Feature                 | Bubble Tea v2                                                                                                               | Silvery 0.34.0                                                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Built-in components** | Bubbles: ~12 (spinner, textinput, textarea, viewport, table, list, filepicker, paginator, progress, help, timer, stopwatch) | Built-in core (`ListView`, `Table`, `CommandPalette`, `TreeView`, `ToastContainer`, `Tabs`, `SplitView`, `ModalDialog`, `Image`, `TextArea`, ...) |
| **Forms**               | [Huh](https://github.com/charmbracelet/huh) — form builder with groups, validation, accessibility                           | Built-in form components (`TextInput`, `SelectList`, `Checkbox`, `Form`, etc.)                                                                    |
| **Theme system**        | Lip Gloss: chainable style functions, auto color downsampling (truecolor → 256 → 16)                                        | 84 color schemes, Sterling semantic tokens (`$fg-accent`, `$fg-muted`), auto-detect terminal scheme                                               |
| **State model**         | TEA in core — every program is `Init`/`Update`/`View`                                                                       | React hooks + `createApp`/`useApp` in `silvery/runtime` (optional TEA slices in `@silvery/create` are planned, not yet released)                  |
| **Composition**         | Embed models in parent, forward messages manually                                                                           | React JSX nesting                                                                                                                                 |
| **SSH server**          | [Wish](https://github.com/charmbracelet/wish) — serve TUI apps over SSH                                                     | None                                                                                                                                              |
| **Animation**           | `tea.Tick` commands for timer-based animation                                                                               | `useAnimation` + easing functions + `useAnimatedTransition`                                                                                       |
| **Resource cleanup**    | `tea.Quit` command                                                                                                          | `using` / Disposable — automatic teardown                                                                                                         |

### Testing

| Feature                        | Bubble Tea v2                                                                            | Silvery 0.34.0                                                                                                                                                                                                                                                                                              |
| ------------------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Test library**               | Direct `Update` testing + `teatest` (send messages, assert model state, golden files)    | `silvery/test` with `createRenderer()`, Playwright-style locators, `press()`, buffer assertions                                                                                                                                                                                                             |
| **Pure function testing**      | Direct: call `Update(msg, model)` and assert returned model + cmd                        | Pure helper/reducer unit tests alongside component tests                                                                                                                                                                                                                                                    |
| **Headless rendering**         | Core options `tea.WithoutRenderer()`, `tea.WithInput(r)`, `tea.WithOutput(w)`; `teatest` | `createTerm({ cols, rows })` and `createRenderer()` — no terminal needed                                                                                                                                                                                                                                    |
| **Terminal emulator in tests** | Not in core                                                                              | `createTermless()` via [Termless](https://termless.dev/guide/backends) (install `@termless/xtermjs`, plus `@termless/test` for Vitest matchers) — 12 backends: `xterm.js`, `Ghostty`, `vt100`, `vt220`, `vterm.js`, `Alacritty`, `WezTerm`, `Peekaboo`, `vt100-rust`, `libvterm`, `Ghostty Native`, `Kitty` |
| **Render invariant checks**    | Not in core                                                                              | `SILVERY_STRICT=1` verifies incremental = fresh on every frame                                                                                                                                                                                                                                              |
| **Visual snapshots**           | Golden file comparison (rendered output)                                                 | `bufferToHTML()`, Playwright capture, `.tape` recordings → animated GIF, PNG, SVG                                                                                                                                                                                                                           |

### Performance & Distribution

| Aspect                       | Bubble Tea v2                                                     | Silvery 0.34.0                                                                                              |
| ---------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Language**                 | Compiled Go                                                       | TypeScript (Node.js 24+ or Bun 1.0+)                                                                        |
| **Startup time**             | Compiled native binary (no JS runtime init)                       | Includes Node.js/Bun runtime initialization (not directly benchmarked against Bubble Tea here)              |
| **Distribution**             | Single static binary — `go build`, cross-compile, no dependencies | Requires Node.js/Bun runtime; bundle with `bun build` or ship as npm package                                |
| **Interactive update model** | Compiled Go, runs `View()` then cell-diffs                        | Cell-level dirty tracking skips unchanged subtrees; cell-level output diff (no direct Bubble Tea benchmark) |
| **Output efficiency**        | Cell-based diff (v2)                                              | Cell-level buffer diff + relative cursor addressing                                                         |
| **Memory**                   | Go GC with low pause times                                        | Normal JS GC; graduated scrollback frees React tree                                                         |
| **Native dependencies**      | None (compiled Go)                                                | None (pure TypeScript)                                                                                      |
| **Type safety**              | Go's type system (interfaces, generics since 1.18)                | TypeScript strict mode (generics, discriminated unions, branded types)                                      |

## Key Differences Explained

### Layout

This is the most significant architectural difference.

**Bubble Tea core has no CSS flexbox layout engine.** You build layouts by styling and joining regions with [Lip Gloss](https://github.com/charmbracelet/lipgloss):

```go
// Bubble Tea + Lip Gloss: compose regions with explicit dimensions
left := lipgloss.NewStyle().Width(30).Render(sidebar.View())
right := lipgloss.NewStyle().Width(50).Render(content.View())
layout := lipgloss.JoinHorizontal(lipgloss.Top, left, right)
```

Lip Gloss provides alignment (`Align`) and placement (`Place`) within explicit widths and heights, but there is no automatic `flexGrow`, `flexWrap`, or `gap` across a layout tree — you calculate widths and heights yourself, pass them down to child models with `SetWidth`/`SetHeight`, and recalculate on terminal resize.

**Silvery has CSS flexbox** via the Flexily layout engine:

```tsx
// Silvery: CSS flexbox layout
<Box flexDirection="row" gap={1}>
  <Box width={30}>
    <Sidebar />
  </Box>
  <Box flexGrow={1}>
    <Content />
  </Box>
</Box>
```

Components can use `useResponsiveBoxProps()` for viewport breakpoints or read their committed container dimensions via `useBoxRectDangerously()`. The layout engine handles `flexGrow`, `flexShrink`, wrapping, padding, margin, borders, `gap`, and alignment automatically.

For simple UIs (a list, a form, a spinner), this difference barely matters. For complex UIs (multi-pane dashboards, kanban boards, text editors with sidebars), it's substantial.

### State Architecture: Pure TEA vs React

Bubble Tea is The Elm Architecture all the way down. Every program is a `Model` struct with `Init`, `Update`, and `View` methods. Composition means embedding models and forwarding messages:

```go
// Bubble Tea: pure TEA
type Model struct {
    spinner  spinner.Model
    list     list.Model
    quitting bool
}

func (m Model) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
    switch msg := msg.(type) {
    case tea.KeyPressMsg:
        if msg.String() == "q" {
            m.quitting = true
            return m, tea.Quit
        }
    }
    var cmd tea.Cmd
    m.list, cmd = m.list.Update(msg)
    return m, cmd
}

func (m Model) View() tea.View {
    return tea.NewView(m.list.View())
}
```

Silvery uses React for the component tree and rendering — standard React hooks (`useState`, `useReducer`) or `createApp`/`useApp` from `silvery/runtime` for shared app state (optional TEA slices in `@silvery/create` are planned, not yet released):

```tsx
// Silvery: React components with standard state
function App() {
  const [items] = useState(loadItems)

  return (
    <Box flexDirection="column">
      <SelectList items={items} />
    </Box>
  )
}
```

The practical difference: in Bubble Tea, you manage all state transitions and message routing explicitly in `Update` — which makes every transition a pure Go function you can unit-test directly. In Silvery, React handles the component tree, reconciliation, and rendering, and you bring whichever React state pattern fits your app.

### Composition

Bubble Tea composes models by embedding them in parent models and manually routing messages. This is explicit but can become verbose with deeply nested UIs:

```go
// Bubble Tea: manual message routing
func (m Model) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
    var cmds []tea.Cmd

    // Route to each child
    m.header, cmd = m.header.Update(msg)
    cmds = append(cmds, cmd)
    m.sidebar, cmd = m.sidebar.Update(msg)
    cmds = append(cmds, cmd)
    m.content, cmd = m.content.Update(msg)
    cmds = append(cmds, cmd)

    return m, tea.Batch(cmds...)
}
```

Silvery uses React's component tree — composition is JSX nesting:

```tsx
// Silvery: React composition
function App() {
  return (
    <Box flexDirection="row">
      <Sidebar />
      <Box flexDirection="column" flexGrow={1}>
        <Header />
        <Content />
      </Box>
    </Box>
  )
}
```

### Styling

**Lip Gloss** provides chainable style functions:

```go
style := lipgloss.NewStyle().
    Bold(true).
    Foreground(lipgloss.Color("205")).
    Background(lipgloss.Color("236")).
    Padding(0, 1)

rendered := style.Render("Hello")
```

Lip Gloss v2 integrates with Bubble Tea for automatic color downsampling — truecolor styles degrade gracefully on 256-color or 16-color terminals.

**Silvery** uses Sterling semantic theme tokens with 84 color schemes:

```tsx
<Text color="$fg-accent">Important</Text>
<Text color="$fg-muted">Secondary</Text>
<Box borderStyle="round" borderColor="$border-default">
  <Text>Framed content</Text>
</Box>
```

Silvery auto-detects the terminal's color scheme and selects an appropriate palette. Both approaches work well; Lip Gloss gives explicit per-style control, while Silvery focuses on semantic consistency across terminals.

### Testing

**Bubble Tea** supports both direct unit testing of `Update(msg, model)` (asserting the returned model state and commands) and integration testing with `teatest`:

```go
func TestApp(t *testing.T) {
    m := NewModel()
    tm := teatest.NewTestModel(t, m,
        teatest.WithInitialTermSize(80, 24),
    )

    tm.Send(tea.KeyPressMsg{Runes: []rune("j")})
    out := tm.FinalOutput(t)
    teatest.RequireEqualOutput(t, out) // golden file comparison
}
```

**Silvery** has two testing layers (install `vitest` to run `npx vitest run`, plus `@termless/xtermjs` and `@termless/test` for the Termless layer):

```tsx
// Fast: headless renderer with auto-locators
import { createRenderer } from "silvery/test"

const render = createRenderer({ cols: 80, rows: 24 })
const app = render(<App />)
expect(app.text).toContain("Hello")
await app.press("j")
expect(app.getByRole("listitem", { selected: true })).toHaveTextContent("Item 2")
```

```tsx
// Full: terminal emulator (Termless) for ANSI verification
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

Pure `Update` testing in Bubble Tea is strong for verifying state transitions and commands, and `teatest` golden files catch rendered output regressions. Termless adds a separate verification layer — running a real terminal emulator in-process to verify ANSI escape sequences, resolved RGB colors per cell, attributes, cursor position, and scrollback content.

## Performance

Bubble Tea compiles to a native Go binary with fast startup and low-pause GC. On updates, `View()` returns a `tea.View` struct and Bubble Tea v2's cell-based renderer diffs output at the cell level.

Silvery runs on a JavaScript runtime (Node.js 24+ or Bun 1.0+), so startup includes JS runtime initialization. Once running, Silvery's 5-phase pipeline (`reconciliation → measure → layout → content → diff & output`) uses per-node dirty flags to skip unchanged subtrees and diff only changed cells.

We have not directly benchmarked Silvery against Bubble Tea (different runtimes and ecosystems). **For short-lived CLIs that start, do one thing, and exit**, Go's compiled-binary startup is a real advantage. **For long-running interactive TUIs**, startup time fades out and layout/update ergonomics matter more.

## Ecosystem

The [Charm ecosystem](https://charm.sh) is cohesive and well-designed:

| Package                                                  | What                                                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Bubble Tea](https://github.com/charmbracelet/bubbletea) | Core framework                                                                                                            |
| [Bubbles](https://github.com/charmbracelet/bubbles)      | Components (spinner, textinput, textarea, viewport, table, list, filepicker, paginator, progress, help, timer, stopwatch) |
| [Lip Gloss](https://github.com/charmbracelet/lipgloss)   | Styling and layout composition                                                                                            |
| [Huh](https://github.com/charmbracelet/huh)              | Forms and prompts                                                                                                         |
| [Wish](https://github.com/charmbracelet/wish)            | SSH server for TUI apps                                                                                                   |
| [Log](https://github.com/charmbracelet/log)              | Styled logging                                                                                                            |

Silvery ships most features from a single npm package (`silvery`) with subpaths, plus a small set of companion packages:

| Package / Subpath                                                            | What                                                                       |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `silvery`                                                                    | Core renderer, Flexily layout, built-in components                         |
| `silvery/runtime`                                                            | `run()`, `createApp()`, `useApp()`, `useInput()`, `useExit()`              |
| `silvery/test`                                                               | Testing (`createRenderer()` headless + `createTermless()` emulator bridge) |
| `silvery/theme`                                                              | 84 color schemes, Sterling semantic tokens, terminal theme detection       |
| `silvery/ink` & `silvery/chalk`                                              | Ink 7.0 & Chalk compatibility subpaths                                     |
| `@silvery/ansi`, `@silvery/syntax`, `@silvery/commander`, `@silvery/signals` | Supporting packages (installed as dependencies of `silvery`)               |

_(Optional TEA slices and plugin composition in `@silvery/create` are planned and not yet released.)_

Bubble Tea benefits from the broader Go ecosystem — any Go library works alongside it. Silvery benefits from the React/npm ecosystem — any React pattern (hooks, context, Suspense) works inside it.

## When to Choose What

Both are strong tools. The right choice depends on what you're building and in which language.

### Choose Bubble Tea when:

- **Your project is in Go** — Bubble Tea is the standard TUI framework for Go, and mixing languages adds complexity
- **You want a single binary** — Go compiles to a static binary with no runtime dependencies, ideal for distributing CLI tools (`brew install`, `go install`, download from GitHub releases)
- **You prefer pure TEA** — if you want The Elm Architecture without React's abstraction layer, Bubble Tea is TEA in its most direct form. Every program is a testable `(Msg, Model) → (Model, Cmd)` function
- **Simple-to-medium complexity UIs** — for CLIs, dashboards, and tools where explicit Lip Gloss sizing is manageable, Bubble Tea's direct approach works well
- **Fast startup matters** — compiled Go binaries avoid JavaScript runtime startup overhead on short-lived commands
- **SSH-served TUIs** — [Wish](https://github.com/charmbracelet/wish) lets you serve Bubble Tea apps over SSH with no client-side installation

### Choose Silvery when:

- **Your project is in TypeScript/JavaScript** — using a Go framework from a Node.js project means running a subprocess or rewriting in Go
- **Complex layouts** — CSS flexbox handles multi-pane, responsive UIs that would require substantial manual size threading in Bubble Tea
- **React ecosystem** — hooks, context, component composition, third-party React libraries all work directly
- **Rich built-in components** — `ListView`, `TextArea`, `Table`, `CommandPalette`, `ModalDialog` without assembling individual packages
- **Mouse interaction** — DOM-style event handling (`onClick`, `onWheel`, drag) with hit testing
- **Terminal protocol depth** — extended underlines, OSC sequences, terminal capability detection via [terminfo.dev](https://terminfo.dev)
- **Testing terminal output** — [Termless](https://termless.dev/guide/backends) gives you a real terminal emulator in-process across 12 backends for verifying ANSI output, not just string snapshots
- **Inline/fullscreen hybrid** — inline mode with cell-level incremental rendering, or fullscreen with scrollback graduation
