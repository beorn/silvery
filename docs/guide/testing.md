# Testing

Silvery ships a built-in testing subpath, `silvery/test`, with `createRenderer()` for headless component and app testing. This guide covers how to test your own Silvery apps and how Silvery's verification modes work.

## Test Suite Overview

The test suite is organized by domain:

| File                            | Tests | Description                                                           |
| ------------------------------- | ----- | --------------------------------------------------------------------- |
| `unicode.test.ts`               | 223   | Unicode handling: graphemes, display width, CJK, emoji, ZWJ sequences |
| `output.test.ts`                | 63    | ANSI output generation, style conversion, buffer rendering            |
| `input.test.tsx`                | 49    | Keyboard input handling, escape sequences, modifiers                  |
| `terminal-multiplexers.test.ts` | 41    | tmux/screen compatibility, synchronized update mode                   |
| `ink-compat.test.tsx`           | 40    | Ink API compatibility verification                                    |
| `compat/layout.test.tsx`        | 42    | Flex layout API compatibility                                         |
| `ime.test.tsx`                  | 39    | CJK/IME input handling                                                |
| `buffer.test.ts`                | 38    | Terminal buffer operations, cell packing                              |
| `pipeline.test.ts`              | 36    | Render pipeline: measure, layout, content, output phases              |
| `ansi-parsing.test.ts`          | 29    | ANSI escape sequence parsing                                          |
| `hooks.test.tsx`                | 28    | useBoxRectDangerously, useFocusable, useFocusManager, useStdout       |
| `layout-equivalence.test.tsx`   | 26    | Yoga vs Flexily layout engine parity                                  |
| `render.test.ts`                | 24    | Core render API                                                       |
| `memory.test.tsx`               | 20    | Memory leak detection, listener cleanup                               |
| `accessibility.test.tsx`        | 20    | Screen reader compatibility                                           |
| `react19.test.tsx`              | 18    | React 19 compatibility                                                |
| `exit.test.tsx`                 | 17    | Process exit timing and useApp                                        |
| `measureElement.test.tsx`       | 14    | Element measurement API                                               |
| `layout-engines.test.ts`        | 14    | Yoga and Flexily engine interoperability                              |
| `border-dim-color.test.tsx`     | 13    | Border styling and colors                                             |
| `integration.test.tsx`          | 13    | Component rendering integration                                       |
| `rerender-bugs.test.tsx`        | 13    | Re-render bug reproductions                                           |
| `performance.test.tsx`          | 12    | Rendering performance benchmarks                                      |
| `examples-bugs.test.tsx`        | 11    | Bug reproductions from examples                                       |
| `view-bugs.test.tsx`            | 11    | View component bug reproductions                                      |
| `examples-cursor.test.tsx`      | 9     | Cursor positioning tests                                              |
| `non-tty.test.tsx`              | 9     | Non-TTY output handling                                               |

## Strictness — one knob

Silvery ships with a single canonical truth-of-render gate: **`SILVERY_STRICT`**. Every runtime check (incremental ≡ fresh, degenerate-frame canary, future invariants) fires under this one env var. The contract:

```bash
SILVERY_STRICT=1                # tier 1 — canonical checks
SILVERY_STRICT=2                # tier 2 — tier 1 + every-action invariants (including canary, slower)
SILVERY_STRICT=canary           # only the degenerate-frame canary (debugging isolate)
SILVERY_STRICT=residue,canary   # combine specific checks without a full tier
SILVERY_STRICT=2,!canary        # tier 2 minus the canary (per-check skip with `!` prefix)
```

All render-correctness checks live under this one `SILVERY_STRICT` gate (backend and diagnostic selectors such as `SILVERY_STRICT_TERMINAL`, `SILVERY_TRACE`, and `SILVERY_ENGINE` are separate orthogonal variables).

See the full debugging reference at [debugging.md](./debugging.md#silvery-strict-—-the-canonical-truth-of-render-gate).

## Using createRenderer

The `createRenderer` function creates a render function with auto-cleanup between tests. Each call returns an `App` instance with locators, keyboard input, and text inspection.

### Pin root width and height when testing full apps

`createRenderer({cols, rows})` passes dimensions as the _available_ size to layout — it does **not** set `root.style.width/height`. Without a width/height pin, full-app fixtures collapse to a one-row title-bar frame. Wrap the tree in `<Screen>` (production root) or `<Box width={cols} height={rows}>`:

```tsx
const TOTAL_COLS = 360,
  TOTAL_ROWS = 120
const render = createRenderer({ cols: TOTAL_COLS, rows: TOTAL_ROWS })
const app = render(
  <Box width={TOTAL_COLS} height={TOTAL_ROWS} flexDirection="row">
    {/* component under test */}
  </Box>,
)
```

The framework's degenerate-frame canary catches this misconfiguration when running under `SILVERY_STRICT=2` or `SILVERY_STRICT=canary`. It throws with a diagnostic pointing at this section. Per-test opt-out for legitimate empty-state tests under tier 2: `SILVERY_STRICT=2,!canary`.

**Geometry tiering**: 360×120 (or close) for full-app helpers; 80×24 stays the default for narrow component fixtures. Width-sensitive bugs at 13 columns × ~110 rows of content only manifest at user-realistic geometries.

### Basic Usage

```tsx
import { createRenderer } from "silvery/test"
import { Text } from "silvery"

const render = createRenderer()

test("renders text", () => {
  const app = render(<Text>Hello</Text>)
  expect(app.text).toContain("Hello")
})
```

### Auto-Cleanup

Each `render()` call automatically unmounts the previous render, so you don't need explicit cleanup:

```tsx
const render = createRenderer()

test("first test", () => {
  const app = render(<Text>First</Text>)
  expect(app.text).toContain("First")
})

test("second test", () => {
  // Previous render is auto-cleaned
  const app = render(<Text>Second</Text>)
  expect(app.text).toContain("Second")
})
```

### Testing Keyboard Input

Use `app.press()` to simulate keyboard input with named keys:

```tsx
import { useState } from "react"
import { Text, useHotkey } from "silvery"

function Counter() {
  const [count, setCount] = useState(0)

  useHotkey("+", () => setCount((c) => c + 1))
  useHotkey("ArrowUp", () => setCount((c) => c + 1))
  useHotkey("-", () => setCount((c) => c - 1))
  useHotkey("ArrowDown", () => setCount((c) => c - 1))

  return <Text>Count: {count}</Text>
}

test("handles literal and named bindings", async () => {
  const render = createRenderer()
  const app = render(<Counter />)

  await app.press("ArrowUp")
  await app.press("ArrowUp")
  await app.press("ArrowDown")
  await app.press("+")

  expect(app.text).toContain("Count: 2")
})
```

### Named Keys for press()

`press()` uses DOM-style key names (for example `"Enter"` and `"ArrowUp"`), whereas `useInput`'s `Key` object uses `key.return` and `key.upArrow`:

| Key          | Name         |
| ------------ | ------------ |
| Up Arrow     | `ArrowUp`    |
| Down Arrow   | `ArrowDown`  |
| Right Arrow  | `ArrowRight` |
| Left Arrow   | `ArrowLeft`  |
| Escape       | `Escape`     |
| Return/Enter | `Enter`      |
| Tab          | `Tab`        |
| Backspace    | `Backspace`  |
| Home         | `Home`       |
| End          | `End`        |
| Page Up      | `PageUp`     |
| Page Down    | `PageDown`   |

### Testing Re-renders

Use `app.rerender()` to update props and verify state changes:

```tsx
function Greeter({ name }: { name: string }) {
  return <Text>Hello, {name}!</Text>
}

test("updates on prop change", () => {
  const render = createRenderer()
  const app = render(<Greeter name="Alice" />)

  expect(app.text).toContain("Hello, Alice!")

  app.rerender(<Greeter name="Bob" />)
  expect(app.text).toContain("Hello, Bob!")
})
```

### Custom Dimensions

Specify terminal dimensions at renderer creation:

```tsx
const render = createRenderer({
  cols: 120,
  rows: 40,
})

const app = render(<WideComponent />)
expect(app.text).toContain("wide content")
```

### Frame Inspection

The App instance provides direct access to rendered output:

```tsx
const app = render(<MyComponent />)

// Plain text (no ANSI codes)
const text = app.text

// Text with ANSI styling
const ansi = app.ansi

// All rendered frames (for history inspection)
console.log(app.frames.length)

// Clear the frame history
app.clear()
```

## Test Utilities

### stripAnsi

Remove ANSI escape codes for easier assertions:

```tsx
import { stripAnsi } from "silvery/test"

const app = render(<Text color="red">Hello</Text>)
// app.text already strips ANSI, but stripAnsi is useful for app.ansi
const text = stripAnsi(app.ansi)
expect(text).toBe("Hello")
```

### normalizeFrame

Strip ANSI codes and normalize whitespace:

```tsx
import { normalizeFrame } from "silvery/test"

const app = render(<MyComponent />)
const normalized = normalizeFrame(app.ansi)
// Strips ANSI, trims trailing whitespace, removes empty trailing lines
```

### waitFor

Wait for async conditions:

```tsx
import { waitFor } from "silvery/test"

test("async update", async () => {
  const app = render(<AsyncComponent />)

  await waitFor(() => app.text.includes("Loaded"), {
    timeout: 1000,
    interval: 10,
  })

  expect(app.text).toContain("Loaded")
})
```

## Test Patterns

### Testing Focus Management

```tsx
import { useFocusable } from "silvery"

function FocusableItem({ testID }: { testID: string }) {
  const { focused } = useFocusable()
  return (
    <Box testID={testID} focusable>
      <Text backgroundColor={focused ? "cyan" : undefined}>{testID}</Text>
    </Box>
  )
}

test("focus navigation", async () => {
  const render = createRenderer()
  const app = render(
    <Box flexDirection="column">
      <FocusableItem testID="item1" />
      <FocusableItem testID="item2" />
    </Box>,
  )

  // Tab to move focus
  await app.press("Tab")
  // Verify focus moved using locator
  expect(app.getByTestId("item2").textContent()).toBe("item2")
})
```

### Testing Layout Dimensions

```tsx
import { useBoxRectDangerously } from "silvery"

function LayoutCapture({ onLayout }: { onLayout: (l: any) => void }) {
  const layout = useBoxRectDangerously()
  React.useEffect(() => onLayout(layout), [layout])
  return <Text>Content</Text>
}

test("layout provides dimensions", () => {
  let capturedLayout = null
  const render = createRenderer()

  render(
    <Box width={40} height={10}>
      <LayoutCapture onLayout={(l) => (capturedLayout = l)} />
    </Box>,
  )

  expect(capturedLayout).toHaveProperty("width")
  expect(capturedLayout).toHaveProperty("height")
})
```

### Testing with RuntimeContext

The test renderer (`createRenderer`) automatically provides `RuntimeContext`. Components using `useApp()` or `useInput()` work out of the box:

```tsx
test("useApp exit function", async () => {
  const render = createRenderer()
  const app = render(<ComponentThatCallsExit />)

  // press() triggers input through RuntimeContext
  await app.press("q")
  expect(app.exitCalled()).toBe(true)
})
```

## ANSI-Level Testing with Termless

For tests that need to verify actual ANSI output, colors, cursor positioning, or scrollback behavior, use `createTermless()` from `silvery/test`, which runs a real terminal emulator in-process.

`createTermless()` defaults to the xterm.js backend, which is an optional peer dependency — install it before calling `createTermless()`:

::: code-group

```bash [npm]
# Minimal: createTermless() + reading term.screen.getText()
npm install -D @termless/xtermjs

# With Vitest matchers (@termless/test/matchers)
npm install -D vitest @termless/xtermjs @termless/test
```

```bash [bun]
# Minimal: createTermless() + reading term.screen.getText()
bun add -d @termless/xtermjs

# With Vitest matchers (@termless/test/matchers)
bun add -d vitest @termless/xtermjs @termless/test
```

:::

A complete test that creates a headless terminal, runs a component, waits for render, reads the text, and unmounts:

```tsx
import { expect, test } from "vitest"
import "@termless/test/matchers"
import { Text } from "silvery"
import { run } from "silvery/runtime"
import { createTermless } from "silvery/test"

test("renders text into a terminal emulator", async () => {
  const term = createTermless({ cols: 40, rows: 10 })
  const handle = await run(<Text bold>Hello there</Text>, term)
  await new Promise((r) => setTimeout(r, 50))

  // Plain string check (only needs @termless/xtermjs):
  expect(term.screen.getText()).toContain("Hello there")
  // Custom matcher (needs @termless/test):
  expect(term.screen).toContainText("Hello there")

  await handle.unmount()
})
```

For more on headless terminal testing, see [termless.dev](https://termless.dev). For STRICT mode verification across terminal backends, see [Terminal Support Strategy](/design/terminal-support-strategy).

### Palette provenance in cell assertions

`app.cell(col, row).fg` / `.bg` resolve to `{ r, g, b }` and, for colors that came from a 256-color palette slot (`ansi256(N)`, a named ANSI color like `"red"`, or an engine cell carrying identity color), also carry the origin slot as `index`. Assert the resolved channels with `toMatchObject` when you don't care about provenance, or include `index` for an exact match:

```tsx
// Painters only care about the resolved RGB:
expect(app.cell(0, 0).fg).toMatchObject({ r: 255, g: 0, b: 0 })
// Identity-aware assertions can pin the palette slot:
expect(app.cell(0, 0).fg?.index).toBe(196) // ansi256(196) survives as indexed SGR
```

Truecolor cells (`"#ff8800"`, `rgb(...)`) carry no `index`.

### Differential comparison: render buffers vs terminal state

Two different "are these the same?" questions use two different comparators:

- **`compareBuffers(a, b)`** (from `silvery/test`) compares two silvery `TerminalBuffer` render targets cell-by-cell and returns the first mismatch — the render-level check behind the `SILVERY_STRICT` `incremental ≡ fresh` invariant and render-plan replay parity. Use it when you're verifying silvery's own rendering pipeline produced identical buffers.
- **termless `diffBuffers` / `terminalStateDigest`** compare terminal _state_ read through the `TerminalReadable` contract ("are these two terminals in the same observable state?"), across any backend. Use them for cross-backend / rehydration equivalence.

These are deliberately distinct, not a duplicate pair: a silvery `TerminalBuffer` is the internal render target (with render-only semantics that never reach an emulator), not a `TerminalReadable`. See the header of `packages/test/src/compare-buffers.ts` for the full correspondence.

## Running Tests

Install Vitest once in your project before running `npx vitest run`:

::: code-group

```bash [npm]
npm install -D vitest

# Run all tests
npx vitest run

# Run specific test file
npx vitest run tests/unicode.test.ts

# Run tests matching pattern
npx vitest run -t "CJK"

# Run with verbose output
npx vitest run --reporter=verbose
```

```bash [bun]
bun add -d vitest

# Run all tests
bunx --bun vitest run

# Run specific test file
bunx --bun vitest run tests/unicode.test.ts

# Run tests matching pattern
bunx --bun vitest run -t "CJK"

# Run with verbose output
bunx --bun vitest run --reporter=verbose
```

:::

## Test Organization Patterns

### Bug Reproduction Tests

Bug fixes include regression tests named after issue IDs:

```tsx
describe("Bug #142: Columns view vertical spacing", () => {
  it("items should have consistent vertical spacing", () => {
    // Reproduction of original bug
  })
})
```

### Compatibility Tests

Ink API compatibility is verified through:

```tsx
describe("Ink API Compatibility", () => {
  describe("Component Exports", () => {
    test("Box component exists and is a function", () => {
      expect(typeof Box).toBe("function")
    })
  })
})
```

### Performance Tests

Performance benchmarks use timing utilities:

```tsx
function benchmark(fn: () => void, iterations = 5) {
  const runs = []
  for (let i = 0; i < iterations; i++) {
    const start = performance.now()
    fn()
    runs.push(performance.now() - start)
  }
  return {
    min: Math.min(...runs),
    avg: runs.reduce((a, b) => a + b) / runs.length,
  }
}

test("renders 200 components efficiently", () => {
  const stats = benchmark(() => render(<LargeList items={200} />))
  expect(stats.avg).toBeLessThan(100) // ms
})
```
