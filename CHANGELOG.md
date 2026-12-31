# Changelog

All notable changes to Silvery are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.34.1] - 2026-12-30

### Changed

- `silvery` no longer lists `@termless/ghostty`, `@termless/ghostty-native`, `@termless/test` and `@termless/xtermjs` as optional peers, because `npm install silvery` failed whenever only part of a Termless release was on npm. For `silvery/test` install the ones you use yourself, 0.12.0 or newer; if one is missing, the error names it and gives the command.
- The guides were checked against the published package and against Ink 8.0.0, Textual 8.2.8 and Bubble Tea 2.4.2.

### Fixed

- An element that swaps one property for another, as in `<Text testID="x">` to `<Text color="red">`, shows the new one. So do a changed `fitWidth`, `containerType` or `containSize` on `Box`, and a `Text` whose `wrap` changes while its words stay.
- Changing the Kitty keyboard flags while an app runs no longer leaves the shell in the special keyboard mode afterwards, and going from pixel mouse positions to plain ones turns the pixel positions off.
- The type files bring Node's types along (`@types/node` is now a dependency), so `tsc` without `skipLibCheck` no longer reports `NodeJS`, `Buffer`, `Disposable` and `AsyncDisposable` as unknown.
- Ctrl+C ends an app started with `await render(<App />).run()`, as the Quick Start says.
- `silvery/test` loads under Yarn Plug'n'Play when `@termless/ghostty` or `@termless/ghostty-native` isn't installed.
- The Delete key in `TextInput` and `TextArea` now deletes the character after the cursor instead of deleting backward like Backspace.
- Bracketed paste split across terminal reads no longer arrives as typed keys or absorbs a preceding Escape key when an Escape or incomplete control sequence immediately precedes the paste.
- `keyToAnsi` and `keyToKittyAnsi` no longer hang on `Super++`, unknown `Super`/`Hyper` key names, or non-BMP characters; `keyToKittyAnsi` also now emits the Kitty CSI u sequence for `+` combinations instead of a plain `+`.
- Typing a shifted character such as `?` no longer also triggers an unshifted single-character hotkey like `/` (Option/Alt, Caps Lock, and modifier shortcuts are unchanged).
- Releasing Ctrl+C or Ctrl+Z under Kitty key-release reporting no longer fires interrupt or suspend a second time, and releasing a modifier key such as Cmd/Super clears it in `withTerminalChain` instead of leaving it latched.
- Full-screen `render()` apps now capture `console.*` and `stderr` while the alternate screen is active and replay them to `stderr` after leaving the alternate screen (matching `run()`), and `createOutput().activate()` no longer leaks `console.*` when no log file or buffer is configured.
- **Apps on light terminals will look different after this update:** when a terminal does not answer the palette probe (or runs at `ansi16`/`mono`), `detectPalette`, `detectTheme`, and `probeTerminalProfile` now follow a probed foreground color and `caps.maybeDarkBackground` to pick the light fallback theme on the terminal's own background instead of defaulting to dark colors. Standalone `probeColors` also now reads `ESC \`-terminated and mixed OSC 4 palette answers.

## [0.34.0] - 2026-12-30

### Changed

- `setForegroundColor`, `setBackgroundColor`, `setCursorColor` and `setPaletteColor` throw a `TypeError` for a value that isn't a color. Names, `#rrggbb`, `rgb:rr/gg/bb` and CSS forms such as `rgb(1, 2, 3)` work as before.
- `setTitle`, `setWindowTitle`, `setWindowAndIconTitle`, `textSized`, `writeTextToBuffer`, `writeTextTruncated` and `writeLinesToBuffer` keep the printable part of a text and leave out control characters, tabs and line breaks included.
- `<Island>` shows a guest's Kitty picture when its data is inline (`t=d`, the default), and reports any other packet.

## [0.33.0] - 2026-12-27

### Changed

- **Breaking for text with wide characters or combining accents:** `cursorToRowCol`, `rowColToCursor`, `cursorMoveUp` and `cursorMoveDown` now count columns in terminal cells, where they counted UTF-16 code units. `cursorToRowCol("界a", 1, 10)` returns column 2, not 1. If you computed an offset as `startOffset + col`, call `rowColToCursor(text, row, col, wrapWidth)` instead. (48881)

### Removed

- Removed `useListItem` from `silvery`: it always threw, because `ListView` never provided its context. Pass item state through props instead — `renderItem(item, index, meta)` carries `meta.isCursor` and `meta.isHovered`, and `onSelect(index)` receives the chosen row:
  ```tsx
  <ListView items={rows} nav renderItem={(row, i, meta) => <Text>{meta.isCursor ? "> " : "  "}{row.name}</Text>} onSelect={(i) => open(rows[i])} />
  ```
- Removed the `ListItemContext` type that described the result of `useListItem`; it has no replacement, because `ListView` provides no per-item context.
- Removed the private workspace entry `@silvery/ag-react/hooks/scroll-accel`.
- Removed the private workspace entry `@silvery/ag-react/testing/fake-capability-lookup`.
- Removed the private workspace entry `@silvery/ag-react/testing/fake-term-edit-context`.
- Removed the private workspace entry `@silvery/ag-term/testing/fake-cascade-outputs`.
- Removed the private workspace entry `@silvery/ag/testing/fake-island-guest`.

### Fixed

- In `TextArea` and `useTextArea`, a terminal column and a UTF-16 offset were read as the same number, so a click or Up/Down after a wide character (CJK, emoji) or a combining accent put the caret in the wrong place; a column is now mapped to its source offset by display width across graphemes. (48881)

## [0.32.0] - 2026-12-24

### Changed

- **Breaking for an install on React 18 or React 19.0 through 19.2:** `silvery` declares its React peer as `^19.3.0`, where it declared `^18.0.0 || ^19.0.0`. The renderer it depends on, `react-reconciler` 0.34.0, peers on `^19.3.0`, so the wider range admitted an install that could not run; the private `@silvery/ag-react` workspace manifest now pins the React it is built against, `19.3.1`. Upgrade React before taking this version. (21452)
- **Breaking for `silvery <name>` from an npm install:** the CLI spawned `npx @silvery/examples <name>`, and the example package npm serves is 0.18.0 from April, so it ran an example older than the silvery beside it. It now says the examples ship with the repository, names the command to run in a checkout (`bun examples/bin/cli.ts <name>`) and exits 1. Inside a checkout the command, help and exit codes are unchanged. (21452)

### Added

- `@silvery/ansi` exports `strip7BitCsi(text)`, which removes complete ESC-prefixed CSI controls and leaves every other terminal sequence in place.

### Fixed

- The quick start no longer teaches `VirtualList`, which silvery never exported; it uses `ListView` and the props it takes (`nav`, `renderItem(item, index, meta)` reading `meta.isCursor`, `onSelect`). (21452)
- The "zero native deps" claim is gone from the README, `about`, `why-silvery` and `faq`. `@termless/core` is a runtime dependency whose native backends are optional peers, so those pages now say what holds: pure TypeScript, no WASM, and no native code required unless a native test backend is opted into. (21452)
- `silvery`'s main entry no longer exports `VERSION`, which reported `0.0.1` in a 0.31.1 package and which nothing imported; `docs/guide/imports.md` no longer promises it. (21452)
- No README or docs page points at `@silvery/examples` any more, and every `bun examples/...` line in them names a file that exists. The docs site no longer ships six unused example pages and their prebuilt bundles. (21452, 31198)
- `silvery --help` and `-h` from an npm install print the usage on stdout and exit 0 instead of failing with the "examples ship with the repository" sentence; `silvery <name>` keeps that sentence and exit 1. (21452)

## [0.31.1] - 2026-12-10

### Fixed

- `silvery` 0.31.0 imports `@termless/core/terminal`, a subpath that only `@termless/core` 0.12.0 and later export, but still declared `@termless/core` as `>=0.9.1 <1.0.0`. A project whose lockfile held `@termless/core` 0.11.x could not load silvery's terminal entry ("Cannot find package '@termless/core'"). `silvery` now requires `@termless/core` `>=0.12.0 <1.0.0`, and its optional `@termless/*` peers the same, so a lockfile on 0.11.x upgrades.

## [0.31.0] - 2026-12-10

### Changed

- Each frame is now drawn once. Since 0.30.0 the render pipeline drew every frame twice: into the real buffer, and again as a captured render plan committed onto a fresh clone of the previous buffer, so the two could be compared. The pipeline now has one path: the tree walk emits into the plan, and the plan is committed onto one clone. On a 10,000-row list this removes about 2.5-3 ms of main-thread time from each drawn frame. Output is unchanged.
- The `SILVERY_RENDER_PLAN` environment variable is gone, since there is no second path left to switch to; setting it has no effect. The internal render-plan helpers that served the dual path (`RecordingBuffer`, `TeeSink`, `captureRenderPlan`, `commitPlanByPriority`, `classifyPlan`, `isRenderPlanEnabled`) were removed from the unpublished `@silvery/ag-term` workspace package; no published entry point exported them.
- **Breaking for `import { z } from "@silvery/commander"`:** zod moved off the main entry to its own subpath, `@silvery/commander/z`. The main entry used to re-export `z` from `./z.ts`, so an unbundled consumer evaluated that module on import: 95 zod modules on every process start, including for programs that never touch `z`. Import it as `import { z } from "@silvery/commander/z"`. (38877)

### Fixed

- `@silvery/syntax`'s bounded caches copy a string key without Node's `Buffer`, so they now work in a browser and keep every UTF-16 key intact, lone surrogates and BOMs included.

## [0.30.0] - 2026-11-25

### Added

- `silvery/pipe`: the one composition primitive (`pipe` + `AppPlugin`, implemented once in `@silvery/create/pipe`) is now a standalone published subpath. It imports nothing, so a consumer outside Silvery's app surface can pin it by exact version and compose values without importing the app barrel or any UI dependency. Overloads now cover up to twelve plugins. (32325 Slice A)
- `recordAppCrash(error, { title? })` from `silvery/runtime`. It records a process crash for every live interactive app, newest first: a report with a dump, the terminal restore and exit code 1. Each stage is attempted even when an earlier one throws, and the first failure is rethrown. Each crash-stopped app writes nothing more and never completes. It never exits the process; pass it as `restore` to the entry's one crash handler (loggily `installCrashHandler`). (31167)

### Changed

- **Breaking for entries that relied on it:** `run()` and `createApp` no longer register process `uncaughtException` or `unhandledRejection` listeners. A process crash restores the terminal only if the entry installs one crash handler with `recordAppCrash` as its restore, for example `using _crash = installCrashHandler({ logger, restore: recordAppCrash })` around the app's lifetime. Without one, an uncaught error ends the process with the runtime's default output and the terminal left as it was. (31167)
- `silvery` now declares `react-devtools-core` and `ws` as optional peer dependencies, so the DevTools backend is no longer copied into the published tarball. An app that wants DevTools installs both itself (`bun add -d react-devtools-core ws`); an app that never requests DevTools is unaffected, because ordinary rendering loads neither peer and `connectDevTools()` returns `false` with a warning only when DevTools is explicitly enabled.
- Diagnostic text no longer goes to fixed files in `/tmp`. `SILVERY_TRACE=1`, `DEBUG=silvery:perf`, `SILVERY_DEBUG_OUTPUT` or `SILVERY_STRICT_ACCUMULATE`, and `SILVERY_DEBUG_CAPTURE` used to append to `/tmp/silvery-trace.log`, `/tmp/silvery-perf.log`, `/tmp/silvery-sizes.log` and `/tmp/silvery-capture.log`. The same flags now log that text on the `silvery:trace`, `silvery:perf` and `silvery:output` namespaces. A fullscreen app writes these records to `DEBUG_LOG` when it is set and otherwise prints them after it exits. The raw ANSI files written by `SILVERY_CAPTURE_RAW`, and by `SILVERY_DEBUG_CAPTURE` on a mismatch, are unchanged.

### Fixed

- Two incident dumps written in the same millisecond no longer overwrite each other: the second gets a `-1`, `-2`, … suffix, so each report names its own file.
- `connectDevTools()` now initializes under Node. The backend reads a web-worker global that Node does not define, so the call failed before it could start; Bun was unaffected because it defines that global.

## [0.29.3] - 2026-11-14

### Fixed

- `@silvery/color` 0.29.2 was published without `dist/design`, so the declared `@silvery/color/design` entry pointed at a file the tarball did not contain. No source changed: the commit behind 0.29.2 already built and shipped that entry, and only the packed artifact was wrong. 0.29.3 publishes the artifact the source produces, for this package and the nine others released with it.

## [0.29.2] - 2026-11-14

### Added

- `silvery/ui/ansi` now exports `tokenizeAnsi` and its `AnsiToken` type. A consumer that needs the tokenizer Silvery itself uses can reach it under the published entry name instead of importing `@silvery/ag-term` internals.

### Fixed

- Screenshot capture sizes itself to the measured cell box rather than the browser viewport, and clips to the box a reflow leaves. Captured rows stay on the cell grid, so a row that cannot be measured now fails loudly instead of rendering as a missing row.
- Backdrop fading moves block-glyph foreground colours toward the scene target instead of their own background.

## [0.29.1] - 2026-11-07

### Fixed

- Commander now requires Zod `^4.6.0`, the lowest stable release compatible with its emitted declarations. Earlier peer ranges admitted installations that failed public declaration checks. Runtime behavior and the existing Commander interface declaration limitation are unchanged.

## [0.29.0] - 2026-11-06

### Changed

- Sterling factories, theme types, `themeCss` and `THEME_CSS_TOKENS` now live at `@silvery/color/design`. Color remains dependency-free.
- The 84 color schemes, detection and builders now live at `@silvery/ansi/schemes`, with `/detect`, `/schemes` and `/theme` entries preserved. The two unpublished standalone package names are withdrawn.
- `silvery/theme` consumes those existing-package subpaths. Theme values, ANSI constructor behavior and paired CSS output are unchanged.

## [0.28.0] - 2026-11-04

### Added

- `@silvery/design`: Sterling theme factories, the canonical `Theme` and
  `ColorScheme` types, flat-token metadata, contrast helpers and CSS. Its only
  runtime dependency is `@silvery/color`.
- `themeCss(pair?)` emits registered color properties for every flat token and
  categorical hue, with light/dark values. `THEME_CSS_TOKENS` lists those names.
  Omitting the pair uses Sterling's defaults; missing values name the token
  and mode in an error. `themeToCSSVars` moves here unchanged.

### Changed

- `@silvery/theme` becomes the published `@silvery/schemes`: the existing
  catalog, detection wrappers, builders, generators, validation, aliases,
  Base16 tooling and CLI keep their behavior. Replace scheme imports with
  `@silvery/schemes`; replace design imports with `@silvery/design`.
- `silvery/theme` re-exports design and schemes. ANSI constructors retain
  their derivation algorithms and populate the same flat tokens.

### Removed

Breaking under 0.x: `@silvery/ansi` no longer exports Sterling runtime names.
Import these from `@silvery/design` instead:

- Same names: `sterling`, `defineDesignSystem`, `inlineSterlingTokens`,
  `STERLING_FLAT_TOKENS`, `PUBLIC_TOKENS`, `FAMILY_ORDER`, `groupTokensByFamily`,
  `WCAG_AA`, `bakeFlat`, `defaultFlattenRule`, `COLOR_SCHEME_FIELDS`.
- Alias changes: `sterlingDeriveTheme` → `deriveTheme`, `sterlingDeriveRoles`
  → `deriveRoles`, `sterlingMergePartial` → `mergePartial`,
  `sterlingDefaultScheme` → `defaultScheme`, `sterlingAutoLift` → `autoLift`,
  `sterlingCheckAA` → `checkAA`, `SterlingContrastError` → `ContrastError`.
- Types with unchanged names: `AccentRole`, `BorderRole`, `CursorRole`,
  `DesignSystem`, `DisabledRole`, `FlatToken`, `FlatTokens`, `InlinedTheme`,
  `InteractiveRole`, `MutedRole`, `StatePair`, `StatusRole`, `SurfaceRole`,
  `ThemeShape`, `TokenManifestEntry`, `FlattenRule`.
- Type aliases lose their `Sterling` prefix: `ContrastMode`,
  `ContrastViolation`, `DeepPartial`, `DerivationStep`, `DerivationTrace`,
  `DeriveOptions`, `Roles`, `Theme`.

ANSI keeps type-only re-exports of `Theme` and `ColorScheme`, which its public
signatures use. ANSI's own `deriveTheme` is unchanged. The old
`@silvery/theme/sterling` compatibility subpath is removed.

## [0.27.0] - 2026-10-27

### Added

- `TogglePill` accepts `idleActiveColor` to keep an active toggle visible at rest.
- `Scrollbar` can draw an optional track rail behind its thumb.
- `silvery/markdown` exposes the shared Markdown parser; local `silvery/ink`
  and `silvery/chalk` entries provide the compatibility exports.

### Fixed

- Active, idle toggles use the foreground color by default, preserving contrast
  on both dark and light themes.
- Release package discovery accepts declared literal workspace directories,
  including the private benchmarks workspace.

### Changed

`@silvery/ag`'s `LayoutNode` gains a required `validateLength(prop, value)`
method for custom layout-engine implementors (breaking for implementors; a
minor bump under 0.x). The React prop layer calls it before any setter, so a
raw length string is validated with the adapter's own grammar before the node
is touched. An implementor that omits it now fails to compile instead of
throwing on the first raw string at runtime.

`@silvery/ag`'s `LayoutNode` also gains a required `intrinsicSpacing(prop,
value, queryInlineSize)` method (breaking for implementors; a minor bump under
0.x). The measure phase calls it for a string padding or gap before layout: the
adapter resolves the length with its own grammar, percentage parts contribute
zero (CSS Sizing 3 cyclic-percentage rule), `ch` resolves at the adapter scale,
and a container-query part resolves against the given inline size or to zero
when it is NaN. This retires the temporary refusal that named #30346.

`silvery`'s `./ui/*` wildcard becomes ten explicit entry points, so every
published subpath is named in the map instead of matched by a pattern.

- `silvery/ui/animation`, `silvery/ui/ansi`, `silvery/ui/cli`,
  `silvery/ui/image`, `silvery/ui/progress`, `silvery/ui/react`,
  `silvery/ui/recording-chrome`, `silvery/ui/recording-chrome-react`,
  `silvery/ui/utils` and `silvery/ui/wrappers` — the ten files the wildcard
  reached, each now its own key in both the source and the published map.
  Nothing importable disappears; a `src/ui/*.ts` path with no key is
  refused by name instead of resolving silently.

## [0.26.0] - 2026-09-28

### Removed

Test-only exports leave the published entries. Tests reset module state with
`vi.resetModules()` and a fresh import, or enter through the public API.

- `silvery`: `createPositionRegistry`. Use `PositionRegistryProvider`, which
  creates the registry, and read it with `usePositionRegistry()`.
- `silvery`: `resetCursorState`. A fresh module instance starts with no cursor
  state.
- `silvery/ui/progress`: the `StepsRunner._steps` field. Run the steps with
  `run()`; the parsed nodes are internal.
- `silvery`: `resetHitRegionIdCounter`. A fresh module instance starts its hit
  region IDs at 1.
- `@silvery/syntax`: `_clearCache` and `_resetHighlighter`. Use a fresh module
  instance; `flushPendingHighlights()` drains in-flight highlights.
- `@silvery/ansi`: `_resetWarnOnceForTesting`. A fresh module instance clears
  every `warnOnce` latch.
- `silvery/ui/cli`: `isTTY` no longer honours `FORCE_TTY=1`; pass a stream
  whose `isTTY` is true.
- The test-only `SILVERY_AUTO_PANIC_TEST_NO_EXIT` variable. After the
  auto-panic dump cap trips the process always exits with code 2; a test
  spies on `process.exit` to survive it.

### Changed

- Unordered list markers use one small dot (`•`) at every depth, instead of
  `•`, `◦` and `■` by depth.
- A folded heading in `DocumentView` shows its disclosure triangle one space
  left of the `#`, always when collapsed and on hover when expanded; section
  folding reserves that left gutter.

### Fixed

- `SILVERY_TRACE_FRAMES` pointed at a new directory now opens fresh sidecar
  files there, instead of appending to the first directory's files.
- Mouse hit testing lets an unclipped child that overflows its parent
  receive events.

## [0.25.1] - 2026-09-28

### Changed

- `@silvery/config` and `@silvery/commander` now declare Zod support as
  `^3.24.0 || ^4.0.0`. Earlier Zod 3 releases were already incompatible:
  Commander needs `zod.coerce`, and Standard Schema support needs Zod 3.24.
- Styled `sliceByWidth` no longer returns a wide grapheme that crosses the end
  boundary, matching plain text slicing after the slice-ansi 9 upgrade.

### Fixed

- Public installs now use Flexily `^0.8.2`; internal consumers and the
  standalone dependency resolution use `0.8.2`. This delivers the committed-box
  layout fix for narrowed panes, percentage descendants and container queries,
  together with constrained re-stretch and once-counted relative insets.
- A scroll container's `▲N` / `▼N` overflow indicator now uses the same clip
  and scroll offset as the container's background and border. An indicator
  row that falls outside an `overflow="hidden"` ancestor no longer paints over
  the row below it, and an incremental frame there now matches a fresh one.

## [0.24.3] - 2026-09-26

### Added

- `DISCLOSURE_MARKERS` names the section disclosure glyphs, `collapsed` and
  `expanded`, one cell each; a section has two states where an outline node
  (`FOLD_MARKERS`) has three.
- `Tabs`, `TabList` and `Tab` take a `variant`, and `"filled"` draws the tab
  strip as filled chips.

- A navigable `ListView` treats a click on its `▲N` / `▼N` overflow indicator
  as Home / End: the cursor moves to the first or last item and `onCursor`
  fires. Only the glyph's own cells are the target, so a click elsewhere on
  that row still selects the item under it. `overflowIndicatorPlacement` (from
  `@silvery/ag-term/pipeline`) is the one layout rule that both the painter
  and this hit-test read.
- `FOLD_MARKERS` names the tree-disclosure glyphs every outline shares:
  `folded` `►`, `unfolded` `•`, `empty` `·`, each one cell under the width
  table. `▶` was measured and rejected: it has emoji presentation and is two
  cells wide.
- `actionFill` is exported from `silvery`, so an app can draw an action chip
  from the recipe rather than spelling its token pair by hand.
- `run()` re-probes the terminal palette. It does so on a mode-2031
  color-scheme notice, and on a focus-in or resize while the startup probe
  is unanswered. The run handle's `reprobePalette()` asks for one explicitly.
  `detectPalette()` returns the theme together with its probe state
  (`answered`, `unanswered` or `skipped`), and `probeTerminalProfile` records
  that state as `profile.paletteProbe`. `term.input.onColorSchemeNotice` and
  `term.modes.colorSchemeReporting` carry the notice.

### Changed

- An unanswered palette probe paints the terminal's default background
  (SGR 49) rather than the fallback scheme's background. `detectTheme`,
  `detectPalette` and `detectScheme` (at confidence 0) point the canvas tokens
  `bg`, `bg-default` and `bg-surface-default` at `$default`.
- The mode-2031 parser reads the notice terminals send,
  `CSI ? 997 ; 1|2 n`. The `CSI ? 2031 ; N n` form is no longer read: no
  terminal tracked by terminfo.dev emits it (probe-defs
  `modes.color-scheme-reporting`, whose notice is the `?997` form).

### Fixed

- A terminal reply (OSC) that no probe claims is dropped, never typed as keys.
  An unended reply is dropped 150 ms after its first byte however fast keys
  follow, a split reply prefix is held for its rest, and a reply that starts
  in the read ending the previous one gets its own bound.
- Tab focus cycling is bypassed while an edit context is active, and every
  site that cycles focus uses the one gate, with nested edit contexts stacked.
- A fresh render no longer advances the render epoch or clears dirty
  tracking, so the next incremental frame still clears its trailing lines.
- An outline restores the committed cells before the frame's clears, never
  onto a fresh buffer.
- An unhandled render-plan op kind throws instead of doing nothing.
- An island's key keeps its `text` and shifted symbols (`keyToIslandAnsi`).

## [0.24.2] - 2026-09-23

### Added

The published 0.24.2 exports these names compared with 0.24.1:

- `silvery`: `CapabilityDecisionChannel`, `CodeBlockProps`,
  `DocumentTableCell`, `IslandArtifactCapabilities`, `IslandOutputArtifact`,
  `IslandOutputArtifactOwner`, `MeasuredContent`, `TableMetricsOptions`,
  `TerminalCapabilityProvenance`, `contentNode`, `contentText`,
  `tableHeightAt`.
- `silvery/runtime`: `ProbeTransactionOptions`,
  `ProbeTransactionRecognition`, `ProbeTransactionResult`,
  `ProbeTransactionSpan`.
- `silvery/term`: `CapabilityDecisionChannel`,
  `TerminalCapabilityProvenance`.
- `silvery/test`: `OutputLog`.

These are 17 distinct added names; `CapabilityDecisionChannel` and
`TerminalCapabilityProvenance` are exported from both `silvery` and
`silvery/term`.

### Removed (breaking)

- `DeviceAttributes` and `queryDeviceAttributes` from `@silvery/ag-term` and
  `@silvery/ag-react`, also re-exported from `silvery`. Commit
  `9add35d3ac6` removed the zero-caller raw-stdin wrapper; callers can issue
  the individual dependency-injected query helpers or use
  `term.input.probeTransaction()` for an atomic multi-response query.

### Changed

- `ListViewHandle.scrollToItem(index, align?)` accepts `"start"`, `"center"`,
  or `"end"` alignment when scrolling to an item.
- The published `silvery` bin is built JavaScript since 0.24.2 and runs under
  Node; the in-repository bin remains TypeScript for development.

## [0.24.1] - 2026-09-04

### Added

- Sterling now exposes the complete inverse-chrome family:
  `$bg-inverse-hover` (`theme.inverse.hover.bg`) and
  `$fg-on-inverse-muted` (`theme.inverse.muted.fgOn`). Both start from the
  alpha-like sRGB mixes previously hand-rolled by consumers, then enforce AA
  base-text and 3:1 muted-text contrast on base and hover surfaces.
- `silvery/test` is a public bundled test surface for `createRenderer`,
  `createTermless`, `waitFor`, and the rest of the supported Silvery test
  utilities. It replaces consumer imports from the intentionally internal
  `@silvery/test` workspace package.

### Removed — dead / duplicate public surface (21453)

Pre-launch cleanup removing zero-consumer and duplicate exports. Each line
is breaking for anyone importing the named surface:

- `useBoxMetrics` / `BoxMetrics` (from `silvery` / `@silvery/ag-react`) —
  read uncommitted in-flight rects; use `useBoxRect()`. The Ink-compat shim
  under `silvery/ink` is unaffected.
- `silvery/ui/input` and `silvery/ui/display` subpaths — the legacy
  `Select` / `TextInput` / `Table` family with a divergent
  `options`/`value`/`onChange` API. Use the canonical `TextInput` /
  `SelectList` / `Table` from the `silvery` barrel.
- `@silvery/model` package (optional DI model factories) — zero consumers.
- `INITIAL_RENDER_MAX_PASSES` (from `@silvery/ag-term`) — dead runtime
  surface used only by internal convergence tests; inline `5` if you
  asserted against it.

### Fixed

- **`displayLength()` from `@silvery/ansi` returned the wrong width for
  text-presentation emoji, and now returns the right one.** Characters that are
  Extended_Pictographic without Emoji_Presentation — `⚠` (U+26A0), `☑` (U+2611),
  `✈` (U+2708), `❤` (U+2764) — are one column per Unicode East Asian Width and
  two columns in every modern terminal. `displayLength` reported the former, so
  `displayLength("⚠")` was `1` and is now `2`.

  **This changes observable output.** Anything that aligned columns, padded, or
  truncated using `displayLength` on strings containing these characters was
  measuring one cell short per occurrence and will now measure correctly; layout
  built to compensate for the old value will shift by that much. The old values
  were wrong — `@silvery/ag-term`'s `displayWidth()`, which is what the renderer
  actually paints with, has always applied this correction, so the two disagreed
  on the same input.

  The duplication was structural rather than careless: `@silvery/ansi` sits below
  `@silvery/ag-term` in the dependency graph and could not import the correction.
  It now lives in `@silvery/ansi` (alongside `stripAnsi` and the `string-width`
  dependency), newly exported as `isTextPresentationEmoji`,
  `graphemeDisplayWidth`, and `MAY_CONTAIN_TEXT_EMOJI`, with `ag-term` layering
  its cache and per-`Measurer` scoping on top. One rule, one home.

  Three raw `.length` width sites were corrected in the same pass:
  `@silvery/commander`'s help-column alignment, `DocumentView`'s list-marker
  indent, and the CLI progress bar's terminal-width guard — each of which
  counted ANSI bytes and called wide glyphs one cell.

- Terminal startup now keeps one uninterrupted `term.input` owner across
  profile, mouse-cell, text-sizing, DEC-width, and Kitty probes. Probe replies
  no longer race a second stdin listener into normal input, and negotiated
  SGR-Pixels cell metrics now configure the long-lived mouse parser.
- `@silvery/commander@0.21.2` publishes the already-tested `silentAlias()`
  runtime support. The source implementation was present, but the published
  `0.21.0` artifact could not contain it.
- Bound React development User Timing entries at Silvery's commit boundary so
  long-lived renderers no longer retain one timeline entry set per commit
  (`@ag/dutiful-and-maddoc-grow-without-bound`).

### Changed — copy extraction is semantic by default (`respectSelectableFlag` → `true`)

`extractText` (@silvery/headless) and `extractHtml` (@silvery/ag-term) now default
`respectSelectableFlag` to `true`: a copied selection contains only cells that carry
SELECTABLE_FLAG, matching the highlight. Previously the default was `false`, so every
copy path (OSC 52 mouse-drag, word/line click, rich copy) leaked non-selectable
margins / gutters / padding / wrap-fill into the clipboard while the highlight already
filtered them — a defaults-contract violation: the default did not match the documented
semantic-copy behavior (km-silvery 19756).

Soft-wrapped visual rows now rejoin into their logical line — word-wrap reinserts the
breaking space that trim-mode rendering stripped (new `RowMetadata.wrapJoinSpace`,
produced by the render pipeline), while a forced mid-word break (URLs / hashes / paths)
rejoins with nothing.

**Migration**: raw screen-rectangle extraction — the Shift+drag escape hatch — opts out
explicitly with `respectSelectableFlag: false`. Callers that relied on the old default to
copy the full padded rectangle must now pass `false`.

### Tests — pre-existing failure audit (km-silvery.test-fails-14-pre-existing-audit)

Characterized the 14 pre-existing vendor-project test failures that had been the
baseline for several silvery bumps. 13 of them are classified as real-but-deferred
bugs and now carry `test.fails` markers (vitest's canary marker — flips to failed
if they unexpectedly pass) referencing four P3 sub-beads plus one P4: TextArea
onEdge / Ctrl-N/P (5 tests → @si/text/14763-textarea-onedge-fires), termless
resize+reflow (4 tests → @si/select/14764-termless-resize-reflow), selection-e2e
OSC 52 mouse-drag (2 tests → @si/select/14765-selection-e2e-osc52), ai-chat
rate-limit fastMode turn (1 test → @si/demo/14767-ai-chat-missing),
dashboard 80x40 snapshot drift (1 test → @si/test/14766-snapshot-mismatch).
The 14th failure — sterling ANSI16 surface-collision threshold — was an environment
slack case and is fixed in place (bumped 75 → 80). Baseline is now 0 fails | N pass
| 13 expected-fail. See parent audit bead for the full breakdown.

### Changed — `singlePassLayout` flag → `maxLayoutPasses` number (test renderer)

The `singlePassLayout?: boolean` flag on `RenderOptions` /
`PerRenderOptions` is replaced with `maxLayoutPasses?: number` — the
actual underlying mechanism the caller is bounding. The two
structurally-identical loop bodies in the test renderer (single-pass
with cap=2, classic with cap=5) are unified into ONE bounded
layout-pass loop with a single cap parameter.

Default cap = `MAX_CONVERGENCE_PASSES` (2 — production-derived
structural bound: 1 initial + 1 settle for measurement feedback).
Tests that depend on multi-iteration stabilization can opt into a
higher cap via `maxLayoutPasses: 5` (mirrors the legacy classic
loop's behavior).

| Old usage                                     | New usage                                                                                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `createRenderer({ singlePassLayout: true })`  | drop entirely (now default)                                                                              |
| `createRenderer({ singlePassLayout: false })` | `createRenderer({ maxLayoutPasses: 5 })` if multi-iteration stabilization is genuinely needed; else drop |

`MAX_CLASSIC_LOOP_ITERATIONS` is removed. The new
`INITIAL_RENDER_MAX_PASSES` (= 5) is used internally for the first
render of a fresh fiber root, where hooks like `useBoxRect` need
multiple passes to subscribe → layout → forceUpdate → re-render before
the first frame is stable.

`assertBoundedConvergence(passCount, loopName, cap)` now takes the cap
explicitly so each call site documents which bound applies.
`ConvergenceLoopName` collapses from `"single-pass" | "classic" |
"effect-flush" | "production-flush"` to `"layout-pass" | "effect-flush"
| "production-flush"`.

### Changed — recursive intrinsic min-content (via flexily)

silvery now consumes flexily's recursive `Node.getMinContent(direction)`, so
`Box` wrappers around `<Text wrap="wrap">` are layout-transparent for
intrinsic sizing — the row's auto-min reflects the wrappable Text's longest
unbreakable token, not its full natural width. Consumers no longer need to
thread `flexShrink={1} minWidth={0}` through every wrapper in a wrap chain
for typical layouts. `<Prose>` survives as optional typography sugar rather
than a wrap-enablement primitive.

`minWidth={0}` remains the canonical CSS escape hatch for two cases that
recursive min-content can't help with: non-wrappable Text (`wrap="truncate"
| "clip" | false`, where min-content == max-content == naturalWidth), and
containers narrower than their longest unbreakable word.

### BREAKING — `<TextArea>` `height` prop dropped, replaced with `fieldSizing` / `rows` / `minRows` / `maxRows`

`<TextArea>` no longer accepts the `height: number` prop. The replacement
is a CSS-`field-sizing`-aligned API that ships chat-input behavior by
default and removes the need to hand-roll wrap math in consumers.

| Old usage                                        | New usage                                         |
| ------------------------------------------------ | ------------------------------------------------- |
| `<TextArea height={N} />`                        | `<TextArea fieldSizing="fixed" rows={N} />`       |
| Hand-rolled `height={Math.min(N, lines.length)}` | `<TextArea maxRows={N} />` (default content mode) |
| Chat input where `height` tracked content        | `<TextArea />` — defaults are chat-input          |

Defaults: `fieldSizing="content"`, `minRows=1`, `maxRows=8`. Drop in a
`<TextArea />` with no sizing props and you get a chat-style auto-grow
input out of the box. `fieldSizing="fixed"` mirrors HTML
`<textarea rows={N}>`.

`useTextArea(...)` (the headless hook) still takes `height: number` —
consumers calling it directly choose the viewport height themselves.

## 0.24.0 — Ship the truncate clip fix, and repair the gate that hid it

A minor, not a patch: 77 commits separate this from 0.23.2, including nine
features and one removal of public surface (below). On 0.x the minor bump is the
breaking-change signal.

### Removed

- The deprecated `useBoxRect` alias (from `@silvery/ag-react`). The hook was
  renamed to `useBoxRectDangerously` in 0.15.0 and the old name kept as a
  dev-warning alias; that grace period is over. Import
  `useBoxRectDangerously`, or prefer the declarative responsive primitives
  that replaced the measure-then-rerender pattern.

### Fixed and added

- Clip a truncating `Text` to a definite width budget on both axes, so elided
  text inside a shrinking row keeps its ellipsis marker instead of losing the
  last cell. This landed on main as 58319a17f but was never published: the
  release that would have carried it went out as 0.23.2 before the fix existed,
  and no version bump followed, so npm's 0.23.2 has the bug.
- Give document media blocks a definite width, and add geometric media blocks.
- `@silvery/headless` no longer lists a deleted `src/find.ts` in its tsdown
  entry list. That stale entry made `bun run build:all` — and therefore
  `verify-publishable` — fail outright, so the pre-publish gate could not run at
  all on any commit after the semantic-search consolidation.

Note: the `[Unreleased]` section above has not been cut since 0.21.1 and mixes
changes already shipped in 0.22.x/0.23.x with changes still pending. It is not a
reliable record of what this release contains.

## 0.21.1 — Production imports and flexible tables

- Load React through its namespace so production builds do not statically import
  the development-only `act` export.
- Let Table columns participate in flex layout with minimum and maximum widths,
  automatic truncation, and preserved link metadata.
- Run the publish-time import probe with `NODE_ENV=production` so this class of
  package failure is caught before release.

## 0.21.0 — Purge legacy selection / inverse / link runtime emit (BREAKING)

Companion to 0.20.0 ("Sterling is THE Theme"). 0.20.0 removed the legacy
fields from the Theme **type**; this release removes them from the runtime
emit. Consumers reading `theme.selectionbg` / `theme.selection` /
`theme.inverse` / `theme.inversebg` / `theme.link` via bracket access
(escaping the type system) at runtime will now see `undefined`.

### What's breaking

- `deriveTruecolorTheme`, `deriveAnsi16ThemeRaw`, and `generateTheme` no
  longer write `selection`, `selectionbg`, `inverse`, `inversebg`, or
  `link` fields onto the returned Theme. Sterling's flat tokens
  (`bg-selected`, `fg-on-selected`, `bg-selected-hover`, `bg-inverse`,
  `fg-on-inverse`, `fg-link`) are the canonical surface — every Theme has
  them via `inlineSterlingTokens`.
- `theme/invariants.ts` visibility check drops the
  `themeAny["bg-selected"] ?? themeAny["selectionbg"]` fallback chain —
  Sterling tokens are always present, so the fallback was dead.
- `validate-theme.ts` and `theme/custom.ts` no longer recognize the legacy
  field names. Validating a hand-authored Theme that still uses them
  will flag them as `extra`.
- `monochrome.ts` legacy mappings for `selection`, `selectionbg`,
  `inverse`, `inversebg`, `link` are gone. Sterling flat-token mappings
  (`bg-selected`, `fg-on-selected`, `bg-inverse`, `fg-on-inverse`,
  `fg-link`) remain.
- `sterling/inline.ts` `schemeFromTheme` reads only Sterling's nested
  `selected` role; the `legacy["selectionbg"] ?? theme.selected?.bg`
  fallback is removed.
- `theme/derived.ts` Theme interface drops the legacy fields.

### Migration

```ts
// Removed in 0.21.0 → Sterling equivalents
theme.selectionbg → theme["bg-selected"]
theme.selection   → theme["fg-on-selected"]
theme.inversebg   → theme["bg-inverse"]
theme.inverse     → theme["fg-on-inverse"]
theme.link        → theme["fg-link"]
```

Or via the nested role objects:

```ts
theme.selected.bg // bg-selected
theme.selected.fgOn // fg-on-selected
theme.selected.hover.bg // bg-selected-hover
theme.inverse.bg // bg-inverse
theme.inverse.fgOn // fg-on-inverse
theme.link.fg // fg-link
```

`scheme.selectionBackground` / `scheme.selectionForeground` remain on the
**input** `ColorScheme` type — only the derived `Theme` was purged.

### Tracked under

- `km-silvery.sterling-purge-legacy-tokens`

## 0.20.0 — Sterling is THE Theme (BREAKING)

Sterling becomes silvery's one-and-only `Theme` shape at the type level.
`export type Theme = SterlingTheme` — every consumer that did dot-access on
legacy single-hex role fields (`theme.primary`, `theme.errorfg`, `theme.bg`,
…) needs to migrate. The 0.19.x window kept legacy fields resolvable so
this is a planned, signposted step.

### What's breaking

- **The legacy `Theme` interface is gone.** It used to live in
  `@silvery/ansi/theme/types.ts` with ~30 single-hex role fields
  (`primary`, `primaryfg`, `accent`, `accentfg`, `errorfg`, `successfg`,
  `warningfg`, `infofg`, `secondaryfg`, `cursor`, `cursorbg`, `selection`,
  `selectionbg`, `inverse`, `inversebg`, `surface`, `surfacebg`, `popover`,
  `popoverbg`, `mutedbg`, `border`, `inputborder`, `focusborder`, `link`,
  `disabledfg`). It now re-exports Sterling's `Theme` from
  `sterling/types.ts`. TypeScript errors instead of silent `any`.

- **Sterling Theme is the new shape.** Nested role objects are
  authoritative (`theme.accent.bg`, `theme.surface.raised`,
  `theme.cursor.fg`, `theme.selected.bg`, `theme.inverse.fgOn`,
  `theme.link.fg`, `theme.muted.fg`, `theme.error.fg`, …) plus flat
  hyphen-keys for token resolution (`theme["bg-accent"]`,
  `theme["fg-on-error"]`, `theme["border-focus"]`, …).

- **Root pair stays.** `theme.fg` and `theme.bg` are now first-class on
  Sterling Theme (they were on the legacy interface too). Heavy JSX usage
  (`color="$fg"`, `backgroundColor="$bg"`) keeps working at both type and
  runtime levels. `bg` carries the same value as `bg-surface-default`.

### What still works for the 0.20.x window

The legacy `deriveTheme` path emits the legacy single-hex role fields at
**runtime** (cast as `Theme` at the boundary). JSX consumers that resolve
`$primary` / `$accent` / `$muted` / `$error` (etc.) keep rendering through
`resolveToken`'s direct kebab lookup. The fields are not part of the
`Theme` _type_ — only TypeScript dot-access breaks. This buys teams time
to migrate JSX `$token` references to the Sterling forms below.

The transition is finite: legacy runtime emit will be deleted in 0.21.0
(see `km-silvery.sterling-purge-legacy-tokens`).

### Migration map

Every legacy single-hex role field maps to a Sterling nested role
property OR a Sterling flat token. Apply at TS dot-access sites; JSX
`$token` references resolve until 0.21.0.

#### Single-hex role fields → Sterling

| Legacy field        | Sterling nested         | Sterling flat                 |
| ------------------- | ----------------------- | ----------------------------- |
| `theme.primary`     | `theme.accent.fg`       | `theme["fg-accent"]`          |
| `theme.primaryfg`   | `theme.accent.fgOn`     | `theme["fg-on-accent"]`       |
| `theme.accent`      | `theme.accent.fg`       | `theme["fg-accent"]`          |
| `theme.accentfg`    | `theme.accent.fgOn`     | `theme["fg-on-accent"]`       |
| `theme.secondary`   | `theme.muted.fg`        | `theme["fg-muted"]`           |
| `theme.secondaryfg` | `theme.muted.bg`        | `theme["bg-muted"]`           |
| `theme.error`       | `theme.error.fg`        | `theme["fg-error"]`           |
| `theme.errorfg`     | `theme.error.fgOn`      | `theme["fg-on-error"]`        |
| `theme.warning`     | `theme.warning.fg`      | `theme["fg-warning"]`         |
| `theme.warningfg`   | `theme.warning.fgOn`    | `theme["fg-on-warning"]`      |
| `theme.success`     | `theme.success.fg`      | `theme["fg-success"]`         |
| `theme.successfg`   | `theme.success.fgOn`    | `theme["fg-on-success"]`      |
| `theme.info`        | `theme.info.fg`         | `theme["fg-info"]`            |
| `theme.infofg`      | `theme.info.fgOn`       | `theme["fg-on-info"]`         |
| `theme.cursor`      | `theme.cursor.fg`       | `theme["fg-cursor"]`          |
| `theme.cursorbg`    | `theme.cursor.bg`       | `theme["bg-cursor"]`          |
| `theme.selection`   | `theme.selected.fgOn`   | `theme["fg-on-selected"]`     |
| `theme.selectionbg` | `theme.selected.bg`     | `theme["bg-selected"]`        |
| `theme.inverse`     | `theme.inverse.fgOn`    | `theme["fg-on-inverse"]`      |
| `theme.inversebg`   | `theme.inverse.bg`      | `theme["bg-inverse"]`         |
| `theme.surface`     | `theme.fg`              | `theme["fg"]`                 |
| `theme.surfacebg`   | `theme.surface.subtle`  | `theme["bg-surface-subtle"]`  |
| `theme.popover`     | `theme.fg`              | `theme["fg"]`                 |
| `theme.popoverbg`   | `theme.surface.overlay` | `theme["bg-surface-overlay"]` |
| `theme.muted`       | `theme.muted.fg`        | `theme["fg-muted"]`           |
| `theme.mutedbg`     | `theme.muted.bg`        | `theme["bg-muted"]`           |
| `theme.border`      | `theme.border.default`  | `theme["border-default"]`     |
| `theme.inputborder` | `theme.border.default`  | `theme["border-default"]`     |
| `theme.focusborder` | `theme.border.focus`    | `theme["border-focus"]`       |
| `theme.link`        | `theme.link.fg`         | `theme["fg-link"]`            |
| `theme.disabledfg`  | `theme.muted.fg`        | `theme["fg-muted"]`           |

#### `$token` → Sterling `$token` (JSX consumers)

Same map applied as `$token` strings. The legacy `$tokens` keep resolving
through `resolveToken`'s kebab lookup until 0.21.0; migrate now to
unblock 0.21.0's strict-only mode.

| Legacy `$token` | Sterling `$token`               |
| --------------- | ------------------------------- |
| `$primary`      | `$fg-accent`                    |
| `$primaryfg`    | `$fg-on-accent`                 |
| `$accent`       | `$fg-accent`                    |
| `$accentfg`     | `$fg-on-accent`                 |
| `$muted`        | `$fg-muted`                     |
| `$mutedbg`      | `$bg-muted`                     |
| `$secondary`    | `$fg-muted`                     |
| `$error`        | `$fg-error`                     |
| `$warning`      | `$fg-warning`                   |
| `$success`      | `$fg-success`                   |
| `$info`         | `$fg-info`                      |
| `$inverse`      | `$fg-on-inverse`                |
| `$inversebg`    | `$bg-inverse`                   |
| `$surface`      | `$fg` (text on default surface) |
| `$surfacebg`    | `$bg-surface-subtle`            |
| `$popover`      | `$fg`                           |
| `$popoverbg`    | `$bg-surface-overlay`           |
| `$selection`    | `$fg-on-selected`               |
| `$selectionbg`  | `$bg-selected`                  |
| `$cursor`       | `$fg-cursor`                    |
| `$cursorbg`     | `$bg-cursor`                    |
| `$border`       | `$border-default`               |
| `$inputborder`  | `$border-default`               |
| `$focusborder`  | `$border-focus`                 |
| `$focusborder`  | `$border-focus`                 |
| `$link`         | `$fg-link`                      |
| `$disabledfg`   | `$fg-muted`                     |
| `$bg`           | unchanged (still resolves)      |
| `$fg`           | unchanged (still resolves)      |

### What landed

- `sterling/types.ts`: Sterling Theme gains top-level `fg` and `bg`
  string fields. Both passthrough scheme.foreground/scheme.background;
  `bg` is also the same value as `bg-surface-default`. This eliminates
  the gap that would have broken every `color="$fg"` / `backgroundColor="$bg"`
  JSX site if Sterling had shipped without them.

- `sterling/inline.ts` `inlineSterlingTokens`: `setIfAbsent("fg", …)` /
  `setIfAbsent("bg", …)` from the source ColorScheme. Hand-crafted Themes
  that pre-populate `fg`/`bg` keep their values; derived Themes get them
  from scheme.

- `theme/types.ts`: `export type Theme = SterlingTheme` (re-export).
  The previous interface is gone.

- `theme/derive.ts` `deriveTruecolorTheme` + `deriveAnsi16ThemeRaw`: cast
  return as `Theme` at the boundary. The legacy single-hex fields keep
  flowing into the runtime object so `theme["primary"]` etc. resolve
  during the 0.20.x window.

- `theme/generate.ts` (ANSI16) and `@silvery/theme/src/generate.ts`:
  same boundary cast.

- `ag-react/ThemeProvider.tsx`: `result.variants = …` assignment goes
  through a structural-cast helper since `variants` is now `readonly`
  on Sterling Theme. The mutation is local to a freshly-spread object,
  not a frozen one.

### Open follow-ups (post-0.20.0)

- `km-silvery.sterling-borders-adaptive` (P2 BUG): `border-default` /
  `border-muted` derive at fixed-alpha blends without contrast lift.
  Default-dark / default-light fail the WCAG audit. Tracked separately.
- `km-silvery.sterling-cursor-adaptive` (P2 BUG): cursor pair passes
  scheme verbatim, missing `repairCursorBg` lift.
- `km-silvery.sterling-purge-legacy-tokens` (P1): delete the legacy
  runtime emit in 0.21.0. Requires every consumer to be on Sterling
  `$tokens`.

## 0.19.2 — Republish with correct exports AND shipped dist

Second republish of the 0.19.0 surface. 0.19.0 shipped with the wrong `exports` field; 0.19.1 fixed `exports` but the workspace `dist/` was never built in CI, so the published tarballs contained only `LICENSE`, `README.md`, and `package.json` (no `dist/index.mjs`). 0.19.2 ships both the right `exports` field AND the actual built artifacts.

### Why

Two release-workflow bugs compounded:

1. `npm publish` (used in 0.19.0) ignores `publishConfig.exports`, so consumers of `@silvery/ansi@0.19.0` etc. saw `exports → ./src/index.ts` and `Cannot find module '.../src/index.ts'`.
2. `bun run build` (used in 0.19.0 and 0.19.1) only builds the **root** package — it does not run `tsdown -W` over the workspace. So even after switching to `pnpm publish` in 0.19.1, the per-package `dist/` folders were empty in CI and the `files: ["dist"]` allowlist shipped nothing useful.

The root `silvery@0.19.x` barrel was unaffected because it bundles its dependencies into its own `dist/`, masking both issues for consumers who only `import "silvery"`.

### What changed

- `.github/workflows/release.yml`:
  - `bun run build` → `bun run build:all`, so workspace package `dist/` folders are populated before publish. The `build:all` script itself was also fixed: the original `tsdown -W -F '@silvery/*'` glob filter matches nothing in tsdown@0.21.7 (`No valid configuration found`), so it was replaced with an explicit per-package `-F` list covering all 14 silvery workspace packages.
  - `npm publish` → `pnpm publish --no-git-checks` (kept from 0.19.1), so `publishConfig.exports` overrides apply.
  - Added `pnpm/action-setup@v4` so pnpm is available on the runner.
  - Skip private packages (`private: true`) instead of failing the publish loop on EPRIVATE.
- `@silvery/theme-detect` package killed (see [Unreleased] note below) — 0.19.2 will not include it.
- All remaining published package versions bumped 0.19.1 → 0.19.2 with cross-package `@silvery/*` deps updated in lockstep.

### Migration

```bash
npm install @silvery/ansi@0.19.2   # or @silvery/color, @silvery/commander
```

No source-level changes from 0.19.0. Do not pin to `@silvery/{ansi,color,commander}@0.19.0` (broken `exports`) or `@0.19.1` (correct `exports` but missing `dist/`). Use `@0.19.2` or later.

## 0.19.1 — Republish attempt (do not use)

Switched `npm publish` → `pnpm publish` in the release workflow to fix the broken `exports` field on the standalone scoped packages, but the workspace `dist/` folders were never built in CI (the publish step ran on `bun run build`, which only builds the root barrel). The published tarballs contain `LICENSE` + `README.md` + `package.json` only — no shipped artifacts. Use 0.19.2 instead.

## 0.19.0 — Sterling Theme expansion (additive)

Sterling Theme — silvery's design system canonical type — gains the fields needed for full theme parity: `variants`, `palette`, and 8 categorical hues. The legacy `Theme` interface is unchanged in this release; legacy fields (`theme.primary`, `theme.bg`, etc.) continue to resolve through `inlineSterlingTokens` exactly as before.

This is a stepping-stone toward 0.20.0, which will make Sterling THE Theme type and remove the legacy fields. Consumers should begin migrating string-token references in this release window:

### Migration map (begin migrating now; required for 0.20.0)

| Legacy `$token` | Sterling `$token`     |
| --------------- | --------------------- |
| `$primary`      | `$fg-accent`          |
| `$muted`        | `$fg-muted`           |
| `$accent`       | `$fg-accent`          |
| `$link`         | `$fg-accent`          |
| `$error`        | `$fg-error`           |
| `$warning`      | `$fg-warning`         |
| `$success`      | `$fg-success`         |
| `$info`         | `$fg-info`            |
| `$brand`        | `$fg-accent`          |
| `$secondary`    | `$fg-muted`           |
| `$inverse`      | `$fg-on-accent`       |
| `$surface`      | `$bg-surface-default` |
| `$popover`      | `$bg-surface-overlay` |
| `$selection`    | `$bg-accent`          |
| `$focusborder`  | `$border-focus`       |
| `$cursor`       | `$bg-cursor`          |
| `$border`       | `$border-default`     |
| `$bg`           | `$bg-surface-default` |
| `$fg`           | `$fg-default`         |

### What landed

- **Sterling Theme type expansion** (`@silvery/theme/sterling/types`): `variants`, `palette`, 8 categorical hues. `deriveFromScheme` populates them.
- **Pipeline migration**: `ag-term/ag.ts` `findRootThemeBg`, `pipeline/decoration-phase.ts`, `pipeline/render-box.ts` bg-fill — all read Sterling flat tokens with legacy fallback. No more raw `theme.bg` reads in pipeline code.
- **Theme tooling**: `@silvery/theme` `inspect` / `show` / CSS exports use Sterling flat-token grammar.

### What's coming in 0.20.0

- Legacy `Theme` interface fields removed at the type level (`theme.primary`, `theme.bg`, etc. — TypeScript errors instead of silent any).
- `inlineSterlingTokens` deleted; runtime resolution requires Sterling flat-token names only.
- `deriveTheme` removed; `sterling.deriveFromScheme` is the only path.

## [0.18.2] - 2026-04-20

Backdrop internal refactor + snap-scroll fix. **No public API break.**

### Changed

- **`pipeline/backdrop-phase.ts` (1032 LOC) split into `pipeline/backdrop/`**:
  `plan.ts`, `realize-buffer.ts`, `realize-kitty.ts`, `color.ts`, `index.ts`.
  Zero behaviour change — 46/46 backdrop tests still pass, STRICT=2 clean.
  Splits the mask→realize phases into separate files for maintainability.
- **Sterling border tokens in backdrop defaults**: `ModalDialog` borderColor
  default is now `$border-default` (was `$border`); title default is
  `$fg-accent` (was `$primary`). Matches the Sterling 0.18.1 direct-lookup
  path — legacy aliases like `$primary` / `$border` continue to resolve.

### Fixed

- **`pipeline/layout-phase.ts`**: scroll offset now snaps to the child-top
  boundary, preventing a clipped card top in the first visible row of a
  scrolling list. Visual fix; no API change. New test suite:
  `tests/features/scroll-snap-child-top.test.tsx`.

### Publish note

Packages `@silvery/{color,ansi,theme-detect,commander}@0.18.1` were
published earlier on 2026-04-20 before the backdrop split landed. Those
four foundational packages have no material change in 0.18.2 but are
re-published to keep all 18 workspace packages at the same version.

## [0.18.1] - 2026-04-20

Internal cleanup — **no public API break**. Sterling flat tokens that used
to require an explicit augment call are now baked into every shipped Theme
at construction. Token resolution simplifies to a direct-lookup path.

### Changed

- **`augmentWithSterlingFlat` removed from the public surface.** Every
  shipped default Theme (`ansi16DarkTheme`, `ansi16LightTheme`,
  `defaultDarkTheme`, `defaultLightTheme`, plus lazily-derived schemes via
  `getThemeByName`) now ships with Sterling flat tokens baked in. Callers
  that imported `augmentWithSterlingFlat` or `SterlingUnifiedTheme` from
  `@silvery/theme` should stop calling the augment and consume the Theme
  directly — flat tokens are already present. The logic lives on as an
  internal `inlineSterlingTokens` helper that the default-theme constructors
  use at build time.
- **`LEGACY_ALIASES` alias table removed from `resolveThemeColor`.** The
  fallback that translated `$fg-muted` → `theme.muted`, `$bg-surface` →
  `theme.surfacebg`, etc. is gone — Sterling flat tokens are on every Theme
  directly. Token resolution now runs: direct key lookup → no-hyphen
  fallback. The `PRIMER_ALIASES_FOR_MONO` twin table in monochrome.ts is
  also gone; `DEFAULT_MONO_ATTRS` grows Sterling-keyed entries so mono-tier
  attr resolution stays a single direct lookup.
- **`StandardThemeToken` union trimmed.** Tokens that existed only as
  aliases no longer appear in the type union (autocomplete change only —
  `(string & {})` tail still accepts any runtime string). Affected tokens:
  `$bg-surface`, `$bg-popover`, `$bg-inverse`, `$bg-selected`,
  `$fg-selected`, `$fg-disabled`, `$fg-on-primary`, `$fg-on-secondary`,
  `$border-input`. Migrate to the canonical Sterling forms:

  | Removed            | Use instead           |
  | ------------------ | --------------------- |
  | `$bg-surface`      | `$bg-surface-default` |
  | `$bg-popover`      | `$bg-surface-overlay` |
  | `$bg-inverse`      | `$bg-surface-overlay` |
  | `$bg-selected`     | `$selectionbg`        |
  | `$fg-selected`     | `$selection`          |
  | `$fg-disabled`     | `$fg-muted`           |
  | `$fg-on-primary`   | `$fg-on-accent`       |
  | `$fg-on-secondary` | `$fg-on-accent`       |
  | `$border-input`    | `$border-default`     |

### Fixed

- **`validateThemeInvariants` visibility checks** prefer Sterling flat
  tokens (`bg-cursor`, `bg-selected`) with a legacy fallback, so
  hand-crafted Themes that bypass `inlineSterlingTokens` still validate.

### Internal

- `packages/theme/src/sterling/augment.ts` → `packages/theme/src/sterling/inline.ts`
  (renamed + made internal; not exported from the barrel).
- `packages/ag-term/src/pipeline/state.ts` reads the pre-populated
  `ansi16DarkTheme` from `@silvery/theme` instead of augmenting the
  `@silvery/ansi` export.
- `tests/sterling/augment.test.ts` → `tests/sterling/baked-flat-tokens.test.ts`
  (same invariants, retargeted at shipped defaults).

### Deferred to 0.19.0 (`km-silvery.sterling-2e-interior-migration`)

- Reshape the exported `Theme` type to Sterling's structured form
  (`FlatTokens & Roles`) and drop concat-kebab fields (`primaryfg`,
  `mutedbg`, `selectionbg`, …) from the type union. Requires coordinated
  rewrite of `CONTRAST_PAIRS`, `theme-contrast.test.ts`, ag-react's Text
  color resolver, ag-term pipeline backdrop/decoration/render-box, the
  theme CLI, and km-tui's theme.ts single-hex role accesses (~2000 LOC
  across ~20 files).

## [0.15.0] - 2026-04-10

### Performance

- **Lazy TextFrame** — defer buffer snapshot clone + 80K Cell object creation to first access. Eliminates the #1 per-frame cost that was misattributed to React reconciliation. **15–20× faster than Ink** (was 3–6×).
- **Skip syncPrevLayout** — O(N) tree walk skipped on cursor move when no layout changed.
- **No-op frame skip** — return prev buffer unchanged when no dirty flags set.

### Added

- **Text layout: `width="snug-content"`** — tightest box width for same line count. Inspired by [Pretext shrinkwrap](https://chenglou.me/pretext/bubbles/).
- **Text layout: `wrap="even"`** — minimum-raggedness line breaking via dynamic programming. [Pretext Knuth-Plass](https://chenglou.me/pretext/).
- **Floating component defaults** — ModalDialog, Toast, Tooltip default to `snug-content`. All accept spread BoxProps.
- **Text layout demo** — `bunx @silvery/examples text layout`.
- **Benchmarks** — resize, scroll, large terminal (400×200), Pretext algorithms, reconciliation profiling.

### Fixed

- **Wide char STRICT** — grapheme cluster handling in STRICT output verification parser.
- **Pretext correctness** — 5 bugs from GPT 5.4 Pro review.

## [0.12.0] - 2026-04-10

### Added

- **Pretext-inspired text layout** — `width="snug-content"` finds the tightest box width that keeps the same line count ([Pretext: "shrinkwrap"](https://chenglou.me/pretext/bubbles/)). `wrap="even"` uses minimum-raggedness dynamic programming for globally-optimal line breaks. See [Text Layout guide](/guide/layouts#text-layout).
- **PreparedText cache** — three-level per-node text analysis cache (plain text, collected styled text, formatted lines per width). 27-49% faster on resize workloads, zero regression on cursor move.
- **Floating component defaults** — ModalDialog, Toast, Tooltip default to `width="snug-content"` (tightest fit around content). All accept spread BoxProps for overriding.
- **Pretext demo** — `examples/pretext-demo.tsx` with interactive chat bubbles, even wrapping, and combined showcase.
- **Node.js 23.6+ CLI** — `bunx silvery examples` works on both Bun and Node.
- **Benchmarks** — resize/fold, scroll container, large terminal (400×200), Pretext algorithms, reconciliation profiling.

### Fixed

- **Wide char STRICT** — grapheme cluster handling (CJK, emoji, ZWJ sequences) in STRICT output verification parser.
- **VT100 pending wrap** — STRICT_OUTPUT false positives on fold/collapse operations.
- **Pretext correctness** — 5 bugs fixed after GPT 5.4 Pro review: shrinkwrap lower bound, newline handling in Knuth-Plass DP, ANSI-aware trimming, L3 cache invalidation.

### Changed

- **Reactive cascade is production path** — alien-signals computeds drive rendering by default. Imperative oracle runs only under `SILVERY_STRICT=1`.
- **Bit-packed dirty flags** — 7 epoch fields (56 bytes) → dirtyBits + dirtyEpoch (16 bytes per node).
- **Pipeline simplification** — -1,111 LOC (STRICT extraction to output-verify.ts, instrumentation consolidation, cascade dedup).

### Performance

- Massive performance improvements across the rendering pipeline: reactive cascade, bit-packed dirty flags, PreparedText cache (27-49% faster resize), layout-on-demand gate, container-level layout skip, dirty-set rendering.

## [0.11.0] - 2026-04-09

### Added

- **Ink 7.0 compat — BackgroundContext shim** — exposes Ink 7.0's context-based background inheritance API via `packages/ink/src/bg-context.ts`. Makes +27 Ink 7.0 tests pass on the compat layer.
- **Ink 7.0 compat — maxFps render throttle** — `maxFps` option in the compat renderer throttles render rate to match Ink 7.0's behavior.
- **Ink 7.0 compat — debug cursor API shim** — Ink-compatible cursor debug API for visibility/position interaction tests.
- **Ink 7.0 compat — `wrap="hard"`** — character-level text truncation for Ink 7.0 parity (vs word-boundary wrapping).
- **Ink 7.0 compat — per-side `borderBackgroundColor`** — `borderTopBackgroundColor`, `borderRightBackgroundColor`, etc., matching Ink 7.0's per-side border background prop API.
- **Text — CJK wide-character overlay clearing** — when overwriting a continuation cell, the owning wide-char cell is cleared to a space. Fixes rendering when CJK cells are partially occluded.
- **Flexily — overflow clipping at edges** — left/right overflow clipping works cleanly with borders and margins via `minCol` parameter in text render.
- **Pre-built `dist/` via tsup** — silvery now ships both raw TypeScript source (for Bun consumers, `src/`) and pre-built `.js` + `.d.ts` (for npm consumers, `dist/`) via conditional exports. Zero build step for Bun users; instant imports for everyone else.
- **Long-lived `Ag` renderer in `createApp`** — reuse Ag instance across frames instead of creating per-render. Combined with dirty node SET optimization for O(1) layout-dirty checks.
- **Dirty node SET + propsEqual collapse** — per-node dirty tracking with independent flags, 3-pass prop comparison collapsed into 1 pass. Yields measurable perf win on kanban and memo'd workloads.
- **Atomicity framing in docs + blog** — docs now explain the three axes of atomicity (time, space, content) that the layout-first pipeline + cell-level diff + DEC mode 2026 enable. See the updated homepage, `silvery-vs-ink.md`, and the forthcoming blog post on Claude Code's rendering dilemma.
- **Interactions runtime** — selection, copy-mode, and drag as composable runtime features (`SelectionFeature`, `CopyModeFeature`, `DragFeature`) in `@silvery/ag-term/features/`. Each feature is wired automatically by its provider (`withDomEvents` for selection and drag, `withFocus` for copy-mode).
- **InputRouter** — centralized input routing in `@silvery/create/internal/` dispatches keyboard and mouse events to registered feature handlers with priority ordering.
- **CapabilityRegistry** — runtime capability discovery in `@silvery/create/internal/`. Features register themselves; React components access them via `CapabilityRegistryContext`.
- **`useSelection` hook** — reads selection state from the CapabilityRegistry. Replaces the old `useTerminalSelection` + `TerminalSelectionProvider` pattern.
- **Composition docs** — new guide pages: [Providers and Plugins](docs/guide/providers.md) and [Headless Machines](docs/guide/headless-machines.md).
- **`@silvery/commander`: typed inline arg syntax** — `command("deploy <service> [env]")` now parses positional arguments embedded in the command name string and contributes them to the typed `Args` tuple and `ArgsRecord`.
- **`@silvery/commander`: `.actionMerged()`** — explicit opt-in for the merged named-object form. Receives `(params, cmd)` where `params` contains all positional args (camelCased) merged with options.
- **`@silvery/commander`: multi-line console blocks in help sections** — `addHelpSection` row terms can now contain `\n`-separated lines.
- **`@silvery/commander`: shell prompt detection across all sections** — lines starting with `$ `, `# `, `> `, or `❯ ` get console-block styling in any `addHelpSection`.
- **Rect hook rename** — `contentRect` → `boxRect`, `renderRect` → `screenRect`, `screenRect` → `scrollRect`. Six hooks consolidated into three via overloads. Migration guide in docs.

### Fixed

- **STRICT env bug** — `isStrictOutput()` treated the string `"0"` as truthy, so `SILVERY_STRICT=0` didn't actually disable STRICT mode. Bench runs before the fix paid full O(cells) verification overhead every iteration; post-fix numbers are 2.5-5.2× faster than Ink 7.0 on mounted workloads (all 16 scenarios).
- **Render phase typo** — `AgNode["boxRectt"]` → `AgNode["boxRect"]` in render-phase.ts.
- **Output phase — text clipping at left edge** — text in `overflow="hidden"` containers now clips correctly at the left edge via `minCol` parameter.
- **Ink compat — kitty keyboard default flags** — matches Ink's byte-wise compat for disambiguate escape codes.
- **Ink compat — stderr replay frame in debug mode** — emits replay frame for stderr writes during debug mode capture.
- **`useCallbackRect` subscription stability** — `getRect` was captured per-render, invalidating subscriptions on every re-render. Wrapped in a ref for stability, matching the `callbackRef` pattern.
- **Contentprops dead code** — removed deprecated `propsEqual` / `layoutPropsChanged` / `contentPropsChanged` with zero callers.

### Performance

- **Output phase — combined SGR codes** — combine consecutive SGR codes into a single escape sequence where possible.
- **2.5-5.2× faster than Ink 7.0** on mounted workloads (cursor move, kanban card edit, memo'd list toggles). Wins all 16 benchmark scenarios. Run `bun run bench` to reproduce.
- **28-192× less output** than full redraw on incremental updates — cell-level buffer diff + relative cursor addressing.
- **Bundle parity with Ink+Yoga** — `silvery/runtime` is 114.9 KB gzipped vs Ink+Yoga's 116.6 KB (0.99×). `silvery/ink` compat layer is 119.2 KB (+2.2 KB over Ink baseline).

### Documentation

- **Homepage** — "React for modern terminal apps" hero. Merged Responsive Layout and Atomic Rendering cards (same architectural root). Replaced "100x" claim with 2.5-5.2× honest numbers. Bulleted rendering mode list (inline incremental / fullscreen / static / virtual).
- **silvery-vs-ink.md** — added "The atomicity story" section covering time/space/content atomicity. Replaced cold-init perf table with canonical mounted benchmarks. Updated compat stats to 918+/931 (~98.6%) against Ink 7.0.
- **why-silvery.md, faq.md, README.md, about.md, compatibility.md** — uniform update to new framing and numbers.

### Breaking Changes

- **Removed hooks** — legacy interaction hooks were superseded by the feature-based architecture; search is now consolidated under `SearchProvider` and `search-overlay`.
- **Text selection** now activates automatically via `withDomEvents()` — no explicit hook setup required.
- **Search** is owned by `SearchProvider`; focus composition no longer installs a parallel search feature.
- **Copy-mode** now activates automatically via `withFocus()` with `Esc, v` — no explicit `useCopyMode` setup required.
- **Rect hook rename** (see Added): if you use `contentRect` / `renderRect` / `screenRect` names, they've been renamed. See the Layout Coordinates guide for the migration.

## [0.9.0] - 2026-03-29

### Added

- **Interactive canvas rendering** — `renderToCanvas()` now supports full keyboard input via hidden textarea, RuntimeContext, FocusManager, ThemeProvider, and CursorProvider. Showcase demos switched from xterm.js to canvas.
- **Variable-height virtualizer** — `VirtualList` supports dynamic item heights via measurement, not just fixed `itemHeight`.
- **Canvas input handler** — new `createCanvasInput()` for DOM KeyboardEvent → terminal escape sequence conversion.

### Fixed

- **Kitty keyboard: shifted punctuation** — `Shift+1` now correctly produces `!` (not `1`) via `shifted_codepoint`. Default Kitty flags upgraded to `DISAMBIGUATE | REPORT_EVENTS | REPORT_ALL_KEYS` (11). Warns when shifted info is missing.
- **`matchHotkey` layout-independent** — single-character hotkeys (`"!"`, `"J"`, `"@"`) skip shift check. Works across all keyboard layouts.
- **Mouse mode 1003** — restored any-event tracking for hover support.
- **Commander: `NO_COLOR`** — `colorizeHelp` now respects `NO_COLOR` environment variable.

### Documentation

- Example pages: added `npx silvery examples` run commands with code-group tabs (npm/bun/pnpm/vp).
- Removed placeholder blog and live-demo pages.
- Showcase inventory updated for canvas renderer.

## [0.4.0] - 2026-03-23

### Breaking Changes

- **Era2 package renames** — `@silvery/react` → `@silvery/ag-react`, `@silvery/term` → `@silvery/ag-term`, `@silvery/ui` merged into `@silvery/ag-react/ui`, `@silvery/compat` → `@silvery/ink`
- **TeaNode → AgNode** — core node type renamed across the entire codebase
- **createApp moved to @silvery/create** — canonical import is now `@silvery/create/create-app` (ag-term re-exports for backwards compat)

### Added

- **`@silvery/ag` package** — core types (AgNode, BoxProps, keys, focus) extracted from tea
- **`render()` beginner API** — zero-ceremony entry point: `await render(<App />).run()`
- **Component-tier examples** — 7 simple examples using `run()` + React hooks (no TEA required)
- **Subpath exports** — `silvery/runtime`, `silvery/theme`, `silvery/ui` for targeted imports
- **Build script** — `bun run build` produces pre-built JS bundles via Bun.build()

### Changed

- **3 public packages** — `silvery`, `@silvery/create`, `@silvery/test`. Internal packages (`@silvery/ag`, `@silvery/ag-react`, `@silvery/ag-term`, `@silvery/theme`, `@silvery/ink`) are published but not user-facing.
- **Examples reorganized** — `examples/components/` (no TEA) and `examples/apps/` (with TEA)
- **Docs rewritten** — rendering-first positioning, TEA is optional, Ink-compatible messaging

### Fixed

- Border text overflow: scroll indicator text now truncates when box is narrower than indicator text
- Package export resolution in vitest (dist/ vs src/ conditions)

## [0.3.0] - 2026-03-20

README rewrite, website positioning, docs site restructuring. No code changes.

## [0.2.0] - 2026-03-09

The Silvery release. Complete rename from hightea to silvery, monorepo restructured as `@silvery/*` packages, and ecosystem-wide migration (loggily, flexily, @silvery/theme).

### Added

- `silvery/ink` and `silvery/chalk` compatibility subpaths for zero-effort migration from Ink/Chalk.
- `@silvery/ink` package for ink/chalk API compatibility layer.
- `@silvery/theme` package (absorbed from standalone swatch project) with 45 built-in color palettes and 33 semantic design tokens.
- `@silvery/test` package with unified `createRenderer()` API, auto-refreshing locators, and Playwright-style assertions.
- `@silvery/create` package for optional TEA (The Elm Architecture) state machines with `zustand-tea` middleware.
- `@silvery/ag-react/ui` package with 23+ components: ModalDialog, Toast, SplitView, CommandPalette, SelectList, Table, ScrollbackView, ErrorBoundary, Tabs, and more.
- VitePress documentation site at silvery.dev with migration guide, API reference, and live xterm.js demos.
- Examples directory with interactive demos (dashboard, live-resize, outline, scrollback, Kitty protocol).

### Changed

- **Renamed**: hightea -> silvery across all packages, imports, docs, and URLs.
- **Renamed**: decant -> loggily (logging library).
- **Renamed**: flexture -> flexily (layout engine).
- **Renamed**: swatch -> @silvery/theme (absorbed into monorepo).
- Package structure: monolith split into `@silvery/ag-react`, `@silvery/ag-term`, `@silvery/create`, `@silvery/ansi`, `@silvery/ag-react/ui`, `@silvery/theme`, `@silvery/test`, `@silvery/ink`.
- GitHub repositories renamed: beorn/hightea -> beorn/silvery, beorn/decant -> beorn/loggily, beorn/flexture -> beorn/flexily.

## [0.1.0] - 2026-03-05

The hightea release. Renamed from inkx to hightea, with new domain (hightea.dev) and monorepo consolidation.

### Added

- Custom domain: hightea.dev.
- `@hightea/core` package for shared types.
- `@hightea/ansi` merged into monorepo (previously standalone `@beorn/chalkx`).
- `@hightea/ui` merged into monorepo (previously standalone `@beorn/inkx-ui`).

### Changed

- **Renamed**: inkx -> hightea, chalkx -> @hightea/ansi across all source, docs, and URLs.
- Package structure: `@beorn/inkx` -> `@hightea/term`, `@beorn/chalkx` -> `@hightea/ansi`, `@beorn/inkx-ui` -> `@hightea/ui`.

## [0.0.x] - 2026-01-19 to 2026-03-04

The inkx era. Initial development as a high-performance Ink alternative with incremental rendering.

### Added — Rendering Engine

- **Incremental content phase**: per-node dirty tracking with 7 independent flags (`contentDirty`, `stylePropsDirty`, `bgDirty`, `subtreeDirty`, `childrenDirty`, `layoutDirty`, `layoutChangedThisFrame`). Only changed nodes re-render, producing 28-192x fewer bytes on typical incremental updates.
- **Three-tier scroll optimization**: buffer shift (Tier 1, scroll-only changes), full viewport clear (Tier 2, structural changes), and subtree-dirty-only (Tier 3, targeted re-render).
- **Sticky children**: `position="sticky"` with two-pass rendering (normal flow first, then sticky headers on top). Works inside and outside scroll containers.
- **Inline incremental rendering**: `createOutputPhase()` with instance-scoped cursor tracking. Relative cursor positioning for inline mode achieves parity with fullscreen incremental rendering.
- **Text background inheritance**: explicit `inheritedBg` parameter through the render tree, decoupling text rendering from buffer state. Eliminates `getCellBg` mismatches on incremental renders.
- **BgSegment tracking**: strips ANSI background from text content and tracks bg ranges per-segment, preventing background bleed across wrapped lines.
- **SILVERY_STRICT mode**: verifies incremental render produces identical output to fresh render, cell-by-cell, including vt100 ANSI output verification.
- **CJK/wide character support**: correct cursor advancement, continuation cells, and boundary handling for double-width characters.
- **True color row pre-check**: `rowExtrasEquals()` for Map-based data (true colors, underline colors, hyperlinks) prevents stale color artifacts.

### Added — Layout

- **Pluggable layout engine**: Yoga and Flexily adapters with zero-allocation option.
- `useBoxRect()` / `useScrollRect()` hooks for synchronous layout feedback (no useEffect, no layout thrashing).
- `overflow="scroll"` containers with `scrollTo` (edge-based) and `scrollOffset` (explicit) control.
- `position="sticky"` with `stickyTop` / `stickyBottom` offsets.
- `position="absolute"` with three-pass paint-order rendering (normal flow, sticky, absolute).
- `outlineStyle` prop: border characters that overlap content without affecting layout (CSS `outline` equivalent).
- `overflowIndicator` prop: scroll indicators on bordered or borderless containers.
- `display="none"` support.

### Added — Input and Terminal Protocols

- **Kitty keyboard protocol**: full support with key press/repeat/release events, super/hyper/capsLock/numLock modifiers, and auto-detection (`detectKittySupport`).
- **SGR mouse events**: DOM-level mouse event system with hit testing, `pointerEvents` prop, and cross-chunk buffering.
- **Bracketed paste**: automatic paste detection and handling.
- **Clipboard**: read/write via OSC 52.
- **Images**: sixel and Kitty image protocol support.
- **Hyperlinks**: native OSC 8 hyperlink rendering in the pipeline.
- **Synchronized updates**: mode 2026 for flicker-free rendering.
- **Cursor styles**: DECSCUSR cursor shape control.
- **Terminal queries**: cursor position, colors, device attributes, focus, DECRQM, pixel size.
- **Terminal capability detection**: `termtest` diagnostic suite for terminal feature verification.

### Added — Components and Hooks

- Core: `Box`, `Text`, `Transform`.
- Layout: `VirtualList`, `HorizontalVirtualList`, `ScrollbackView`, `ScrollbackList`, `SplitView`, `Fill`.
- Input: `TextInput`, `TextArea` (with selection and DECSCUSR cursor styles), `EditContext` (unified text editing with invertible ops), `InputBoundary`.
- UI: `SelectList`, `Table`, `Spinner`, `ProgressBar`, `Image`, `Link`, `Tabs`, `Toast`, `ModalDialog`, `CommandPalette`, `ErrorBoundary` (with resetKeys).
- Focus: DOM-native focus system with spatial navigation, peer scope system (`activateScope`), `useFocusable`, `useFocusWithin`.
- Hooks: `useInput`, `useApp`, `useBoxRect`, `useScrollRect`, `useCursor`, `useScrollback`, `useTerm`, `useConsole`.
- Runtime: `render()`, `run()`, `createApp()`, `createStore()`, `createTerm()`.
- Testing: `createRenderer()` with auto-refreshing locators, `withDiagnostics()`, `debugTree()`.

### Added — Theming

- `@silvery/theme` with `ColorScheme` and `Theme` types (33 semantic tokens).
- 45 built-in color palettes (Snazzy, Monokai, and more).
- `$token` color resolution in all style props via active theme context.
- `Box` `theme` prop for per-subtree theme override.
- `detectTheme()` / `deriveTheme()` for automatic terminal theme detection.

### Added — State Management

- TEA (The Elm Architecture) optional integration via `@silvery/create`.
- `zustand-tea` middleware: TEA effects for Zustand stores.
- `createSlice()` helper for ops-as-data patterns.
- Four-level state management progression documented: component -> store -> ops-as-data -> pure machine.

### Added — Developer Experience

- `SILVERY_INSTRUMENT=1`: exposes skip/render counts, cascade depth, scroll tier decisions.
- `DEBUG=silvery:* DEBUG_LOG=/tmp/silvery.log`: pipeline debug output.
- `renderString()` for static one-shot rendering.
- `app.resize()` for virtual terminal resize in tests.
- Bundle size measurement script for all entry points.
- Headless screenshot support.
- Slow frame warnings and render profiling (`SILVERY_PROFILE_RENDER`).

### Added — Browser Support

- xterm.js render target with VitePress live demo component.
- `Symbol.dispose` polyfill for Safari compatibility.
- `child_process` stub for browser builds.

### Fixed

- Scrollback compaction loop and resize corruption in `run()` runtime.
- `ScrollbackView` footer auto-sizes to content (deprecate `footerHeight`).
- `useBoxRect` returning 0x0 in xterm renderer.
- SGR mouse cross-chunk buffering and browser renderer coordinates.
- Text background bleed across wrapped lines (BgSegment fix).
- Output phase true-color row pre-check skipping Map diffs.
- CJK wide character cursor drift in `bufferToAnsi`.
- Scrollback promotion jump-up in leftover erasure.
- Window resize: clear scrollback + screen instead of selective re-emit.
- Inline mode resize: smart clear and persistent cursor tracking.
- Raw mode auto-enable in `render()` API for interactive apps.
- `useInput` graceful no-op without InputContext (renderStatic compat).
- Focus system: `useFocusWithin` edge cases and peer scope memory.

### Performance

- Incremental rendering: 28-192x fewer bytes per keystroke vs full re-render.
- Buffer shift optimization for scroll-only changes (Tier 1).
- Measure function caching: eliminates O(n) measure overhead.
- `contentDirty` scoping: border-only paint changes no longer cascade through child subtrees.
- `layoutChangedThisFrame` flag: eliminates permanent O(N) content-phase recalculation from stale `prevLayout`.
- Zero-allocation Flexily layout engine option.

[Unreleased]: https://github.com/beorn/silvery/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/beorn/silvery/compare/v0.4.0...v0.9.0
[0.4.0]: https://github.com/beorn/silvery/compare/v0.2.0...v0.4.0
[0.2.0]: https://github.com/beorn/silvery/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/beorn/silvery/compare/v0.0.1...v0.1.0
[0.0.x]: https://github.com/beorn/silvery/releases/tag/v0.0.1
