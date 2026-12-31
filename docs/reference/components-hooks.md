# Components & Hooks

This is a quick-reference index of all Silvery components and hooks. For detailed usage, see the [Components Guide](/guide/components) and the individual API pages.

## Components

### Layout

| Component                          | Description                                       | API  |
| ---------------------------------- | ------------------------------------------------- | ---- |
| [Box](/api/box)                    | Flexbox container with borders, padding, overflow | Core |
| [Spacer](/api/spacer)              | Flexible space that fills available room          | Core |
| [Newline](/api/newline)            | Line break                                        | Core |
| [SplitPane](/components/SplitPane) | Controlled resizable two-child layout             | UI   |
| [SplitView](/components/SplitView) | Recursive binary-tree pane renderer               | UI   |

### Text & Display

| Component                      | Description                                    | API  |
| ------------------------------ | ---------------------------------------------- | ---- |
| [Text](/api/text)              | Styled text with color, bold, italic, wrapping | Core |
| [Static](/api/static)          | Non-updating content (logs, completed items)   | Core |
| [Transform](/guide/components) | Per-line string transformation                 | Core |
| [Badge](/guide/components)     | Styled label/tag                               | UI   |
| [Divider](/guide/components)   | Horizontal rule                                | UI   |
| [Link](/guide/components)      | OSC 8 hyperlink                                | UI   |
| [Image](/guide/components)     | Kitty graphics / Sixel with text fallback      | UI   |

### Input

| Component                       | Description                                         | API |
| ------------------------------- | --------------------------------------------------- | --- |
| [TextInput](/guide/components)  | Single-line text input with readline shortcuts      | UI  |
| [TextArea](/guide/components)   | Multi-line text editor with cursor, selection, undo | UI  |
| [SelectList](/guide/components) | Single-select list with keyboard navigation         | UI  |
| [Toggle](/guide/components)     | Boolean toggle                                      | UI  |
| [Button](/guide/components)     | Clickable button                                    | UI  |

### Data Display

| Component                     | Description                        | API |
| ----------------------------- | ---------------------------------- | --- |
| [Table](/guide/components)    | Column-aligned table with headers  | UI  |
| [ListView](/guide/components) | O(1) scroll for thousands of items | UI  |
| [TreeView](/guide/components) | Expandable/collapsible tree        | UI  |

### Feedback

| Component                               | Description                                | API |
| --------------------------------------- | ------------------------------------------ | --- |
| [Spinner](/guide/components)            | Animated spinner (dots, line, arc, bounce) | UI  |
| [Pulse](/reference/components#pulse)    | Local or app-synchronized text pulse       | UI  |
| [ProgressBar](/guide/components)        | Determinate and indeterminate progress     | UI  |
| [Meter](/guide/components)              | Level gauge with fitted overlay label      | UI  |
| [Toast / useToast()](/guide/components) | Auto-dismiss notifications                 | UI  |
| [Skeleton](/guide/components)           | Loading placeholder                        | UI  |

### Overlays & Navigation

| Component                                            | Description                           | API |
| ---------------------------------------------------- | ------------------------------------- | --- |
| [ModalDialog](/guide/components)                     | Modal overlay with focus trapping     | UI  |
| [CommandPalette](/guide/components)                  | Fuzzy-search command palette (Ctrl+K) | UI  |
| [PickerDialog / PickerList](/guide/components)       | Selection dialog                      | UI  |
| [Tooltip](/guide/components)                         | Contextual tooltip overlay            | UI  |
| [Tabs / TabList / Tab / TabPanel](/guide/components) | Tabbed interface                      | UI  |
| [Breadcrumb](/components/Breadcrumb)                 | Actionable single-line path trail     | UI  |
| [SyntaxHighlighter](/components/SyntaxHighlighter)   | Shiki-backed source presentation      | UI  |

### Layout Wrappers

| Component                             | Description                            | API   |
| ------------------------------------- | -------------------------------------- | ----- |
| [ThemeProvider](/guide/styling)       | Theme context provider                 | Theme |
| [ErrorBoundary](/guide/components)    | React error boundary with reset        | UI    |
| [Console](/guide/components)          | Captures `console.log` output          | UI    |
| [Form / FormField](/guide/components) | Form layout with labels and validation | UI    |

## Hooks

### Layout & Measurement

| Hook                                       | Description                                      | API  |
| ------------------------------------------ | ------------------------------------------------ | ---- |
| [useBoxRectDangerously](/api/use-box-rect) | Component's content dimensions (synchronous)     | Core |
| useScrollRect                              | Component's screen-space position and dimensions | Core |

### Input & Interaction

| Hook                                         | Description                              | API  |
| -------------------------------------------- | ---------------------------------------- | ---- |
| [useHotkey](/api/use-hotkey)                 | Semantic command binding                 | Core |
| [useHotkeyMap](/api/use-hotkey#usehotkeymap) | Multiple semantic command bindings       | Core |
| [useTextInput](/api/use-text-input)          | Typed and pasted text for custom editors | Core |
| [useInput](/api/use-input)                   | Low-level Ink-compatible keyboard input  | Core |
| [useRawKeyEvent](/api/use-raw-key-event)     | Protocol-level key observation           | Core |
| usePaste                                     | Bracketed paste handler                  | Core |
| useCursor                                    | Terminal cursor positioning (IME)        | Core |

### Focus

| Hook                       | Description                       | API  |
| -------------------------- | --------------------------------- | ---- |
| [useFocus](/api/use-focus) | Focus state for a component       | Core |
| useFocusManager            | Programmatic focus control        | Core |
| useFocusWithin             | Whether any descendant is focused | Core |

### App Lifecycle

| Hook                         | Description                      | API  |
| ---------------------------- | -------------------------------- | ---- |
| [useApp](/api/use-app)       | App-level methods (exit, panic)  | Core |
| usePanic                     | Fatal diagnostics after TUI exit | Core |
| [useStdout](/api/use-stdout) | stdout stream access             | Core |

### Animation

| Hook                  | Description                               | API |
| --------------------- | ----------------------------------------- | --- |
| useAnimation          | Frame-based animation with easing         | UI  |
| useAnimatedTransition | Animated value transitions                | UI  |
| usePulse              | Local or app-synchronized two-phase clock | UI  |
| useSynchronizedPhase  | App-scoped shared multi-step phase clock  | UI  |

### Data & State

| Hook     | Description                   | API |
| -------- | ----------------------------- | --- |
| useToast | Toast notification management | UI  |

## See Also

- [Components Guide](/guide/components) -- Detailed usage with examples
- [Box API](/api/box) -- Full Box props reference
- [Text API](/api/text) -- Full Text props reference
- [Hooks Guide](/guide/hooks) -- Detailed hook documentation
