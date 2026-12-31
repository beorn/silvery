# Getting Started with `silvery/runtime`

`silvery/runtime` is Silvery's interactive app runtime — `run()`, `createApp()`, `useInput()`, `useExit()`, and `useApp()`. Write terminal apps with React components, hooks, and state, then graduate to shared state in [Building an App](./terminal-apps.md).

**Prerequisites:** Node.js >= 24.0 (or Bun >= 1.0) and React >= 19.3. See [Quick Start](/getting-started/quick-start) for project setup (`package.json`, `npm install silvery react`, `tsx`, and `tsconfig.json`).

## Entry Points at a Glance

| Entry point                           | Import from       | What it does                                                                                             |
| ------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------- |
| `await render(<App />).run()`         | `silvery`         | Simplest interactive entry point — starts and waits until exit                                           |
| `const h = await run(<App />, opts?)` | `silvery/runtime` | Starts interactive runtime and returns a `RunHandle` immediately; call `await h.waitUntilExit()` to wait |
| `createApp(factory, handlers)`        | `silvery/runtime` | Shared store (`useApp`) + centralized event handlers (`"term:key"`, etc.)                                |
| `await renderString(<App />)`         | `silvery`         | One-shot render to a string for piped or non-TTY output                                                  |

## Your First App

Create `app.tsx`:

```tsx
import { useState } from "react"
import { Text } from "silvery"
import { run, useExit, useInput } from "silvery/runtime"

function Counter() {
  const [count, setCount] = useState(0)
  const exit = useExit()

  useInput((input, key) => {
    if (input === "j" || key.downArrow) setCount((c) => c + 1)
    if (input === "k" || key.upArrow) setCount((c) => c - 1)
    if (input === "q") exit()
  })

  return <Text>Count: {count} (j/k to change, q to quit)</Text>
}

const handle = await run(<Counter />)
await handle.waitUntilExit()
```

Run it:

::: code-group

```bash [npm]
npx tsx app.tsx
```

```bash [bun]
bun app.tsx
```

:::

You'll see:

```text
Count: 0 (j/k to change, q to quit)
```

Press `j` a few times:

```text
Count: 3 (j/k to change, q to quit)
```

`await run(<Counter />)` mounts the app and returns a `RunHandle` immediately; `await handle.waitUntilExit()` keeps the process open until the app exits and cleans up the terminal.

### `run()` Overloads

`run()` accepts either an options object or an explicit `Term` created with `createTerm()`:

```tsx
// 1. Options form (most common — manages terminal automatically)
const handle = await run(<Counter />, { mouse: false })
await handle.waitUntilExit()

// 2. Explicit Term form (when you configure Term sub-owners directly)
// `using` (TC39 Explicit Resource Management, supported in Node 24+ and Bun)
// disposes the terminal automatically on exit or throw.
import { createTerm } from "silvery"
using term = createTerm()
const handle2 = await run(<Counter />, term, { mouse: false })
await handle2.waitUntilExit()
```

For piped or non-TTY output (CI logs, shell pipes), use `await renderString(<App />)` from `silvery` instead of `run()`.

`run()` auto-detects your terminal and enables features in fullscreen mode (the default):

- **Kitty keyboard protocol** — enabled on Ghostty, Kitty, WezTerm, foot (Cmd ⌘ and Hyper ✦ modifiers, unambiguous key IDs)
- **Mouse tracking** — enabled by default in fullscreen mode (and `virtualInline`), off by default in inline mode (`mode: "inline"`); set `mouse: false` to restore native terminal copy/paste
- **Focus reporting** — terminal focus/blur events
- **Text sizing** — correct width for nerdfont/powerline icons (Kitty 0.40+, Ghostty)
- **Alternate screen** — clean slate, restored on exit

See [Terminal Capabilities](../reference/terminal-capabilities.md) for the full protocol reference.

## Building with `run()`

### Keyboard Input

Use `useInput` to handle keyboard events and `useExit` to exit cleanly.

```tsx
import { useInput, useExit } from "silvery/runtime"
import type { Key } from "silvery"

useInput((input: string, key: Key) => {
  // Regular characters
  if (input === "a") doSomething()

  // Special keys (`key.return` for Enter — note tests use press("Enter"))
  if (key.return) submit()
  if (key.escape) cancel()
  if (key.tab) nextField()

  // Arrow keys
  if (key.upArrow) moveCursor(-1)
  if (key.downArrow) moveCursor(1)

  // Modifiers
  if (key.ctrl && input === "c") exit()

  // Text input
  if (input.length === 1) addChar(input)
})
```

The `Key` object provides booleans for special keys and modifiers (note: `useInput` uses `key.return` for the Enter key, while test helpers such as `app.press("Enter")` use DOM-style key names):

```typescript
interface Key {
  // Navigation
  upArrow: boolean
  downArrow: boolean
  leftArrow: boolean
  rightArrow: boolean
  pageDown: boolean
  pageUp: boolean
  home: boolean
  end: boolean

  // Action keys
  return: boolean // Enter key (test press() uses "Enter")
  escape: boolean
  tab: boolean
  backspace: boolean
  delete: boolean

  // Modifiers
  ctrl: boolean // ⌃ Ctrl
  shift: boolean // ⇧ Shift
  meta: boolean // ⌥ Opt/Alt
  super: boolean // ⌘ Cmd/Super (requires Kitty protocol)
  hyper: boolean // ✦ Hyper (requires Kitty protocol)

  // Kitty protocol extensions
  eventType?: 1 | 2 | 3 // 1=press, 2=repeat, 3=release (requires REPORT_EVENTS)
}
```

Wrap handlers in `useCallback` when they depend on state to prevent unnecessary re-subscriptions:

```tsx
const handleInput = useCallback(
  (input: string, key: Key) => {
    if (input === "j" || key.downArrow) setCursor((c) => Math.min(c + 1, items.length - 1))
    if (input === "k" || key.upArrow) setCursor((c) => Math.max(c - 1, 0))
    if (input === "q") exit()
  },
  [items.length, exit],
)

useInput(handleInput)
```

### Responsive Layout

Components can read their committed container dimensions with `useBoxRectDangerously()` (returns `{ x: 0, y: 0, width: 0, height: 0 }` on first render, then updates once layout commits):

```tsx
import { Box, Text, useBoxRectDangerously } from "silvery"

function ResponsivePanel() {
  const { width, height } = useBoxRectDangerously()

  return (
    <Box flexDirection="column">
      <Text>
        Panel is {width}x{height}
      </Text>
      {height > 10 && <Text>Extra content when tall enough</Text>}
    </Box>
  )
}
```

### Terminal Capabilities

Access terminal info and styling with `useTerm`:

```tsx
import { Text, useTerm } from "silvery"

function StatusLine() {
  const term = useTerm()

  return (
    <Text>
      {term.caps.colorLevel ? term.green("OK") : "OK"}
      {` ${term.cols}x${term.rows}`}
    </Text>
  )
}
```

### A Complete Example: Interactive List

Putting hooks together into a complete app:

```tsx
import { useState, useCallback } from "react"
import { Box, Text, useBoxRectDangerously, type Key } from "silvery"
import { run, useInput, useExit } from "silvery/runtime"

function App() {
  const [items] = useState(["Apple", "Banana", "Cherry"])
  const [cursor, setCursor] = useState(0)
  const { width } = useBoxRectDangerously()
  const exit = useExit()

  const handleInput = useCallback(
    (input: string, key: Key) => {
      if (input === "j" || key.downArrow) setCursor((c) => Math.min(c + 1, items.length - 1))
      if (input === "k" || key.upArrow) setCursor((c) => Math.max(c - 1, 0))
      if (input === "q") exit()
    },
    [items.length, exit],
  )

  useInput(handleInput)

  return (
    <Box flexDirection="column">
      <Text bold>{"─".repeat(Math.max(width, 20))}</Text>
      {items.map((item, i) => (
        <Text key={item} color={i === cursor ? "$fg-accent" : undefined}>
          {i === cursor ? "› " : "  "}
          {item}
        </Text>
      ))}
    </Box>
  )
}

const handle = await run(<App />)
await handle.waitUntilExit()
```

### RunHandle API

`run()` returns a handle for programmatic control:

```typescript
interface RunHandle {
  text: string // Current rendered text (no ANSI)
  waitUntilExit(): Promise<void>
  unmount(): void
  press(key: string): Promise<void> // For testing
}
```

### Advanced Input: Kitty Protocol and Mouse

In fullscreen mode, Kitty keyboard protocol and mouse tracking are **enabled by default** — `run()` auto-detects your terminal. Cmd ⌘ and Hyper ✦ modifiers work out of the box on supported terminals (Ghostty, Kitty, WezTerm, foot):

```tsx
import { Text } from "silvery"
import { run, useExit, useInput } from "silvery/runtime"

function App() {
  const exit = useExit()
  useInput((input, key) => {
    if (key.super && input === "s") save() // ⌘S
    if (key.super && key.shift && input === "p") {
      // ⌘⇧P
      openCommandPalette()
    }
    if (input === "q") exit()
  })
  return <Text>Press ⌘S to save</Text>
}

const handle = await run(<App />)
await handle.waitUntilExit()
```

Mouse drag text selection follows web-style caret-from-point behavior: a drag can start in padding or whitespace inside a text-containing box, and Silvery snaps the selection anchor to the nearest rendered text cell.

To opt out of specific features:

```tsx
const handle = await run(<App />, {
  mouse: false, // Restore native terminal copy/paste
  kitty: false, // Disable Kitty protocol (legacy ANSI only)
})
await handle.waitUntilExit()
```

For advanced Kitty flags (key release events, associated text):

```tsx
import { run, KittyFlags } from "silvery/runtime"

const handle = await run(<App />, {
  kitty: KittyFlags.DISAMBIGUATE | KittyFlags.REPORT_EVENTS,
})
await handle.waitUntilExit()
```

See [Input Features](../reference/input-features.md) for the full reference.

## Testing

Both `run()` and `createApp()` support headless testing without a real terminal:

```tsx
// run()
const handle = await run(<Counter />, { cols: 80, rows: 24 })
expect(handle.text).toContain("Count: 0")
await handle.press("j")
expect(handle.text).toContain("Count: 1")
handle.unmount()

// createApp()
const appHandle = await app.run(<App />, { cols: 80, rows: 24 })
expect(appHandle.store.getState().count).toBe(0)
await appHandle.press("j")
expect(appHandle.store.getState().count).toBe(1)
appHandle.unmount()
```

## What's Next

- [Building an App](./terminal-apps.md) — from a Counter to shared state and mouse events
- [Event Handling](./event-handling.md) — focus scopes, keyboard, and mouse bubbling
- [Components](./components.md) and [Hooks](../reference/hooks.md) — full API references
