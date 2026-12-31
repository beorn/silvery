# Text Selection

Silvery captures all mouse events via DECSET 1003, which kills native terminal text selection. Silvery's text selection system restores that capability — and goes further with document-aware selection, contain boundaries, semantic copy, and vim-style copy-mode.

## How It's Activated

Text selection is a **runtime feature** (`SelectionFeature`) enabled automatically when mouse tracking is active in `run()` or `createApp()`. In fullscreen mode (the default), mouse tracking is **on by default** — no flag needed. In inline mode (`mode: "inline"`), mouse tracking defaults to `false`, so pass `mouse: true` if you want selection there:

```tsx
import { run } from "silvery/runtime"

// Fullscreen (default): mouse and text selection are already enabled
const handle = await run(<App />)
await handle.waitUntilExit()

// Inline mode: opt in to mouse tracking explicitly
const inlineHandle = await run(<App />, { mode: "inline", mouse: true })
await inlineHandle.waitUntilExit()
```

No explicit hook setup is needed. To observe selection state from a React component, use the `useSelection()` hook:

```tsx
import { useSelection } from "silvery"

function SelectionStatus() {
  const selection = useSelection()
  if (!selection?.active) return null
  return <Text>Selection active</Text>
}
```

`useSelection()` is the recommended API — it reads from the `CapabilityRegistry`, so no provider wrapper is needed in a `run()` app. The older `useTerminalSelection` hook and `TerminalSelectionProvider` component remain as fallback options.

## The `userSelect` Prop

Control which elements are text-selectable with the `userSelect` prop on `Box`
and nested `Text` spans:

```tsx
import { Box, Text } from "silvery"

function App() {
  return (
    <Box flexDirection="column">
      {/* Selectable by default */}
      <Text>Drag to select this text</Text>

      {/* Non-selectable buttons */}
      <Box userSelect="none">
        <Text>Click me — no text selection</Text>
      </Box>

      {/* Exclude only one nested text span */}
      <Text>
        Selectable <Text userSelect="none">excluded span</Text> selectable
      </Text>

      {/* Selection stays inside this container */}
      <Box userSelect="contain">
        <Text>Selection cannot escape this boundary</Text>
      </Box>
    </Box>
  )
}
```

### Values

| Value     | Behavior                                                          |
| --------- | ----------------------------------------------------------------- |
| `auto`    | Inherit from parent. Root resolves to `text`.                     |
| `none`    | Not selectable. Mouse-drag does not start text selection.         |
| `text`    | Force selectable, even if parent is `none`.                       |
| `contain` | Selectable, but selection range cannot escape this node's bounds. |

## Document-Aware Selection

Mouse selection operates over the AgNode tree by default, not as a raw
screen-buffer rectangle. On each drag update, Silvery resolves the selectable
ancestor chain for the drag anchor and the current focus point, then uses their
nearest common selectable ancestor as the active scope.

That gives browser-like behavior in structured terminal apps:

- Drag inside a prompt bubble: selection stays inside that bubble.
- Drag from the prompt into the surrounding turn: selection expands to the turn.
- Drag across turns or panes: selection expands to their common content surface.
- Hold Shift while dragging: bypass document scopes and use raw buffer-wide selection.

This document-aware scope is the default for ordinary selectable content. Use
`userSelect="none"` for chrome that should not participate, and
`userSelect="contain"` only when you want a CSS-style hard boundary that the
selection cannot escape.

## Semantic Cell Contract

Selection is semantic content selection, not raw terminal-cell selection. The
rendered buffer carries one bit of selection metadata per cell so mouse and
copy-mode selection can skip chrome while still composing with the normal
terminal output path.

The contract is:

- Text-origin cells are selectable when their resolved `userSelect` state allows
  selection.
- Spaces inside rendered text are selectable when they are part of text content.
- Layout blanks are not selectable.
- Clears, padding, borders, scrollbars, overlays, backgrounds, and decorative
  chrome are not selectable.
- `userSelect="none"` makes all descendant text-origin cells non-selectable
  until a descendant resolves back to `text` or `contain`.
- Render-plan replay preserves the same selectable metadata as direct rendering.

Copy uses this semantic metadata. Selecting across a row with padding or blank
layout cells copies the text content, not the padded screen rectangle.

### Debugging Selection Cells

When selection highlights or copies the wrong cells, check these in order:

1. The node's resolved `userSelect` state.
2. Whether the write is a text-origin write or a structural write.
3. Whether render-plan replay preserved the same selectable metadata as direct
   rendering.
4. Whether a visual overlay changed colors without changing underlying
   selectable metadata.

### Common Patterns

| Surface            | `userSelect` | Why                                        |
| ------------------ | ------------ | ------------------------------------------ |
| Read-only text     | `auto`       | Default — users expect to select text      |
| Help dialog        | `contain`    | Selectable, but selection stays in dialog  |
| Detail pane        | `contain`    | Selectable, scoped to pane                 |
| Board card         | `none`       | Interactive node — click, drag, not select |
| Button / toolbar   | `none`       | Clickable chrome, not text content         |
| Status bar         | `none`       | UI chrome, not content                     |
| Decorative overlay | `text`       | Force selectable even if parent is `none`  |

## Mouse Selection

### Basic Drag

Click and drag to select text. The selection highlight follows your mouse across lines, resolving through the document tree and respecting `userSelect` boundaries.

```
mousedown → set anchor point
mousemove → extend selection to cursor
mouseup   → selection persists (and copy-on-select emits by default)
```

A small drag threshold (distance + time) prevents accidental selections on normal clicks.

### Selection Edge Autoscroll

Holding an ordinary character drag on the top or bottom row of a scrollable
surface scrolls that surface and keeps extending the selection into newly
revealed content. The selection retains AgNode identity plus grapheme-gap
endpoints; scrolling only reprojects those endpoints into current terminal
cells. Replacing or unmounting either endpoint's content invalidates the range
atomically instead of leaving a highlight attached to different characters.

There is one pointer-selection edge policy. It emits synthetic wheel events to
the nearest existing scroll owner, so `ScrollArea`, a plain scrolling `Box`, and
specialized virtualized adapters continue to own offsets, bounds, and motion.
Three nearby facilities remain intentionally separate:

- `AutoScrollingBox` is the default wheel-to-offset adapter for a plain
  `overflow="scroll"` Box; it is not selection policy.
- ListView `follow="end"` is append-time tail-follow policy; it does not respond
  to a pointer selection gesture.
- Copy-mode's keyboard auto-scroll moves its buffer cursor after keyboard
  commands; it does not resolve document endpoints or dispatch pointer motion.

Word/line click granularity and Shift+drag retain their existing buffer
semantics. Edge autoscroll applies only to ordinary document-aware character
drags.

### Word and Line Selection

- **Double-click**: Select the word under the cursor (whitespace/punctuation boundaries)
- **Triple-click**: Select the entire line

Both use the existing double-click detection (300ms window, 2-cell threshold) extended to triple-click.

### Copy Behavior

By default, the runtime emits OSC 52 with the finalized selection text on every drag-finish and on double / triple click — equivalent to the "copy on select" behavior in iTerm, modern Terminal.app, Ghostty, and Claude Code's NO_FLICKER mode. The same OSC 52 path covers both contexts:

- **Inside tmux** the sequence writes to tmux's own paste buffer. To forward to the host clipboard, set `set -g set-clipboard on` in your `.tmux.conf`.
- **Over SSH (or directly in the host terminal)** the OSC 52 reaches the terminal emulator and writes to the system clipboard.

The drag-vs-click threshold (a different cell than the mousedown anchor) prevents OSC 52 emissions on plain clicks — a single-character selection from a stray click never reaches the clipboard.

To suppress auto-copy without losing selection highlighting, pass `copyOnSelect: false` to `run()` / `createApp()`:

```tsx
import { run } from "silvery/runtime"

const handle = await run(<App />, { copyOnSelect: false })
await handle.waitUntilExit()
// ↳ selection still highlights, but mouse-up does not write the clipboard.
//   Copy-mode `y` and explicit `createOsc52Backend(stdout).write({ text })`
//   (see Clipboard guide) still work on demand.
```

This is useful for apps that prefer explicit copy gestures only — for example, a viewer that uses selection ranges for in-app navigation without leaking text to the system clipboard.

## Shift+Drag Buffer Selection

When Silvery captures mouse events, native terminal selection is unavailable. Shift+drag is the escape hatch for raw buffer-wide selection. It bypasses document-aware scopes and `userSelect="none"` hit gating, so users can still select exactly what they see on screen.

```
Shift + drag → raw terminal-buffer selection
               ignores document selection scopes
               ignores userSelect="none"
```

`userSelect="contain"` remains a hard boundary for normal document-aware drags.
Shift+drag is the deliberate override for terminal-style selection.

## Contain Boundaries

`userSelect="contain"` creates a selection boundary. Selection started inside a container cannot extend beyond its edges — the selection range is clamped to the container's screen rect.

```tsx
function Dialog() {
  return (
    <Box userSelect="contain" borderStyle="round" padding={1}>
      <Text>Select this text — it won't escape the dialog</Text>
      <Text>Even if you drag way past the border</Text>
    </Box>
  )
}
```

### Nested Boundaries

When boundaries are nested, the **innermost `contain` wins**:

```tsx
<Box userSelect="contain">
  {" "}
  {/* outer boundary */}
  <Text>Title</Text>
  <Box userSelect="contain">
    {" "}
    {/* inner boundary — wins */}
    <Text>Scrollable content</Text>
  </Box>
</Box>
```

Selection started in the inner container is scoped to the inner container, even though the outer container also has `contain`. This is different from ordinary document-aware selection: ordinary selectable ancestors can expand to a common parent during drag, while `contain` is a hard CSS-style clamp.

### Independence from Overflow

`userSelect="contain"` is independent of `overflow`. A Box can clip overflow without constraining selection, or constrain selection without clipping overflow:

```tsx
{
  /* Clips content, but selection can cross into adjacent panes */
}
;<Box overflow="hidden">...</Box>

{
  /* Doesn't clip, but selection stays inside */
}
;<Box userSelect="contain">...</Box>

{
  /* Both: clips AND constrains selection */
}
;<Box overflow="hidden" userSelect="contain">
  ...
</Box>
```

## Keyboard Copy-Mode

Enter copy-mode with a keybinding to navigate and select text without the mouse. Vim-style navigation:

| Key       | Action                     |
| --------- | -------------------------- |
| `h/j/k/l` | Move cursor                |
| `w/b/e`   | Word motion                |
| `0/$`     | Line start/end             |
| `v`       | Start character visual     |
| `V`       | Start line visual          |
| `y`       | Yank selection → clipboard |
| `Esc`     | Exit copy-mode             |

Copy-mode shares the selection range with mouse selection. If you start a mouse drag during copy-mode, the mouse takes over and copy-mode exits.

## How It Works

Selection operates with **component-tree scopes and semantic content
endpoints**. Components never re-render for selection changes. The runtime uses
the AgNode tree to choose a scope, retains ordinary mouse-drag endpoints as
AgNode identity plus grapheme gaps, and projects the active range into buffer
coordinates for the existing headless selection machine and renderer.

1. **Render phase**: Text-origin cell writes carry a `SELECTABLE_FLAG` (bit 31) based on resolved `userSelect`; structural writes do not
2. **Mouse input**: Resolves the anchor/focus AgNode chains and chooses the nearest common selectable ancestor, unless Shift requests raw buffer selection
3. **Semantic range**: Ordinary character drags retain grapheme-gap endpoints; content replacement or unmount invalidates both, while raw/word/line modes keep their buffer contract
4. **Selection machine**: Receives the current projected `SelectionRange` (anchor + head coordinates) clamped to the active scope
5. **Style composition**: Selected cells get highlight styling before diff/output
6. **Output**: Normal diff renderer outputs the composed cells — one pass, no overlay

This means selection composes correctly with existing cell styles, wide characters, and find highlights — all handled by the normal renderer.

## See Also

- [Clipboard](/guide/clipboard) — clipboard backends, semantic copy, paste handling
- [Find](/guide/find) — buffer search, virtual list search, match navigation
- [Event Handling](/guide/event-handling) — mouse events, pointer props
