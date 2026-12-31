# Search

Silvery has one search state machine: `search-overlay`. React applications use it through
`SearchProvider`; searchable views register their semantic data and reveal matches through their
own measured scroll surface. Search is therefore not limited to the currently painted terminal
buffer and works for virtualized or off-screen content. All components and helpers on this page
are exported from `silvery` (no extra package install needed).

## ListView

Wrap the searchable surface and `SearchBar` in one provider, then enable `ListView` search with a
plain-text projection:

```tsx
import { ListView, SearchBar, SearchProvider, Text } from "silvery"

function Files({ files }: { files: Array<{ name: string }> }) {
  return (
    <SearchProvider>
      <ListView
        items={files}
        height={20}
        search={{ getText: (file) => file.name }}
        renderItem={(file) => <Text>{file.name}</Text>}
      />
      <SearchBar />
    </SearchProvider>
  )
}
```

`Ctrl+F` opens search by default. While the bar is active, typing updates the query, `Enter` moves
to the next match, `Shift+Enter` moves to the previous match, and `Escape` closes the bar while
retaining results. Hosts with less/vim bindings can call `useSearch().open()`, `.next()`, and
`.prev()` from `/`, `n`, and `N`. Set `openOnCtrlF={false}` when the host reserves `Ctrl+F` for a
different command.

## DocumentView

`DocumentView` searches semantic blocks and reveals the matching block from measured layout
offsets:

```tsx
import {
  DocumentView,
  ScrollArea,
  SearchBar,
  SearchProvider,
  useScrollController,
  type DocumentBlock,
} from "silvery"

function DocViewer({
  blocks,
  plainTextFor,
}: {
  blocks: DocumentBlock[]
  plainTextFor: (block: DocumentBlock) => string
}) {
  const controller = useScrollController()

  return (
    <SearchProvider>
      <ScrollArea controller={controller}>
        <DocumentView
          blocks={blocks}
          search={{
            scrollController: controller,
            getText: plainTextFor,
          }}
        />
      </ScrollArea>
      <SearchBar />
    </SearchProvider>
  )
}
```

Semantic document adapters provide the text projection, so applications do not need to parse
rendered React children or terminal cells.

## SyntaxHighlighter

`SyntaxHighlighter` owns semantic source-line matching and measured reveal after hard wrapping.
Pass the same controller to its enclosing `ScrollArea` and its search config:

```tsx
import {
  ScrollArea,
  SearchBar,
  SearchProvider,
  SyntaxHighlighter,
  useScrollController,
} from "silvery"

function CodeViewer({ source, path }: { source: string; path: string }) {
  const controller = useScrollController()

  return (
    <SearchProvider>
      <ScrollArea controller={controller}>
        <SyntaxHighlighter
          language="typescript"
          code={source}
          search={{ id: path, scrollController: controller }}
        />
      </ScrollArea>
      <SearchBar />
    </SearchProvider>
  )
}
```

Without `search`, the component takes its original render path: no provider lookup, registration,
or per-line measurement.

## Custom searchable surfaces

Use `registerSearchable()` with `computeMatchRanges` (both exported from `silvery`) for a surface
that is neither a `ListView` nor a `DocumentView`:

```tsx
import { useEffect } from "react"
import { computeMatchRanges, useSearch } from "silvery"

function useTimelineSearch(rows: Array<{ text: string }>, scrollToRow: (row: number) => void) {
  const search = useSearch()

  useEffect(
    () =>
      search.registerSearchable("timeline", {
        search(query) {
          return rows.flatMap((row, index) =>
            computeMatchRanges(row.text, query).map((range) => ({
              row: index,
              startCol: range.start,
              endCol: range.end,
            })),
          )
        },
        reveal(match) {
          scrollToRow(match.row)
        },
      }),
    [search.registerSearchable, rows, scrollToRow],
  )
}
```

Always use `computeMatchRanges` from `silvery`; it is the canonical case-insensitive,
overlap-preserving matcher shared by the provider integrations.

## See also

- [ListView](/components/ListView)
- [Scrolling](/guide/scrolling)
- [Text selection](/guide/text-selection)
