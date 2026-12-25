# ScrollbackList

::: warning Removed — nothing replaces it
`silvery` does not export `ScrollbackList`, `ScrollbackView` or the `useScrollback` hook, and there is no replacement component. This page keeps its address so old links land on the truth rather than on instructions that fail.

For the two halves this component tried to join:

- **History that leaves the live region.** [`Static`](./Static.md) renders content once above the dynamic output, which is the mechanism that puts completed items into the terminal's own scrollback.
- **A live list that does not render everything.** [ListView](./ListView.md) gives one virtualized viewport with its own keyboard and wheel navigation.

The old props (`isFrozen`, `markers`, `maxHistory`, `onRecovery`) belonged to a component nothing implements, so they are not documented here.
:::

## See Also

- [Static](./Static.md) — write-once rendering for finished items
- [ListView](./ListView.md) — the virtualized list that does exist
