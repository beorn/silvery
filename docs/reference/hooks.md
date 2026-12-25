# Hooks

## useBoxRectDangerously

Returns the content area dimensions (excluding padding and borders) of the nearest Box ancestor.

```tsx
import { useBoxRectDangerously } from "silvery"

function ResponsiveCard() {
  const { width, height, x, y } = useBoxRectDangerously()
  return <Text>{`Content area: ${width}x${height} at (${x},${y})`}</Text>
}
```

Components know their size _during_ render, not after — no post-layout effects or prop drilling needed.

## useScrollRect

Returns the absolute screen position and dimensions.

```tsx
import { useScrollRect } from "silvery"

function Tooltip() {
  const { x, y, width, height } = useScrollRect()
  // Position tooltip relative to screen coordinates
}
```

## useInput

Registers a low-level Ink-compatible keyboard input handler. Return `"exit"` to exit the app. New code should use [`useHotkey`](/api/use-hotkey) for commands or [`useTextInput`](/api/use-text-input) for text; use this tuple when you genuinely need normalized key identity and the full `Key` object together.

```tsx
import { useInput, type Key } from "silvery/runtime"

function App() {
  useInput((input: string, key: Key) => {
    if (input === "j" || key.downArrow) moveCursor(1)
    if (input === "k" || key.upArrow) moveCursor(-1)
    if (input === "q") return "exit"
  })
}
```

### Key Object

```typescript
interface Key {
  // Navigation
  upArrow: boolean
  downArrow: boolean
  leftArrow: boolean
  rightArrow: boolean
  pageUp: boolean
  pageDown: boolean
  home: boolean
  end: boolean

  // Action keys
  return: boolean
  escape: boolean
  tab: boolean
  backspace: boolean
  delete: boolean

  // Modifiers — always available
  ctrl: boolean // ⌃ Ctrl
  shift: boolean // ⇧ Shift
  meta: boolean // ⌥ Opt/Alt

  // Modifiers — require Kitty protocol (auto-enabled by run() on supported terminals)
  super: boolean // ⌘ Cmd/Super
  hyper: boolean // ✦ Hyper

  // Kitty protocol extensions
  eventType?: 1 | 2 | 3 // 1=press, 2=repeat, 3=release (requires REPORT_EVENTS flag)
}
```

**Modifier symbols**: Use macOS symbols in `parseHotkey()` for concise hotkey definitions:

```tsx
import { parseHotkey, matchHotkey } from "silvery"

const save = parseHotkey("⌘s")
const palette = parseHotkey("⌃⇧p")
const hyperJump = parseHotkey("✦j")

useInput((input, key) => {
  if (matchHotkey(save, key, input)) save()
  if (matchHotkey(palette, key, input)) openPalette()
})
```

See [Input Features](input-features.md) for the full modifier reference, mouse events, and Kitty protocol details.

### Options

| Option      | Type                                | Default | Description                                      |
| ----------- | ----------------------------------- | ------- | ------------------------------------------------ |
| `isActive`  | `boolean`                           | `true`  | Enable/disable input handling                    |
| `onPaste`   | `(text: string) => void`            | --      | Callback for bracketed paste events              |
| `onRelease` | `(input: string, key: Key) => void` | --      | Callback for key release events (Kitty protocol) |

### Key Release Events

When the Kitty protocol is enabled with `REPORT_EVENTS`, every keystroke produces both press and release events. By default, `useInput` silently drops release events to preserve press-only semantics for the main handler.

To handle release events, pass an `onRelease` callback:

```tsx
useInput(
  (input, key) => {
    if (input === " ") setScrolling(true) // Space press starts scrolling
  },
  {
    onRelease: (input, key) => {
      if (input === " ") setScrolling(false) // Space release stops scrolling
    },
  },
)
```

The `onRelease` callback receives the same `(input, key)` arguments as the main handler, with `key.eventType === "release"`.

## useApp

Access app-level controls:

```tsx
import { useApp } from "silvery/runtime"

function App() {
  const { exit, panic } = useApp()

  useInput((input) => {
    if (input === "q") exit()
    if (input === "P") panic("fatal provider invariant", { title: "my-app" })
  })
}
```

With Layer 3 (createApp), `useApp` also accesses the Zustand store:

```tsx
const cursor = useApp((s) => s.cursor)
```

## useTerm

Access terminal capabilities and styling:

```tsx
import { useTerm } from "silvery"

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

## useFocusable

Makes a component focusable within the tree-based focus system. Reads focus state from `FocusManager` via `useSyncExternalStore`.

The component must have a `testID` prop and `focusable` on its Box ancestor. Optionally set `autoFocus` for initial focus on mount.

```tsx
import { useFocusable } from "silvery"

function FocusablePanel() {
  const { focused, focus, blur, focusOrigin } = useFocusable()
  return (
    <Box testID="panel" focusable borderStyle="single" borderColor={focused ? "green" : "gray"}>
      <Text>{focused ? "Focused!" : "Click to focus"}</Text>
    </Box>
  )
}
```

| Return        | Type                                              | Description                        |
| ------------- | ------------------------------------------------- | ---------------------------------- |
| `focused`     | `boolean`                                         | Whether this node is focused       |
| `focus`       | `() => void`                                      | Focus this node programmatically   |
| `blur`        | `() => void`                                      | Remove focus from this node        |
| `focusOrigin` | `"keyboard" \| "mouse" \| "programmatic" \| null` | How focus was most recently gained |

## useFocusWithin

Returns `true` if focus is anywhere within a subtree. Walks from the focused node up to check if it passes through the given `testID`.

```tsx
import { useFocusWithin } from "silvery"

function Sidebar() {
  const hasFocus = useFocusWithin("sidebar")
  return (
    <Box testID="sidebar" borderColor={hasFocus ? "blue" : "gray"}>
      <FocusableItem testID="item1" />
      <FocusableItem testID="item2" />
    </Box>
  )
}
```

## useFocus (Ink-Compatible)

Ink-compatible wrapper around `useFocusable`. Returns `{ isFocused }` instead of `{ focused }`.

```tsx
import { useFocus } from "silvery"

function FocusableItem() {
  const { isFocused } = useFocus()
  return (
    <Box testID="item" focusable>
      <Text color={isFocused ? "green" : "white"}>Item</Text>
    </Box>
  )
}
```

| Option      | Type      | Description                                            |
| ----------- | --------- | ------------------------------------------------------ |
| `autoFocus` | `boolean` | Auto-focus on mount (use Box `autoFocus` prop instead) |
| `isActive`  | `boolean` | Accepted for API compatibility (not wired through)     |
| `id`        | `string`  | Accepted for API compatibility (use `testID` prop)     |

For new code, prefer `useFocusable()` which returns richer state (`focused`, `focus()`, `blur()`, `focusOrigin`).

## usePaste

Receives bracketed paste events. Only available in the `run()` runtime (Layer 2).

```tsx
import { usePaste } from "silvery/runtime"

function Editor() {
  usePaste((text) => {
    insertText(text)
  })

  return <Text>{content}</Text>
}
```

The handler receives the full pasted text as a single string, rather than individual keystrokes. The runtime automatically enables bracketed paste mode.

For the `render()` API (Layer 1), use the `onPaste` option on `useInput` instead:

```tsx
import { useInput } from "silvery"

useInput(handler, {
  onPaste: (text) => insertText(text),
})
```

## useAnimation

Drive a 0-to-1 animation over a duration with easing. Targets ~30fps (33ms interval) since terminals don't benefit from higher refresh rates.

```tsx
import { useAnimation } from "silvery"

function FadeIn({ children }) {
  const { value, isAnimating, reset } = useAnimation({
    duration: 300,
    easing: "easeOut",
  })
  return <Text dimColor={value < 1}>{children}</Text>
}
```

| Option       | Type                     | Default    | Description                         |
| ------------ | ------------------------ | ---------- | ----------------------------------- |
| `duration`   | `number`                 | --         | Duration in milliseconds (required) |
| `easing`     | `EasingName \| EasingFn` | `"linear"` | Easing function or preset name      |
| `delay`      | `number`                 | `0`        | Delay before starting (ms)          |
| `onComplete` | `() => void`             | --         | Called when animation completes     |
| `enabled`    | `boolean`                | `true`     | Whether to run the animation        |

| Return        | Type         | Description                            |
| ------------- | ------------ | -------------------------------------- |
| `value`       | `number`     | Current progress (0 to 1, eased)       |
| `isAnimating` | `boolean`    | Whether the animation is still running |
| `reset`       | `() => void` | Reset and replay the animation         |

**Easing presets** (`easings` object): `linear`, `ease`, `easeIn`, `easeOut`, `easeInOut`, `easeInCubic`, `easeOutCubic`. Pass a custom `(t: number) => number` function for others.

## useAnimatedTransition

Smoothly interpolate between numeric values. When the target changes, animates from the current position to the new target. If the target changes mid-animation, restarts from the current interpolated position.

```tsx
import { useAnimatedTransition } from "silvery"

function ScrollOffset({ target }) {
  const smooth = useAnimatedTransition(target, { duration: 200, easing: "easeOut" })
  return <Box marginTop={Math.round(smooth)}>...</Box>
}
```

| Parameter     | Type                     | Default     | Description                    |
| ------------- | ------------------------ | ----------- | ------------------------------ |
| `targetValue` | `number`                 | --          | Target value to animate toward |
| `duration`    | `number`                 | `300`       | Duration in milliseconds       |
| `easing`      | `EasingName \| EasingFn` | `"easeOut"` | Easing function or preset name |

Returns the current interpolated `number`. On first render, returns the target value immediately (no animation).

## useInterval

Run a callback on a fixed interval. Uses a ref for the callback to avoid stale closures (Dan Abramov's pattern). The callback is NOT called on mount -- only on subsequent ticks.

```tsx
import { useInterval } from "silvery"

function Clock() {
  const [time, setTime] = useState(Date.now())
  useInterval(() => setTime(Date.now()), 1000)
  return <Text>{new Date(time).toLocaleTimeString()}</Text>
}
```

| Parameter  | Type         | Default | Description                    |
| ---------- | ------------ | ------- | ------------------------------ |
| `callback` | `() => void` | --      | Function to call on each tick  |
| `ms`       | `number`     | --      | Interval in milliseconds       |
| `enabled`  | `boolean`    | `true`  | Whether the interval is active |

## useScrollRegion

Terminal scroll region optimization hook. When scroll offset changes, uses DECSTBM to natively shift content instead of re-rendering the entire area. See [Scroll Region Optimization](scroll-regions.md) for full details.

```tsx
import { useScrollRegion } from "@silvery/ag-term/hooks"

function ScrollableArea({ items, scrollOffset }) {
  const { isActive, scrollDelta } = useScrollRegion({
    top: 2,
    bottom: 20,
    scrollOffset,
  })
  return <ListView items={items} />
}
```

| Option         | Type                 | Default          | Description             |
| -------------- | -------------------- | ---------------- | ----------------------- |
| `top`          | `number`             | --               | Top row (0-indexed)     |
| `bottom`       | `number`             | --               | Bottom row (0-indexed)  |
| `scrollOffset` | `number`             | --               | Current scroll position |
| `enabled`      | `boolean`            | auto-detect      | Force on/off            |
| `stdout`       | `NodeJS.WriteStream` | `process.stdout` | Output stream           |

| Return        | Type      | Description                                  |
| ------------- | --------- | -------------------------------------------- |
| `isActive`    | `boolean` | Whether scroll region optimization is active |
| `scrollDelta` | `number`  | Lines shifted since last render              |

## useModifierKeys

Track which modifier keys (Cmd, Ctrl, Alt, Shift) are currently held. Works out of the box — Silvery's default Kitty flags enable modifier-only key reporting, so Cmd hold is detected without any configuration.

```tsx
import { useModifierKeys } from "silvery"

function ModifierDisplay() {
  const { super: cmdHeld, ctrl, alt, shift } = useModifierKeys()
  return (
    <Text>
      Cmd: {String(cmdHeld)}, Ctrl: {String(ctrl)}
    </Text>
  )
}
```

The `enabled` option controls subscription -- when `false`, the component never re-renders from modifier changes. Use this to limit re-renders to only the component that needs modifier state:

```tsx
function HoverTarget() {
  const [hovered, setHovered] = useState(false)
  // Only subscribe when hovered -- zero cost for non-hovered elements
  const { super: cmdHeld } = useModifierKeys({ enabled: hovered })
  const armed = hovered && cmdHeld
  // ...
}
```

| Option    | Type      | Default | Description                                  |
| --------- | --------- | ------- | -------------------------------------------- |
| `enabled` | `boolean` | `true`  | Whether to subscribe to modifier key changes |

| Return  | Type      | Description                             |
| ------- | --------- | --------------------------------------- |
| `super` | `boolean` | Super/Cmd key (requires Kitty protocol) |
| `ctrl`  | `boolean` | Ctrl key                                |
| `alt`   | `boolean` | Alt/Option key                          |
| `shift` | `boolean` | Shift key                               |

## useMouseCursor

Set the terminal mouse cursor shape via OSC 22. Resets to default on unmount or when the shape changes to null/undefined. Supported by Ghostty, Kitty (>=0.33), foot, WezTerm (partial). Terminals that don't support OSC 22 safely ignore it.

```tsx
import { useMouseCursor } from "silvery"

function DraggableHandle() {
  const [hovered, setHovered] = useState(false)
  useMouseCursor(hovered ? "move" : null)
  return (
    <Box onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <Text>Drag me</Text>
    </Box>
  )
}
```

Combine with `useModifierKeys` for modifier-aware cursors (as `<Link>` does internally):

```tsx
function ClickableRegion() {
  const [hovered, setHovered] = useState(false)
  const { super: cmdHeld } = useModifierKeys({ enabled: hovered })
  useMouseCursor(hovered && cmdHeld ? "pointer" : null)
  // ...
}
```

| Parameter | Type                                    | Description                              |
| --------- | --------------------------------------- | ---------------------------------------- |
| `shape`   | `MouseCursorShape \| null \| undefined` | Cursor shape to set, or null for default |

Available shapes: `"default"`, `"text"`, `"pointer"`, `"crosshair"`, `"move"`, `"not-allowed"`, `"wait"`, `"help"`.
