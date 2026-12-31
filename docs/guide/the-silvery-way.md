# The Silvery Way

_How to build the shiniest Silvery apps_

Silver tarnishes when you don't take care of it. So does your code. These are the principles that keep Silvery apps **shiny** (best practices) — and the anti-patterns that let them go **tarnished** (common pitfalls).

Each principle is something people get wrong. If you're coming from Ink, Blessed, or raw ANSI — we've all been there. These patterns are natural starting points, but Silvery gives you better tools. If you're already doing the shiny thing, skip ahead.

## Three foundations

The ten principles below all flow from three broader convictions:

1. **Take the best from the web.** Flexbox, scroll containers, DOM-style events, focus scopes, Playwright-style testing, design tokens — thirty years of web UI produced ideas worth keeping. If you'd reach for it on the web, reach for it in Silvery.

2. **Stay true to the terminal.** Cells, screens, buffers, ANSI, scrollback. The terminal is the medium, and Silvery embraces it. When a feature maps onto a terminal protocol — Kitty keyboard, OSC 52 clipboard, DEC mode 2026 — we expose it honestly, not as a polyfill.

3. **Raise the bar.** For developer ergonomics, architecture composability, and performance. The ten principles below are what this looks like in practice — each one exists because a shiny path is worth building and maintaining.

## 1. Use the Built-in Components

Silvery ships a built-in component library — all available from `import { ... } from "silvery"`. They handle keyboard navigation, theming, mouse support, kill ring, word movement, scroll indicators, and dozens of edge cases you haven't thought of yet. When you reimplement them, you lose all of that.

::: tip ✨ Shiny

```tsx
<SelectList items={items} onSelect={handleSelect} />
<TextInput value={query} onChange={setQuery} />
<ListView items={data} renderItem={renderRow} nav />
<ModalDialog title="Confirm" onClose={close}>Are you sure?</ModalDialog>
<Spinner label="Loading..." />
<ProgressBar value={0.7} />
<Tabs items={tabs} selected={activeTab} onSelect={setActiveTab} />
<CommandPalette commands={commands} />
```

All themed. All mouse-aware. All keyboard-navigable out of the box — saving you time and bugs.
:::

::: danger 🩶 Tarnished

```tsx
// Manual cursor tracking — loses j/k wrapping, mouse, scroll, selection theming
const [cursor, setCursor] = useState(0)
useInput((input) => {
  if (input === "j") setCursor((c) => Math.min(c + 1, items.length - 1))
  if (input === "k") setCursor((c) => Math.max(c - 1, 0))
})

// Manual text handling — no Ctrl+A/E/K/U/W, no Alt+B/F, no kill ring, no clipboard
useInput((input, key) => {
  if (key.backspace) setText((t) => t.slice(0, -1))
  else if (!key.ctrl) setText((t) => t + input)
})
```

You'll spend a week reimplementing what [`SelectList`](/guide/components#selectlist) and [`TextInput`](/guide/components#textinput) give you in one line.
:::

→ [Components guide](/guide/components) · [Components & hooks reference](/reference/components-hooks)

## 2. Think in Flexbox

Silvery uses CSS flexbox via [Flexily](/guide/layout-engine) — same mental model as web development. Let the layout engine compute positions and sizes. For responsive layout, reach for [`useResponsiveBoxProps`](/api/use-responsive-box-props) (declarative, no measurement reads). When you genuinely need a component's measured size, [`useBoxRectDangerously()`](/api/use-box-rect) returns the deferred (committed) rect — invariant across every convergence pass within one event batch, so layout decisions can't form feedback loops.

::: tip ✨ Shiny

```tsx
// Fill remaining space
<Box flexGrow={1}><Text>I expand</Text></Box>

// Spacing with gap, not margins on every child
<Box flexDirection="column" gap={1}>
  <Header />
  <Content />
  <Footer />
</Box>

// Responsive layout — declarative, no measurement reads.
function AppShell({ sidebar, main }) {
  const layout = useResponsiveBoxProps({
    default: { flexDirection: "column" },
    md: { flexDirection: "row" },
  })
  return <Box {...layout}><Sidebar />{main}</Box>
}

// Measured-rect decisions — when the parent's measured size is the input.
function Panel() {
  const { width } = useBoxRectDangerously()           // committed rect, batch-invariant
  return width < 40 ? <Compact /> : <Full />
}
```

`flexGrow` fills space. `padding`/`paddingX` for internal spacing. `gap` between children. `justifyContent="flex-end"` pins to bottom. `useResponsiveBoxProps` for global-viewport responsive layout. `useBoxRectDangerously()` when the decision depends on the parent's measured size.
:::

::: tip ⚠ Reading layout on mount

The reactive layout hooks (`useBoxRectDangerously`, `useScrollRect`, `useScreenRect`) return the COMMITTED rect — the value as of the most recent event-batch commit. On the very first render the rect is `{ x: 0, y: 0, width: 0, height: 0 }`; the measured value arrives one batch later. For layout decisions that need to be correct on the first paint, prefer `useResponsiveBoxProps` — it reads the global viewport directly, no layout-pass dependency.

For framework primitives that must publish positioned terminal escapes on the same frame the host node lays out (e.g. `Image` writing Kitty graphics escapes), read `node.boxRect` from `useAgNode()` inside a `useLayoutEffect`. That's the in-flight value, written every layout pass. This is recommended only for leaf primitives in silvery itself, not application code.
:::

::: danger 🩶 Tarnished

```tsx
// Manual arithmetic — breaks on resize, breaks with padding, breaks with borders
<Box width={terminalWidth - sidebarWidth - 2}>

// Fake padding with spaces
<Text>{"  "}Hello{"  "}</Text>

// Prop-drilling dimensions through 5 components
<Layout width={w}>
  <Sidebar width={Math.floor(w * 0.3)}>
    <Panel width={Math.floor(w * 0.3) - 2}>
```

If you're doing arithmetic with widths, you're fighting the layout engine instead of using it.
:::

→ [Layout engine](/guide/layout-engine) · [Responsive layout](/guide/responsive-layout) · [useBoxRectDangerously](/api/use-box-rect) · [useResponsiveBoxProps](/api/use-responsive-box-props) · [Box](/api/box) · [Layout examples](/examples/layout)

## 3. Let the Framework Scroll

`overflow="scroll"` measures children, determines visibility, renders only what fits, responds to wheel input, and shows scroll indicators. It handles variable heights. Supplying `onWheel` replaces the default kinetic scroll owner for specialized or virtualized surfaces.

::: tip ✨ Shiny

```tsx
// Automatic scrolling — just tell it what to keep visible
<Box overflow="scroll" scrollTo={selectedIndex} height={20}>
  {items.map((item, i) => <Row key={i} item={item} />)}
</Box>

// Finished content — chat, logs, agent output — written once, above the live view
<Static items={messages}>{(message) => <MessageLine message={message} />}</Static>

// Clip without scroll indicators
<Box overflow="hidden">
  <Text>{longContent}</Text>
</Box>
```

:::

::: danger 🩶 Tarnished

```tsx
// Manual slicing — wrong heights, no indicators, no variable-height items
const visible = items.slice(scrollOffset, scrollOffset + pageSize)
// ... 40 lines of offset tracking, boundary clamping, page-up/page-down ...
{
  scrollOffset > 0 && <Text color="gray">▲ {scrollOffset} more</Text>
}
```

Manual scroll offset tracking is a common source of off-by-one bugs in terminal apps. Let the framework handle it.
:::

→ [Scrolling guide](/guide/scrolling) · [Scroll regions reference](/reference/scroll-regions) · [Scrollback examples](/examples/scrollback)

## 4. Focus Control

[`silvery`](/reference/packages) provides tree-based focus with spatial navigation. Focus determines which component receives input. Without focus management, overlapping key handlers create chaos — a modal opens but the background still handles keys.

::: tip ✨ Shiny

```tsx
// Calling useFocus() registers this component in the focus tree
function SearchBox() {
  const { isFocused } = useFocus() // isFocused can be used for styling
  return <TextInput value={query} onChange={setQuery} />
}

// Input layer stack — modals automatically consume input
;<ModalDialog title="Delete?" onClose={close}>
  {/* No guards needed — background input is automatically blocked */}
  <Text>This cannot be undone.</Text>
</ModalDialog>

// Programmatic focus navigation
focusNext() // Tab-like cycling
focusPrev() // Shift-Tab
setFocus(id) // Jump to specific component
```

:::

::: danger 🩶 Tarnished

```tsx
// Guard clauses in every handler — easy to forget one
useInput((input) => {
  if (isDialogOpen) return  // Forgot this? Background responds to keys
  if (isSearching) return   // Another guard
  if (isPanelOpen) return   // And another
  // actual logic buried under guards
})

// Manual focus boolean threaded through props
<Sidebar isFocused={activePanel === "sidebar"} />
<Content isFocused={activePanel === "content"} />
```

If you're writing `if (isDialogOpen) return` in your input handlers, you don't have focus management — you have guard clauses pretending to be focus management.
:::

→ [Focus hooks](/api/use-focus) · [Input features](/reference/input-features)

## 5. Command System <Badge type="info" text="@silvery/create" />

Named, serializable, introspectable actions. Commands make your app automatable (AI agents invoke commands by name), testable (fire commands in tests), and discoverable ([`CommandPalette`](/guide/components#pre-styled-components) lists them all).

> Part of [`@silvery/create`](https://www.npmjs.com/package/@silvery/create) — the optional app architecture layer. `@silvery/create` is under active development; the command system API is evolving.

::: tip ✨ Shiny

```tsx
// Declare commands with metadata
const app = withCommands({
  "file.save": { label: "Save File", handler: save },
  "file.open": { label: "Open File", handler: open },
  "view.toggle-sidebar": { label: "Toggle Sidebar", handler: toggleSidebar },
})

// Keybindings reference command names
withKeybindings({
  "ctrl+s": "file.save",
  "ctrl+o": "file.open",
  "ctrl+b": "view.toggle-sidebar",
})

// AI agent can invoke by name
agent.executeCommand("file.save")

// All commands discoverable via palette
<CommandPalette commands={commands} />
```

:::

::: danger 🩶 Tarnished

```tsx
// Anonymous handlers — can't list, can't replay, can't automate
useInput((input, key) => {
  if (key.ctrl && input === "s") save()
  if (key.ctrl && input === "o") open()
  if (key.ctrl && input === "b") toggleSidebar()
})
// AI agent forced to simulate keypresses
// No way to list available actions
// No command palette possible
```

Keybindings are a UI detail. Commands are the API. Build on commands; bind keys to them.
:::

→ [Event handling](/guide/event-handling)

## 6. Style using Design Tokens

Components express semantic intent — color, hierarchy, state — via **tokens and presets**. The token system decides the concrete rendering details: which hex value, which SGR attributes, which tier-appropriate fallback. Components never reach for raw rendering primitives (hex colors, ANSI escapes, or SGR modifiers like `dim` / `bold` / `italic` / `underline`).

[`silvery/theme`](/reference/packages) auto-detects your terminal's palette via OSC queries — no configuration needed. [Sterling](/reference/sterling) — silvery's canonical design system — derives nested roles + flat tokens (`$fg-accent`, `$fg-muted`, `$bg-surface-*`, `$border-focus`, …) plus typography presets that adapt to every terminal theme. 84 color schemes (Catppuccin, Nord, Dracula, Tokyo Night, Solarized, …) work automatically.

### Why not SGR in components

Terminal SGR codes (`bold`, `dim`, `italic`, `underline`, `inverse`, `strikethrough`) have **uneven support** across emulators — `dim` does alpha-blending on some, intensity-reduction on others, nothing on older terminals. `bold` sometimes brightens color, sometimes only affects font weight. Writing these in components guarantees inconsistent results.

Tokens avoid this. At truecolor, `$fg-muted` resolves to a specific pre-dimmed hex — deterministic on any terminal. At ANSI 16 where we can't express intermediate intensities, the renderer emits SGR 2 as a necessary concession. Components never make that choice; derivation does.

::: tip ✨ Shiny

```tsx
// Semantic tokens — adapt to any theme automatically
<Text color="$fg-accent">Selected item</Text>
<Text color="$fg-success">✓ Saved</Text>
<Text color="$fg-error">✗ Failed</Text>
<Text color="$fg-muted">Last modified 2h ago</Text>
<Box borderColor="$border-default" borderStyle="round" />

// Typography presets — semantic intent, not manual attrs
<H1>Page title</H1>         // $fg-accent + bold (composed by preset)
<Strong>urgent</Strong>      // bold
<Em>aside</Em>               // italic
<Small>fine print</Small>    // pre-dimmed $fg-muted at truecolor
<Link href="https://example.com">clickable</Link> // $fg-link + brightened, underlined hover affordance

// Status indicators: shape + color (colorblind-safe)
<Text color="$fg-success">✓</Text>   // done
<Text color="$fg-muted">○</Text>     // pending
<Text color="$fg-error">✗</Text>     // failed
```

:::

### Interactive treatments are semantic too

Use the shared interaction language instead of assembling hover colors at the call site:

```tsx
const interaction = useInteractionTreatment("control", "surfaceHover")

<Box
  backgroundColor={interaction.treatment.backgroundColor}
  onMouseEnter={interaction.onMouseEnter}
  onMouseLeave={interaction.onMouseLeave}
>
  Open
</Box>
```

Roles own reveal policy: content links reveal their destination on Cmd/Super-hover, controls reveal on plain hover, and regions reveal on plain hover with a structural gutter cue. `<Link href>` and action-only `<Link onClick>` derive the first two roles automatically, while both gain `$fg-link-hover` plus an underline on plain hover. An explicit `underline` choice wins. Use `<DecoratedRegion interactionSurface="surfaceHover">` for a self-contained regional treatment, or pass `interactionTreatment` when a parent owns the hover state.

Named surfaces are the normal path. Exported recipe factories such as `actionFill()`, `textPair()`, `cardOutline()`, and `togglePillSurface()` centralize parameterized families; only genuinely runtime-computed visuals use `customInteractionSurface()`. Raw surface objects are rejected by the resolver types so a new one-off treatment cannot silently reintroduce the old pattern.

`DocumentView` also resolves style precedence semantically. A heading's
structural foreground wins over element foregrounds inside it, while link
decoration remains visible through the `link` typography variant's dotted
underline. A selected block's background wins over nested element backgrounds
such as inline code. Adapters provide semantic blocks and inline elements; they
do not manually reapply heading or selection colors.

::: danger 🩶 Tarnished

```tsx
// Hardcoded colors — wrong in light themes, wrong in high-contrast
<Text color="#ff0000">Error</Text>
<Text color="red">Error</Text>

// ANSI escapes in strings — bypasses the theme entirely
console.log("\x1b[31;1mError\x1b[0m")

// Raw SGR attrs in component code — unreliable across terminals
<Text dimColor>Last modified 2h ago</Text>           // → use $fg-muted or <Small>
<Text bold underline>Warning</Text>                   // → use <H2> or semantic token
<Text italic>aside</Text>                             // → use <Em>

// Manual composition of tokens with attrs — double trouble
<Text color="$fg-muted" dimColor>Fine print</Text>    // → use <Small>

// Color-only status (colorblind users can't distinguish)
<Text color="green">●</Text>  // done? pending? who knows without color
```

Hardcoded colors marry one theme. Raw SGR marries whatever that specific terminal does with SGR 2 and SGR 1. **Semantic tokens and typography presets marry them all.**
:::

→ [Styling guide](/guide/styling) · [Theming reference](/guide/styling) · [Themes gallery](/themes)

## 7. Compose with Factory Functions

Classes encourage hidden state and rigid hierarchies. Factory functions return plain objects with explicit deps — composable, testable, swappable.

::: tip ✨ Shiny

```tsx
// Simple default: render(<App />).run() manages the terminal automatically.
// Or pass an explicit Term when configuring sub-owners directly:
const app = render(<App />, term)

// createRenderer() for tests — returns a render function, no global state
const renderTest = createRenderer({ cols: 80, rows: 24 })
const testApp = renderTest(<MyComponent />)
expect(testApp.text).toContain("Hello")
```

Planned (`@silvery/create`, not released yet) — app-level composition via `pipe()`:

```tsx
// Each function adds a capability — explicit, composable, no inheritance
const app = pipe(createApp(), withFocus(), withDomEvents(), withCommands(opts))
```

:::

::: danger 🩶 Tarnished

```tsx
// Class hierarchy — rigid, hard to test, hard to compose
class MyApp extends BaseApp {
  constructor() {
    super() // What does this do? Who knows
    this.state = {} // Hidden mutable state
  }
}

// Global singletons — untestable, can't run two instances
const app = GlobalApp.getInstance()
```

Composition scales. Inheritance doesn't.
:::

→ [Plugins](/reference/plugins)

## 8. Compose and Clean Up with `using`

Silvery uses factory functions that return disposable objects. `using` (TC39 Explicit Resource Management) ties their lifetime to scope — no leaked terminals, no orphaned processes, no hung event loops. Composition and cleanup are the same pattern: build up resources, and `using` tears them down in reverse order.

::: tip ✨ Shiny

```tsx
// Compose resources — each one is automatically cleaned up on any exit
using term = createTerm()
term.console?.capture({ suppress: true }) // redirect console.log into term's buffer
using app = render(<App />, term)
await app.run()
// On exit (success, error, Ctrl+C):
// 1. app unmounted  2. term.console restored + term sub-owners disposed
// Reverse order, guaranteed, every path
```

:::

::: danger 🩶 Tarnished

```tsx
// Manual cleanup — forgotten in error paths, Ctrl+C leaves terminal broken
const term = createTerm()
term.console?.capture({ suppress: true })
const app = render(<App />, term)
await app.run()
term.dispose() // Not in a finally: a throw or Ctrl+C skips it
```

`using` is one keyword per resource. Manual cleanup is a bug waiting to happen.
:::

Silvery objects that support `using`:

| Object                                       | What it cleans up                                  |
| -------------------------------------------- | -------------------------------------------------- |
| `createTerm()`                               | Restores terminal mode, cursor, alternate screen   |
| `createScope()`                              | Cancels child tasks, clears timers                 |
| `createEditContext()`                        | Releases input layer bindings                      |
| `term.console.capture()` (on `createTerm()`) | Restores original console methods via term dispose |
| `Spinner` / `ProgressBar` / `MultiProgress`  | Stops animation, clears interval                   |
| `createScreenshot()`                         | Closes screenshot file handle                      |

The pattern extends to your own code — any factory that returns `{ [Symbol.dispose]() { ... } }` works with `using`. Silvery's plugin composition (`pipe()`, `withScope()`) uses the same mechanism internally.

→ [render()](/api/render) · [Lifecycle](/reference/lifecycle)

## 9. Gradually Sip TEA

Simple apps work great with `useState` and `useInput`. But as complexity grows — undo/redo, customizable keybindings, command palettes, collaborative editing, AI-driven automation — you need structured state management. Silvery makes this graduation seamless.

The idea: [The Elm Architecture](https://guide.elm-lang.org/architecture/) models every interaction as `(action, state) → [state, effects]`. Actions are data (serializable, replayable, undoable). Effects are data (testable, interceptable). You adopt it gradually — no big rewrite, just replace one `setState` at a time.

::: tip ✨ Shiny — sip at your own pace

```tsx
// Stage 1: useState + useInput — just React, nothing extra
const [count, setCount] = useState(0)
useInput((input) => {
  if (input === "j") setCount((c) => c + 1)
})

// Stage 2: useReducer or createApp() (silvery/runtime) — shared state and centralized handlers
const [state, dispatch] = useReducer(reducer, initialState)
// Or use createApp() / useApp() from silvery/runtime, or any React state library (Zustand, Jotai, Redux)

// Planned (not released yet): @silvery/create — slices, commands, keybindings, effects-as-data
```

Each stage works independently. Most apps only need `useState`, `useReducer`, or `createApp()` from `silvery/runtime`.
:::

**When to graduate:**

- **Need undo/redo?** → actions as data (`useReducer` or a pure reducer)
- **Need shared state across components?** → `createApp()` / `useApp()` from `silvery/runtime`, or any React state library
- **Planned (not released yet):** named commands, discoverable command registries, and effect runners (`@silvery/create`)

::: warning Planned (not released yet)
`@silvery/create` (slices, commands, keybindings, composable plugins) is planned and not released yet. `useState`, `useReducer`, `createApp()` (`silvery/runtime`), and external React state libraries work today.
:::

## 10. Test Against What the User Sees

[`silvery/test`](/guide/testing) gives you headless rendering with Playwright-style locators. State assertions pass while the screen is garbled — `selectedIndex === 2` doesn't catch the selection rendering on the wrong row, or the border overlapping content, or the scroll indicator showing the wrong count. Test what the user actually sees.

For full ANSI verification (colors, cursor positioning, scrollback), use [Termless](https://termless.dev) — headless terminal testing, like Playwright for terminals. It runs a real terminal emulator in-process so you can assert on exactly what would appear on screen, including escape sequences and wide characters. See [terminfo.dev](https://terminfo.dev) for how different terminals handle the same sequences — useful when your app needs to work across Ghostty, iTerm2, Windows Terminal, and more.

::: tip ✨ Shiny

```tsx
import { createRenderer } from "silvery/test"

// Headless rendering with Playwright-style locators
const render = createRenderer()
const app = render(<MyList items={items} />)

await app.press("j")
await app.press("j")
expect(app.text).toContain("▶ Third item") // What the user sees

// Full buffer assertions — catches rendering bugs
expect(app.getByText("Third item")).toHaveStyle({ inverse: true })

// Resize the virtual terminal — test responsive layouts
app.resize(40, 10) // narrow terminal
expect(app.text).not.toContain("Sidebar") // collapsed at small widths
app.resize(120, 40) // wide terminal
expect(app.text).toContain("Sidebar") // visible again

// Inspect the scrollback buffer — chat apps, logs, streaming output
// Content that scrolled off-screen is still in the buffer
expect(app.scrollback).toContain("Message from 10 minutes ago")
```

Things you can't easily test any other way: terminal resize behavior, scrollback buffer contents, incremental rendering correctness.
:::

::: danger 🩶 Tarnished

```tsx
// State-only test — passes even if rendering is broken
expect(store.getState().selectedIndex).toBe(2)
// Screen could show index 0 selected. Test still passes.

// Snapshot of ANSI strings — brittle, unreadable diffs
expect(output).toMatchInlineSnapshot(`"\u001b[1m\u001b[34m..."`)

// Manual resize testing — drag the terminal corner, squint at the output
// "Looks fine to me" — until it doesn't, and you can't reproduce the bug

// Manual scrollback checking — scroll up, visually scan for the right line
// Hope you remember what it's supposed to look like
```

Manual visual testing is slow, unrepeatable, and doesn't catch regressions. If you're resizing your terminal by hand to check layouts, that's a test you should automate.
:::

→ [Testing guide](/guide/testing) · [Testing examples](/examples/testing) · [Termless](https://termless.dev) · [terminfo.dev](https://terminfo.dev)

## 11. Let the Term Own I/O

Silvery owns terminal I/O. `Term` is the umbrella, and each class of shared-global state has a typed sub-owner — set once at session start, restored once on dispose, never toggled mid-flight by app code. When you reach for `process.stdin` or `process.stdout` directly, you're racing every other tenant in the session.

::: tip ✨ Shiny

```tsx
using term = createTerm()

// Raw mode, alt screen, bracketed paste — one authority, reactive signals
term.modes.altScreen(true)
term.modes.rawMode(true)
term.modes.bracketedPaste(true)

// Dimensions — live reads, coalesced reactive subscriptions via effect()
const { cols, rows } = term.size.snapshot()
effect(() => relayout(term.size.cols(), term.size.rows()))

// Terminal query — probe through the owner, no stdin-wrestling
const bg = await term.input?.probe({
  query: "\x1b]11;?\x07",
  parse: parseOsc11,
  timeoutMs: 50,
})

// Capture stray console.log so it doesn't corrupt the alt screen
term.console?.capture({ suppress: true })
```

One owner per resource. Race-free by construction.
:::

::: danger 🩶 Tarnished

```tsx
// ❌ wasRaw capture/restore — races under async, kills the host TUI
const wasRaw = process.stdin.isRaw
if (!wasRaw) process.stdin.setRawMode(true)
try {
  await doProbe()
} finally {
  if (!wasRaw) process.stdin.setRawMode(false) // undoes whatever ran during the await
}

// ❌ Direct stdout dimensions — stale under concurrent resize, no coalescing
const cols = process.stdout.columns
process.stdout.on("resize", () => relayout(process.stdout.columns, process.stdout.rows))

// ❌ Ad-hoc mode toggles — scattered ownership, unreliable restore on crash
process.stdout.write("\x1b[?1049h") // enter alt screen
process.stdout.write("\x1b[?1003h\x1b[?1006h") // enable mouse
// …forgot the disable sequences on one of the error paths, terminal is broken
```

The fix is not "be more careful with capture/restore." It's "have one owner per resource." See [Term — the I/O umbrella](/reference/term).
:::

→ [Term — the I/O umbrella](/reference/term) · [term.input](/api/term-input) · [term.output](/api/term-output) · [term.modes](/api/term-modes) · [term.size](/api/term-size) · [term.console](/api/term-console)

## The Silvery Way, at a Glance

1. **Use the built-in components** — don't reimplement what silvery already ships
2. **Think in flexbox** — let the layout engine do the math
3. **Let the framework scroll** — `overflow="scroll"`, not manual slicing
4. **Control focus** — use the focus tree, not guard clauses
5. **Use the command system** — named actions, not anonymous handlers
6. **Use semantic theme colors** — `$tokens`, not hardcoded values
7. **Compose with factory functions** — `pipe()`, not class hierarchies
8. **Compose and clean up with `using`** — factory functions + scope-bound lifetime
9. **Gradually sip TEA** — hooks → reducer → store → @silvery/create, at your own pace
10. **Test what the user sees** — render the buffer, not just the state
11. **Let the Term own I/O** — sub-owners, not `process.stdin`/`stdout`

Keep it shiny. ✨
