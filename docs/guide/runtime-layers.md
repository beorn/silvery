# Runtime Layers Reference

Silvery's runtime is organized in layers, each building on the one below — the infrastructure that makes the graduated path possible. For a quick tutorial, see [Getting Started](/getting-started/quick-start). For the graduated progression through state and events, see [Building an App](./terminal-apps.md).

## The Central Abstraction: Term

`createTerm()` is the terminal abstraction at the heart of silvery. It wraps any terminal backend and provides everything the runtime needs — styling, capabilities, dimensions, I/O, and events:

```typescript
import { createTerm } from 'silvery'

using term = createTerm()           // Node.js stdin/stdout
await run(<App />, term)            // Pass to any runtime layer

term.bold.red('hello')              // Styling (chalk-compatible)
term.cols, term.rows                // Dimensions
term.caps.cursor, term.caps.colorLevel   // Capability detection
```

The same `Term` works across all layers — you create it once and pass it wherever you need a terminal.

## Architecture

```
┌───────────────────────────────────────────────────────────────┐
│  createApp().run()                                            │
│           Zustand store, providers { term, ... }, useApp      │
├───────────────────────────────────────────────────────────────┤
│  run()  ← Start here                                          │
│           React components, useInput, useState                │
├───────────────────────────────────────────────────────────────┤
│  createStore()                                                │
│           TEA: (msg, model) → [model, effects]                │
├───────────────────────────────────────────────────────────────┤
│  createRuntime()                                              │
│           events(), render(), schedule(), user-driven loop    │
├───────────────────────────────────────────────────────────────┤
│  layout() / diff()                                            │
│           Pure functions, static output                       │
└───────────────────────────────────────────────────────────────┘
```

Each layer builds on the one below. `run()` uses `createRuntime()` internally; `createApp()` uses `run()` internally.

All layers work in both Node.js and the browser — `createTerm()` abstracts the backend. See [Runtime Getting Started](runtime-getting-started.md) and [xterm unification](/design/xterm-unification).

## Layer 3: createApp()

::: danger Coming Soon — Silvertea (`@silvery/create`)
Layer 3 (`createApp()`, `pipe()`, providers, Zustand store integration) is part of **Silvertea**, the composable app layer that ships as `@silvery/create`. Silvertea is in active development and **not yet released**.

For shipped state management today, use `useState` / `useReducer` / Zustand directly with the [Layer 2 `run()` runtime](#layer-1-createruntime).
:::

For apps with complex shared state, `createApp()` adds a Zustand store with centralized event handling. Components subscribe to individual slices of state -- no prop drilling, no unnecessary re-renders.

Use `createApp()` when you have:

- Shared state across many components
- Fine-grained subscriptions
- Complex state logic that benefits from centralized updates

```typescript
import { createApp, useApp, type Key } from '@silvery/ag-term/runtime'
import { Box, Text } from '@silvery/ag-term'

// Define the app with store factory and event handlers
const app = createApp(
  // Store factory: receives injected values, returns Zustand state creator
  ({ maxItems }: { maxItems: number }) => (set, get) => ({
    items: [] as string[],
    cursor: 0,
    addItem: (text: string) => set(s => ({
      items: s.items.length < maxItems
        ? [...s.items, text]
        : s.items
    })),
    moveCursor: (delta: number) => set(s => ({
      cursor: Math.max(0, Math.min(s.cursor + delta, s.items.length - 1))
    })),
  }),

  // Event handlers: handle keyboard at app level
  {
    key: (input, key, { get }) => {
      if (input === 'j' || key.downArrow) get().moveCursor(1)
      if (input === 'k' || key.upArrow) get().moveCursor(-1)
      if (input === 'a') get().addItem(`Item ${Date.now()}`)
      if (input === 'q') return 'exit'
    },
  }
)

// Components use useApp for fine-grained subscriptions
function ItemList() {
  const items = useApp(s => s.items)
  const cursor = useApp(s => s.cursor)

  return (
    <Box flexDirection="column">
      {items.map((item, i) => (
        <Text key={item} color={i === cursor ? 'cyan' : undefined}>
          {i === cursor ? '› ' : '  '}{item}
        </Text>
      ))}
    </Box>
  )
}

function App() {
  return (
    <Box flexDirection="column" padding={1}>
      <Text bold>My Items</Text>
      <ItemList />
    </Box>
  )
}

// Run with injected values
const handle = await app.run(<App />, { maxItems: 100 })
await handle.waitUntilExit()

// Access final state
console.log('Final items:', handle.store.getState().items)
```

::: warning Coming Soon
`createApp()` and `AppHandle` are part of the Silvertea app architecture (era2b), which is under active development. For now, use `render()` + `run()` for terminal apps.
:::

## Layer 1: createRuntime()

For Elm-style architecture, custom event loops, or integration with external event sources, `createRuntime()` gives you full control over the render loop. This is the escape hatch -- most apps don't need it.

```typescript
import { createRuntime, layout, ensureLayoutEngine, merge } from '@silvery/ag-term/runtime'
import { Text } from '@silvery/ag-term'

// Initialize layout engine once
await ensureLayoutEngine()

// Create render target
const target = {
  write: (frame: string) => process.stdout.write(frame),
  getDims: () => ({ cols: process.stdout.columns || 80, rows: process.stdout.rows || 24 }),
  onResize: (handler: (dims) => void) => {
    process.stdout.on('resize', () => handler(target.getDims()))
    return () => process.stdout.off('resize', handler)
  },
}

// State
interface State { count: number; shouldExit: boolean }

// Pure reducer
function reducer(state: State, event: Event): State {
  if (event.type === 'key') {
    if (event.key === 'j') return { ...state, count: state.count + 1 }
    if (event.key === 'k') return { ...state, count: state.count - 1 }
    if (event.key === 'q') return { ...state, shouldExit: true }
  }
  return state
}

// Pure view
function view(state: State) {
  return <Text>Count: {state.count}</Text>
}

// Event loop
using runtime = createRuntime({ target })

let state: State = { count: 0, shouldExit: false }

// Merge keyboard events with runtime events (resize, effects)
const keyboardEvents = createKeyboardSource();  // Your implementation
const allEvents = merge(keyboardEvents, runtime.events())

for await (const event of allEvents) {
  state = reducer(state, event)

  const buffer = layout(view(state), runtime.getDims())
  runtime.render(buffer)

  if (state.shouldExit) break
}
```

### Schedule Effects

```typescript
// Schedule async work
runtime.schedule(async () => {
  const data = await fetchData()
  return data
})

// Receive result as event
for await (const event of runtime.events()) {
  if (event.type === "effect") {
    console.log("Data:", event.result)
  }
}

// Cancel with AbortSignal
const controller = new AbortController()
runtime.schedule(async () => await longTask(), { signal: controller.signal })
controller.abort() // Cancels the effect
```

## Layer 1.5: createStore() (TEA)

Between `createRuntime()` and the React layers sits a pure **TEA (The Elm Architecture) store**. It has no React dependency — use it for Elm-style apps or as the state backbone under React components.

```typescript
import {
  createStore,
  silveryUpdate,
  defaultInit,
  withFocusManagement,
} from "@silvery/ag-term/store"
import {
  type Effect,
  type SilveryModel,
  type SilveryMsg,
  none,
  batch,
  dispatch,
  compose,
} from "@silvery/ag-term/core"

// Extend the base model with your state
interface AppModel extends SilveryModel {
  count: number
  items: string[]
}

type AppMsg = SilveryMsg | { type: "increment" } | { type: "add-item"; text: string }

// Pure update: (msg, model) → [newModel, effects]
function update(msg: AppMsg, model: AppModel): [AppModel, Effect[]] {
  switch (msg.type) {
    case "increment":
      return [{ ...model, count: model.count + 1 }, [none]]
    case "add-item":
      return [{ ...model, items: [...model.items, msg.text] }, [none]]
    default:
      // Delegate unhandled messages to the base Silvery update
      return silveryUpdate(msg, model)
  }
}

// Compose plugins — withFocusManagement handles focus/blur/scope messages
const store = createStore({
  init: () => [{ ...defaultInit()[0], count: 0, items: [] } as AppModel, [none]],
  update: compose(withFocusManagement<AppModel, AppMsg>())(update),
})

// Dispatch messages
store.dispatch({ type: "increment" })
store.getModel().count // 1

// Subscribe to changes (compatible with React's useSyncExternalStore)
const unsubscribe = store.subscribe(() => {
  console.log("Model changed:", store.getModel().count)
})
```

### Effects

Effects are declarative descriptions of side effects, executed after each model update:

| Constructor          | Description                                                    |
| -------------------- | -------------------------------------------------------------- |
| `none`               | No-op (default return when no side effect needed)              |
| `dispatch(msg)`      | Queue another message (non-re-entrant — queued, not recursive) |
| `batch(e1, e2, ...)` | Multiple effects (auto-flattens nested batches, filters none)  |

```typescript
function update(msg: AppMsg, model: AppModel): [AppModel, Effect[]] {
  switch (msg.type) {
    case "save":
      // Set loading flag, then queue a "save-complete" message
      return [{ ...model, saving: true }, [dispatch({ type: "save-complete" } as AppMsg)]]
    case "save-complete":
      return [{ ...model, saving: false }, [none]]
    default:
      return [model, [none]]
  }
}
```

### Plugins (Middleware Composition)

Plugins wrap the update function, adding behavior before/after/around it:

```typescript
import { type Plugin, compose } from "@silvery/ag-term/core"

// Logging plugin
const logging: Plugin<AppModel, AppMsg> = (inner) => (msg, model) => {
  console.log("→", msg.type)
  const result = inner(msg, model)
  console.log("←", result[0].count)
  return result
}

// Compose: first plugin is outermost (sees messages first)
const update = compose(logging, withFocusManagement())(baseUpdate)
```

### Connecting to createRuntime()

The store pairs with `createRuntime()` for a full Elm-style app:

```typescript
using runtime = createRuntime({ target })
const store = createStore({ init, update: compose(withFocusManagement())(update) })

for await (const event of merge(keyboardEvents, runtime.events())) {
  // Convert runtime events to messages and dispatch
  if (event.type === "key") {
    store.dispatch({ type: "term:key", key: event.key, input: event.input, ... })
  }

  // Render from current model
  const buffer = layout(view(store.getModel()), runtime.getDims())
  runtime.render(buffer)
}
```

## Stream Helpers

All layers use AsyncIterable streams. Compose them with helpers:

```typescript
import { merge, map, filter, takeUntil, throttle } from "@silvery/ag-term/runtime"

// Merge multiple sources
const events = merge(keyboardEvents, timerEvents)

// Transform
const keyEvents = map(rawKeys, (k) => ({ type: "key", key: k }))

// Filter
const letters = filter(keyEvents, (e) => e.key.length === 1)

// Stop on signal
const bounded = takeUntil(events, abortSignal)

// Throttle
const throttled = throttle(mouseMoves, 16) // ~60fps
```

## Tick Sources

For animations and periodic updates:

```typescript
import { createTick, createFrameTick, createAdaptiveTick } from "@silvery/ag-term/runtime"

// Fixed interval
const everySecond = createTick(1000)

// 60fps
const frames = createFrameTick()

// Adaptive (slows when idle)
const adaptive = createAdaptiveTick()

// Use with merge
const events = merge(keyboard, createTick(100))
for await (const event of events) {
  if (event.type === "tick") {
    // Update animation
  }
}
```

## Composition: pipe() and Providers

The layers above describe _what_ silvery can do. **Providers** describe _how features are wired together_ at app startup.

`pipe()` composes providers left-to-right. Each provider is a function `(app) => enhancedApp` that adds one capability:

```typescript
import { pipe, createApp, withReact, withTerminal, withFocus, withDomEvents } from '@silvery/create'

const app = pipe(
  createApp(store),       // base: Zustand store, useApp
  withReact(<Board />),   // mount React reconciler
  withTerminal(process),  // terminal I/O, alternate screen, raw mode
  withFocus(),            // Tab/Escape focus navigation
  withDomEvents(),        // mouse dispatch, hit testing, click-to-focus
)
await app.run()
```

The `AppPlugin<A, B>` type is just `(app: A) => B` — no base class, no registration. TypeScript infers the accumulating type through the chain, catching ordering mistakes at compile time.

Built-in providers: `withApp`, `withReact`, `withRender`, `withTerminal`, `withFocus`, `withDomEvents`, `withDiagnostics`, `withLinks`. See the [Providers and Plugins](./providers.md) guide for the full list and how to write custom providers.

Providers consume **headless machines** from `@silvery/headless` — pure `(state, action) -> state` functions with no framework dependency. See [Headless Machines](./headless-machines.md).

## Examples

| File                              | Layer         | Description                                        |
| --------------------------------- | ------------- | -------------------------------------------------- |
| `examples/components/hello.tsx`   | `run()`       | The simplest app: styled text, exits on a keypress |
| `examples/components/counter.tsx` | `run()`       | React hooks counter driven by `useInput`           |
| `examples/apps/app-todo.tsx`      | `createApp()` | Todo list built with `pipe()` and `createApp()`    |

Run examples:

```bash
bun examples/components/hello.tsx
bun examples/apps/app-todo.tsx
```
