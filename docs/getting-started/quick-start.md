# Quick Start

Polished terminal apps in React.

Silvery is a React renderer for terminal applications. The core API (`Box`, `Text`, `useInput`) works like other React terminal renderers, adding responsive layout, native scrolling, and cell-level incremental rendering.

**Prerequisites:** Node.js >= 24.0 (or Bun >= 1.0) and React >= 19.3.

## Installation

Create a new project folder and install `silvery` and `react` (npm also installs `react` automatically via peer dependency if omitted; listing it explicitly keeps `package.json` clear):

::: code-group

```bash [npm]
mkdir my-tui && cd my-tui
npm init -y
npm pkg set type=module
npm install silvery react
npm install -D tsx typescript @types/react
```

```bash [bun]
mkdir my-tui && cd my-tui
bun init -y
bun add silvery react
```

:::

Under Node.js with `tsx`, add a `tsconfig.json` so TSX uses the automatic React JSX runtime:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "skipLibCheck": true,
    "noEmit": true
  }
}
```

> **One package is all you need.** `silvery` includes components, hooks, themes, Ink/Chalk compatibility (`silvery/ink`, `silvery/chalk`), runtime (`silvery/runtime`), and testing (`silvery/test`).

## Your First App

Create a file called `app.tsx`:

```tsx
import { render, Box, Text } from "silvery"

function App() {
  return (
    <Box borderStyle="round" padding={1}>
      <Text>Hello from Silvery!</Text>
    </Box>
  )
}

await render(<App />).run()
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

You should see a rounded box with "Hello from Silvery!" inside. Press `Ctrl+C` to exit.

> **Entry points:** `await render(<App />).run()` (from `silvery`) starts the app and waits until it exits — the simplest way to run a component. When you need shared app state or fine-grained runtime options, use `run()` or `createApp()` from `silvery/runtime` — see [Building an App](/guide/terminal-apps).

## Responsive Layout

Components can query their container's committed layout dimensions with `useBoxRectDangerously()` — no prop drilling needed (returns `{ x: 0, y: 0, width: 0, height: 0 }` on first render, then updates once layout commits):

```tsx
import { render, Box, Text, useBoxRectDangerously } from "silvery"

function SizedBox() {
  const { width, height } = useBoxRectDangerously()
  return (
    <Box borderStyle="single" flexGrow={1}>
      <Text>
        I am {width}x{height}
      </Text>
    </Box>
  )
}

function App() {
  return (
    <Box flexDirection="row" width="100%">
      <SizedBox />
      <SizedBox />
      <SizedBox />
    </Box>
  )
}

await render(<App />).run()
```

Each `SizedBox` displays its computed dimensions.

## Interactive Lists

`SelectList` gives you keyboard-navigable selection out of the box — arrow keys, j/k, Home/End, disabled items, and scroll windowing. No manual `useInput()` or cursor state needed:

```tsx
import { render, Box, Text, SelectList } from "silvery"

function App() {
  return (
    <Box flexDirection="column" padding={1}>
      <Text bold>Pick a framework:</Text>
      <SelectList
        items={[
          { label: "React", value: "react" },
          { label: "Vue", value: "vue" },
          { label: "Svelte", value: "svelte" },
          { label: "Angular (coming soon)", value: "angular", disabled: true },
        ]}
        onSelect={(item) => console.log(`Selected: ${item.value}`)}
        maxVisible={5}
      />
    </Box>
  )
}

await render(<App />).run()
```

For large datasets, use `ListView` with `nav` — it renders only the rows in view and handles keyboard navigation (j/k, arrows, Page Up/Down, Home/End):

```tsx
import { render, ListView, Text } from "silvery"

const items = Array.from({ length: 1000 }, (_, i) => `Item ${i + 1}`)

function App() {
  return (
    <ListView
      items={items}
      height={15}
      nav
      renderItem={(item, _index, meta) => <Text inverse={meta.isCursor}> {item} </Text>}
      onSelect={(index) => console.log(`Selected: ${items[index]}`)}
    />
  )
}

await render(<App />).run()
```

## Next Steps

- [Components](/guide/components) -- Learn about Box, Text, and other components
- [Building an App](/guide/terminal-apps) -- From a single counter to shared state and mouse events
- [API Reference](/api/box) -- Complete API documentation
