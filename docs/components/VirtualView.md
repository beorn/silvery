# VirtualView

::: warning Removed — use ListView
`silvery` no longer exports `VirtualView`; `import { VirtualView } from "silvery"` fails, and there is no wrapper left behind. App-managed scrolling with items mounted from scroll position is [ListView](./ListView.md)'s passive mode: give it a `height` and it renders only the visible window plus overscan, leaving scroll position to the parent through `scrollTo`.
:::

## Migration

| Old `VirtualView` prop                                                                                                       | `ListView` prop  | Notes                 |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------- | --------------------- |
| `keyExtractor`                                                                                                               | `getKey`         |                       |
| `estimateHeight`                                                                                                             | `estimateHeight` | Same name and meaning |
| `scrollTo`, `overscan`, `maxRendered`, `scrollPadding`, `overflowIndicator`, `gap`, `renderSeparator`, `width`, `listFooter` | unchanged        | Same names            |

```tsx
import { ListView } from "silvery"

;<Screen>
  <Header />
  <ListView
    items={logs}
    height={20}
    estimateHeight={() => 3}
    scrollTo={scrollTarget}
    renderItem={(item) => <LogEntry data={item} />}
  />
  <StatusBar />
</Screen>
```

## See Also

- [ListView](./ListView.md) — the component that replaced this one
