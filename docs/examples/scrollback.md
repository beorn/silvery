---
title: Scrollback — Inline Mode
description: Inline mode renders into the terminal's own scrollback instead of the alternate screen. The ScrollbackList and ScrollbackView components are gone — Static and ListView are what exist.
prev:
  text: Tables & Data
  link: /examples/tables
next:
  text: Terminal Protocols
  link: /examples/terminal
---

# Scrollback

Inline mode renders an app into the normal screen buffer instead of the alternate screen, so output that leaves the live region becomes part of the terminal's own history — scrollable, searchable, selectable, and still there after the app exits.

::: warning The components this page used to teach are gone
Earlier versions of this page documented `ScrollbackList` and `ScrollbackView`. Neither is exported by `silvery`, neither exists anywhere in its source, and there is no replacement component. Both pages keep their addresses and say so: [ScrollbackList](/components/ScrollbackList), [ScrollbackView](/components/ScrollbackView). The `useScrollback` hook they were built on is not exported either.

What does exist:

- [`Static`](/components/Static) for items that should be written once and left behind.
- [`ListView`](/components/ListView) for a virtualized live viewport.
- `render(<App />, term, { mode: "inline" })` for inline mode itself.
:::

## An inline app with real components

```tsx
import { Box, ListView, Static, Text, createTerm, render } from "silvery"
import { useState } from "react"

function App() {
  const [finished] = useState(["built packages/ansi", "built packages/ag"])
  const [live] = useState(["queued: packages/ag-react", "queued: packages/ag-term"])

  return (
    <Box flexDirection="column">
      {/* Finished work is written once, above the live region, and stays in history. */}
      <Static items={finished}>{(line) => <Text key={line}>{line}</Text>}</Static>

      <ListView items={live} height={5} renderItem={(line) => <Text>{line}</Text>} />
    </Box>
  )
}

using term = createTerm()
const app = render(<App />, term, { mode: "inline" })
await app.run()
```

## See Also

- [Static](/components/Static) — write-once rendering for finished items
- [ListView](/components/ListView) — the virtualized list
- [Scrolling](/guide/scrolling) — `overflow="scroll"` versus a virtualized list
