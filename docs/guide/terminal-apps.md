# Building an App

Start simple and add structure only as your app grows. With `silvery` today, you can start with local React state (`useState` + `useInput`), move to a shared store with centralized key handling (`createApp` + `useApp` from `silvery/runtime`), and attach click and keyboard handlers directly to `<Box>`.

| Stage                        | App       | State                      | Events                                      |
| ---------------------------- | --------- | -------------------------- | ------------------------------------------- |
| **1 — Starting Simple**      | Counter   | `useState`                 | `useInput` callback                         |
| **2 — Shared State + Mouse** | Todo list | `createApp()` + `useApp()` | Centralized `key` handler + `<Box onClick>` |

## Stage 1: Starting Simple

You're building a counter. One component, one piece of state, one keyboard handler.

```tsx
import { useState } from "react"
import { Text } from "silvery"
import { run, useExit, useInput } from "silvery/runtime"

function Counter() {
  const [count, setCount] = useState(0)
  const exit = useExit()

  useInput((input) => {
    if (input === "j") setCount((c) => c + 1)
    if (input === "k") setCount((c) => c - 1)
    if (input === "q") exit()
  })

  return <Text>Count: {count}</Text>
}

const handle = await run(<Counter />)
await handle.waitUntilExit()
```

```text
Count: 0
```

Press `j` three times:

```text
Count: 3
```

`useState` is standard React. `useInput` is Silvery's keyboard hook, `useExit` requests clean exit, and `run()` starts the app and returns a handle immediately — await `handle.waitUntilExit()` to stay open until exit (or use `await render(<Counter />).run()` from `silvery`, which waits until exit in one call).

**When to move on:** A second component needs the same state (such as a status bar showing how many items are done), or you want centralized keyboard handling and clickable rows.

## Stage 2: Shared State & Mouse Events

The counter grows into a todo list with a status bar. Both `TodoList` and `StatusBar` need the same items, and you want keyboard shortcuts (`j`/`k`/`x`/`q`) alongside clickable rows.

### Shared store with `createApp()`

`createApp()` and `useApp()` ship in `silvery/runtime`. Pass a state creator factory `() => (set, get) => ({ ... })` — the same `(set, get)` shape as Zustand — plus optional centralized event handlers:

```tsx
import { Box, Text } from "silvery"
import { createApp, useApp } from "silvery/runtime"

interface TodoItem {
  id: string
  text: string
  done: boolean
}

type TodoStore = {
  cursor: number
  items: TodoItem[]
  setCursor: (index: number) => void
  moveCursor: (delta: number) => void
  toggleDone: (index?: number) => void
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max))

const app = createApp<Record<string, never>, TodoStore>(
  () => (set) => ({
    cursor: 0,
    items: [
      { id: "1", text: "Buy milk", done: false },
      { id: "2", text: "Write docs", done: true },
      { id: "3", text: "Fix bug", done: false },
    ],
    setCursor(index: number) {
      set((s) => ({ cursor: clamp(index, 0, s.items.length - 1) }))
    },
    moveCursor(delta: number) {
      set((s) => ({ cursor: clamp(s.cursor + delta, 0, s.items.length - 1) }))
    },
    toggleDone(index?: number) {
      set((s) => {
        const target = index ?? s.cursor
        return {
          items: s.items.map((item, i) => (i === target ? { ...item, done: !item.done } : item)),
        }
      })
    },
  }),
  {
    "term:key"(data, { get }) {
      const { input } = data as { input: string }
      if (input === "j") get().moveCursor(1)
      if (input === "k") get().moveCursor(-1)
      if (input === "x") get().toggleDone()
      if (input === "q") return "exit"
    },
  },
)
```

Components subscribe to only the slices they need via `useApp(selector)`. Passing `{ alternateScreen: true }` to `app.run()` switches to the alternate screen and enables mouse tracking, so `<Box>` accepts `onClick` and `onDoubleClick` directly — no extra plugin needed:

```tsx
function TodoList() {
  const cursor = useApp((s: TodoStore) => s.cursor)
  const items = useApp((s: TodoStore) => s.items)
  const setCursor = useApp((s: TodoStore) => s.setCursor)
  const toggleDone = useApp((s: TodoStore) => s.toggleDone)

  return (
    <Box flexDirection="column">
      {items.map((item, i) => (
        <Box key={item.id} onClick={() => setCursor(i)} onDoubleClick={() => toggleDone(i)}>
          <Text color={cursor === i ? "cyan" : undefined}>
            {cursor === i ? "> " : "  "}
            {item.done ? "[x] " : "[ ] "}
            {item.text}
          </Text>
        </Box>
      ))}
    </Box>
  )
}

function StatusBar() {
  const items = useApp((s: TodoStore) => s.items)
  const done = items.filter((i) => i.done).length
  return (
    <Text color="$fg-muted">
      {done}/{items.length} done
    </Text>
  )
}

const handle = await app.run(
  <Box flexDirection="column">
    <TodoList />
    <StatusBar />
  </Box>,
  { alternateScreen: true },
)
await handle.waitUntilExit()
```

```text
> [ ] Buy milk
  [x] Write docs
  [ ] Fix bug
1/3 done
```

`onClick`, `onDoubleClick`, `onMouseDown`, `onMouseUp`, `onMouseMove`, `onMouseEnter`, `onMouseLeave`, `onWheel`, `onKeyDown`, and `onKeyDownCapture` all work directly on `<Box>` inside `run()` and `createApp()`.

If you already use an external React state library (Zustand, Jotai, Redux), you can wire it into your components through normal React hooks alongside `render(<App />).run()` or `run(<App />)`.

Composable state slices, operations-as-data, and effect runners are planned, not released yet — see the [draft state management design](/guide/state-management).

## Next Steps

- [Components](/guide/components) — Box, Text, TextInput, SelectList, ListView, and theming
- [Event Handling](/guide/event-handling) — keyboard, mouse, focus scopes, and bubbling
- [Runtime Getting Started](/guide/runtime-getting-started) — `run()` options, modes, and terminal lifecycle
- [Testing](/guide/testing) — `createRenderer()`, locators, and `press()`
