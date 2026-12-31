# Components

Silvery provides layout, text, input, and display components for building terminal UIs.

## Box

The primary layout component. Uses CSS flexbox for layout.

```tsx
import { Box, Text } from "silvery"

function Layout() {
  return (
    <Box flexDirection="row" justifyContent="space-between">
      <Text>Left</Text>
      <Text>Right</Text>
    </Box>
  )
}
```

### Scrolling

Use `overflow="scroll"` with `scrollTo` for automatic scrolling:

```tsx
<Box flexDirection="column" overflow="scroll" scrollTo={selectedIndex}>
  {items.map((item, i) => (
    <Text key={i} inverse={i === selectedIndex}>
      {item}
    </Text>
  ))}
</Box>
```

See [Scrolling Guide](/guide/scrolling) for details.

### Props

| Prop             | Type                                                                          | Default        | Description                 |
| ---------------- | ----------------------------------------------------------------------------- | -------------- | --------------------------- |
| `flexDirection`  | `"row" \| "column" \| "row-reverse" \| "column-reverse"`                      | `"row"`        | Main axis direction         |
| `flexGrow`       | `number`                                                                      | `0`            | Grow factor                 |
| `flexShrink`     | `number`                                                                      | `1`            | Shrink factor               |
| `flexBasis`      | `number \| string`                                                            | -              | Initial size                |
| `justifyContent` | `"flex-start" \| "flex-end" \| "center" \| "space-between" \| "space-around"` | `"flex-start"` | Main axis alignment         |
| `alignItems`     | `"flex-start" \| "flex-end" \| "center" \| "stretch"`                         | `"stretch"`    | Cross axis alignment        |
| `padding`        | `number`                                                                      | `0`            | Padding on all sides        |
| `paddingX`       | `number`                                                                      | `0`            | Horizontal padding          |
| `paddingY`       | `number`                                                                      | `0`            | Vertical padding            |
| `margin`         | `number`                                                                      | `0`            | Margin on all sides         |
| `width`          | `number \| string`                                                            | -              | Fixed or percentage width   |
| `height`         | `number \| string`                                                            | -              | Fixed or percentage height  |
| `minWidth`       | `number`                                                                      | -              | Minimum width               |
| `minHeight`      | `number`                                                                      | -              | Minimum height              |
| `borderStyle`    | `"single" \| "double" \| "round" \| "bold" \| "classic"`                      | -              | Border style                |
| `borderColor`    | `string`                                                                      | -              | Border color                |
| `overflow`       | `"visible" \| "hidden" \| "scroll"`                                           | `"visible"`    | Overflow behavior           |
| `scrollTo`       | `number`                                                                      | -              | Child index to keep visible |

## Text

Renders text with styling. Supports styled strings from `silvery/chalk` (built into `silvery`, no separate install needed).

```tsx
import { Text } from "silvery"
import chalk from "silvery/chalk"

function Status() {
  return (
    <>
      <Text color="green" bold>
        Success!
      </Text>
      <Text>{chalk.red.bold("Error!")}</Text>
    </>
  )
}
```

### Wrapping and Truncation

Text wraps at word boundaries by default (`wrap="wrap"`). Pass `wrap="truncate"` (or `"truncate-end"`, `"truncate-start"`, `"truncate-middle"`) to fit text onto a single line with an ellipsis, or `wrap="clip"` to hard-cut without an ellipsis:

```tsx
<Box width={20}>
  <Text wrap="truncate">This is a very long text that will be truncated</Text>
</Box>
// Output: "This is a very long…"
```

### Props

| Prop              | Type                                                                                                                                          | Default  | Description                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------- |
| `color`           | `string`                                                                                                                                      | -        | Text color or `$token`                                         |
| `backgroundColor` | `string`                                                                                                                                      | -        | Background color or `$token`                                   |
| `bold`            | `boolean`                                                                                                                                     | `false`  | Bold text                                                      |
| `italic`          | `boolean`                                                                                                                                     | `false`  | Italic text                                                    |
| `underline`       | `boolean`                                                                                                                                     | `false`  | Underlined text                                                |
| `strikethrough`   | `boolean`                                                                                                                                     | `false`  | Strikethrough text                                             |
| `inverse`         | `boolean`                                                                                                                                     | `false`  | Swap foreground/background                                     |
| `wrap`            | `"wrap" \| "wrap-truncate" \| "hard" \| "even" \| "truncate" \| "truncate-start" \| "truncate-middle" \| "truncate-end" \| "clip" \| boolean` | `"wrap"` | Text wrapping behavior (`false` truncates at the end with `…`) |

For subdued text, use semantic theme tokens such as `color="$fg-muted"` rather than terminal dim attributes — see [Styling](/guide/styling).

## Newline

Renders a newline character.

```tsx
import { Newline, Text } from "silvery"

function TwoLines() {
  return (
    <Text>
      Line 1
      <Newline />
      Line 2
    </Text>
  )
}
```

## Spacer

Flexible space that expands to fill available room.

```tsx
import { Box, Spacer, Text } from "silvery"

function Layout() {
  return (
    <Box>
      <Text>Left</Text>
      <Spacer />
      <Text>Right</Text>
    </Box>
  )
}
```

## Static

Renders content that won't be updated. Useful for logs or output that scrolls up.

```tsx
import { useState } from "react"
import { Static, Box, Text } from "silvery"

function App() {
  const [logs] = useState<string[]>(["Started", "Connected"])

  return (
    <Box flexDirection="column">
      <Static items={logs}>{(log, i) => <Text key={i}>{log}</Text>}</Static>
      <Text>Current status...</Text>
    </Box>
  )
}
```

### Props

| Prop       | Type                                    | Description              |
| ---------- | --------------------------------------- | ------------------------ |
| `items`    | `T[]`                                   | Array of items to render |
| `children` | `(item: T, index: number) => ReactNode` | Render function          |

## Input Components

### TextInput

Single-line text input with full readline shortcuts (Ctrl+A/E, Ctrl+K/U, Alt+B/F, Ctrl+Y with kill ring).

```tsx
import { useState } from "react"
import { TextInput } from "silvery"

function MyInput() {
  const [text, setText] = useState("")
  return (
    <TextInput
      value={text}
      onChange={setText}
      onSubmit={(val) => console.log(val)}
      placeholder="Type here..."
      prompt="> "
    />
  )
}
```

### TextArea

Multi-line text editing with cursor navigation, line wrapping, and text selection.

```tsx
import { useState } from "react"
import { TextArea } from "silvery"

function MyEditor() {
  const [text, setText] = useState("")
  return (
    <TextArea
      value={text}
      onChange={setText}
      fieldSizing="fixed"
      rows={5}
      placeholder="Type here..."
      submitKey="ctrl+enter"
      onSubmit={(val) => console.log(val)}
      scrollMargin={1}
    />
  )
}
```

| Prop           | Type                                      | Default        | Description                                               |
| -------------- | ----------------------------------------- | -------------- | --------------------------------------------------------- |
| `value`        | `string`                                  | -              | Current value (controlled)                                |
| `defaultValue` | `string`                                  | -              | Initial value (uncontrolled)                              |
| `onChange`     | `(value: string) => void`                 | -              | Called when value changes                                 |
| `onSubmit`     | `(value: string) => void`                 | -              | Called on submit key press                                |
| `submitKey`    | `"ctrl+enter" \| "enter" \| "meta+enter"` | `"ctrl+enter"` | Key combo to trigger submit                               |
| `fieldSizing`  | `"content" \| "fixed"`                    | `"content"`    | Auto-grow between `minRows`/`maxRows`, or fixed at `rows` |
| `rows`         | `number`                                  | `1`            | Visible rows when `fieldSizing="fixed"`                   |
| `minRows`      | `number`                                  | `1`            | Minimum visible rows when `fieldSizing="content"`         |
| `maxRows`      | `number`                                  | `8`            | Maximum visible rows when `fieldSizing="content"`         |
| `placeholder`  | `string`                                  | -              | Placeholder text when empty                               |
| `isActive`     | `boolean`                                 | -              | Override focus system                                     |
| `cursorStyle`  | `"block" \| "underline"`                  | `"block"`      | Hardware and inactive cursor style                        |
| `scrollMargin` | `number`                                  | `1`            | Context lines above/below cursor when scrolling           |
| `disabled`     | `boolean`                                 | `false`        | Ignore input and mute text                                |
| `maxLength`    | `number`                                  | -              | Maximum character count                                   |
| `testID`       | `string`                                  | -              | Test ID for focus system                                  |

Features: Shift+Arrow selection, Ctrl+A select all, Ctrl+Home/End document navigation, word-wise movement (Ctrl+Arrow), readline shortcuts (Ctrl+K/U/Y), column memory for vertical movement.

### SelectList

Single-select list with keyboard navigation (arrow keys, j/k, Home/End), disabled item support, and `maxVisible` for scroll windowing.

```tsx
import { SelectList } from "silvery"

function MyList() {
  return (
    <SelectList
      items={[
        { label: "React", value: "react" },
        { label: "Vue", value: "vue" },
        { label: "Svelte", value: "svelte" },
      ]}
      onSelect={(item) => console.log(item.value)}
    />
  )
}
```

### Toggle, Button

Simple interactive primitives for boolean toggles and clickable buttons.

## Display Components

| Component     | Description                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------- |
| `Spinner`     | Animated spinner with presets (dots, line, arc, bounce)                                      |
| `ProgressBar` | Determinate and indeterminate progress with custom fill                                      |
| `Table`       | Column-aligned table with header, per-column alignment                                       |
| `Badge`       | Styled label/tag                                                                             |
| `Divider`     | Horizontal rule                                                                              |
| `ListView`    | O(1) scroll for thousands of items — see [List Components](/guide/scrolling#list-components) |
| `Console`     | Renders `console.log` output captured by the Term (`term.console`)                           |
| `Transform`   | Per-line string transformation on children                                                   |
| `Image`       | Kitty graphics / Sixel with text fallback                                                    |
| `Link`        | OSC 8 hyperlink                                                                              |

## Pre-Styled Components

Higher-level pre-styled components using `$token` semantic colors. Import from `silvery`:

| Component                               | Description                                                      |
| --------------------------------------- | ---------------------------------------------------------------- |
| `Form` / `FormField`                    | Form layout with label, description, error message               |
| `ToastContainer` / `useToast()`         | Auto-dismiss notifications with severity levels                  |
| `CommandPalette`                        | Fuzzy-search command palette (Ctrl+K pattern)                    |
| `TreeView`                              | Expandable/collapsible tree with keyboard navigation             |
| `Breadcrumb`                            | Actionable path trail with mouse, keyboard, and focus navigation |
| `SyntaxHighlighter`                     | Shiki-backed live source-code presentation                       |
| `Tabs` / `TabList` / `Tab` / `TabPanel` | Tabbed interface with keyboard navigation                        |
| `Tooltip`                               | Contextual tooltip overlay                                       |
| `Skeleton`                              | Loading placeholder with configurable width/lines                |
| `ErrorBoundary`                         | React error boundary with `resetKeys` and `fallback`             |
| `ModalDialog`                           | Modal overlay with focus trapping                                |
| `PickerDialog` / `PickerList`           | Selection dialog                                                 |

These components use the theming system — import `ThemeProvider` and a theme from `silvery` (`defaultDarkTheme` or `defaultLightTheme`):

```tsx
import { ThemeProvider, defaultDarkTheme, Box, Text } from "silvery"

function ThemedApp() {
  return (
    <ThemeProvider theme={defaultDarkTheme}>
      <Box backgroundColor="$surface-bg" padding={1}>
        <Text color="$primary">Themed content</Text>
      </Box>
    </ThemeProvider>
  )
}
```

Any color prop starting with `$` is resolved against the active theme. See [Styling](/guide/styling) for the full token vocabulary.

## CLI Progress & Async Wrappers (`silvery/ui/*`)

Silvery includes standalone CLI progress helpers and ergonomic async wrappers as built-in subpaths — no extra package install needed.

**CLI mode** (direct stdout, no React):

```ts
import { Spinner, ProgressBar, MultiProgress } from "silvery/ui/cli"

const stop = Spinner.start("Loading...")
await doWork()
stop()
```

**Wrappers** (ergonomic async adapters):

```ts
import { withSpinner, withIterableProgress } from "silvery/ui/wrappers"

const data = await withSpinner(fetchData(), "Loading data...")
```

**Declarative steps**:

```ts
import { steps } from "silvery/ui/progress"

const loader = steps({ loadModules, parseConfig, validate })
await loader.run({ clear: true })
```

**React progress components** (for Silvery/Ink apps):

```tsx
import { Spinner, ProgressBar, Tasks, Task } from "silvery/ui/react"
import { TextInput, SelectList } from "silvery"
```
