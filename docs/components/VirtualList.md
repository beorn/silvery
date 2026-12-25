# VirtualList

::: warning Removed — use ListView
`silvery` no longer exports `VirtualList`; `import { VirtualList } from "silvery"` fails, and there is no wrapper left behind. The component is [ListView](./ListView.md), which merges viewport virtualization (only visible items plus overscan) and navigation (keyboard, wheel, cursor) into one component.
:::

## Migration

The old names do not follow the component: they were renamed when `ListView` took over. Map them as below.

| Old `VirtualList` prop           | `ListView` prop                | Notes                                        |
| -------------------------------- | ------------------------------ | -------------------------------------------- |
| `itemHeight`                     | `estimateHeight`               | Estimated height until the item is measured  |
| `itemHeight: (item, index) => n` | `estimateHeight: (index) => n` | The item is not passed to the estimator      |
| `keyExtractor`                   | `getKey`                       |                                              |
| `interactive`                    | `nav`                          | Keyboard and mouse-wheel navigation          |
| `selectedIndex`                  | `cursorKey`                    | Controlled cursor index                      |
| `onSelectionChange`              | `onCursor`                     |                                              |
| `isSelected` (`ItemMeta`)        | `isCursor` (`ListItemMeta`)    | Rendered per item through the third argument |

```tsx
import { ListView } from "silvery"

<ListView
  items={cards}
  height={20}
  estimateHeight={1}
  scrollTo={index}
  renderItem={(card, i) => <Text inverse={i === index}>{card.title}</Text>}
/>

// With built-in keyboard navigation:
<ListView
  items={cards}
  height={20}
  estimateHeight={1}
  nav
  cursorKey={index}
  onCursor={setIndex}
  onSelect={(i) => openCard(cards[i])}
  renderItem={(card, i, meta) => <Text inverse={meta.isCursor}>{card.title}</Text>}
/>
```

## See Also

- [ListView](./ListView.md) — the component that replaced this one
- [HorizontalVirtualList](./HorizontalVirtualList.md) — the horizontal sibling
