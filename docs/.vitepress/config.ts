import type MarkdownIt from "markdown-it"
import type StateCore from "markdown-it/lib/rules_core/state_core.mjs"
import { defineConfig } from "vitepress"
import { withMermaid } from "vitepress-plugin-mermaid"
import llmstxt from "vitepress-plugin-llms"
import {
  glossaryPlugin,
  compileEntities,
  replaceInHtml,
  seoHead,
  seoTransformPageData,
  validateGlossary,
  loadTerminalGlossary,
  loadEcosystemGlossary,
} from "vitepress-enrich"
import siteGlossary from "../content/glossary.json"

// Load terminal glossary — loadTerminalGlossary() uses import.meta.dirname + readFileSync
// which can fail silently in vitepress's Node.js SSR build. Log count to catch silent failures.
const termGlossary = loadTerminalGlossary()
const ecoGlossary = loadEcosystemGlossary({ exclude: ["silvery.dev"] })
if (termGlossary.length === 0) {
  console.warn(
    "[glossary] WARNING: terminal glossary loaded 0 entries — autolinks for terminal terms (tmux, Kitty, SGR, etc.) will be missing",
  )
}
console.log(
  `[glossary] Loaded: ${siteGlossary.length} site + ${termGlossary.length} terminal + ${ecoGlossary.length} ecosystem = ${siteGlossary.length + termGlossary.length + ecoGlossary.length} total`,
)
const glossary = [...siteGlossary, ...termGlossary, ...ecoGlossary]
const compiledGlossary = compileEntities(glossary)

// Build href → tooltip map for enriching manual links in feature cards
const hrefTooltipMap = new Map<string, string>()
for (const entity of glossary) {
  if (entity.href && entity.tooltip) {
    hrefTooltipMap.set(entity.href, entity.tooltip)
  }
}

/** Add data-tooltip and hover-link class to manual <a> tags that match glossary hrefs. */
function enrichManualLinks(html: string): string {
  return html.replace(/<a\s([^>]*?)>/g, (match, attrs: string) => {
    // Skip links that already have data-tooltip (from glossary autolinker)
    if (attrs.includes("data-tooltip")) return match
    const hrefMatch = attrs.match(/href="([^"]*)"/)
    if (!hrefMatch) return match
    const href = hrefMatch[1]
    // Try exact match, then without fragment
    const tooltip = hrefTooltipMap.get(href) ?? hrefTooltipMap.get(href.replace(/#.*$/, ""))
    if (!tooltip) return match
    const escaped = tooltip.replace(/&/g, "&amp;").replace(/"/g, "&quot;")
    // Add hover-link class (merge with existing if present)
    const hasClass = attrs.match(/class="([^"]*)"/)
    let newAttrs: string
    if (hasClass) {
      newAttrs = attrs.replace(/class="([^"]*)"/, `class="$1 hover-link" data-tooltip="${escaped}"`)
    } else {
      newAttrs = `${attrs} class="hover-link" data-tooltip="${escaped}"`
    }
    return `<a ${newAttrs}>`
  })
}

/**
 * VitePress derives a page's <title> with `md.parseInline(frontmatter.title, {})`, and
 * markdown-it's parseInline runs core rules. The glossary linker is a core rule, so it
 * wrapped a glossary term in a title ("Ink", "Silvery") in an <a>, and a title token that
 * carries HTML resolves to an empty string (shouldAllowHtml: false) — the page then fell
 * back to the bare site name. An autolink belongs in prose, not in a <title>, so keep the
 * linker out of inline-only parses.
 */
function keepTitlesOutOfGlossaryLinks(md: MarkdownIt): void {
  const rules = md.core.ruler as unknown as {
    __rules__: Array<{ name: string; fn: (state: StateCore) => void }>
  }
  const entry = rules.__rules__.find((rule) => rule.name === "glossary_links")
  if (!entry) {
    throw new Error(
      "[glossary] core rule 'glossary_links' not found — the <title> guard cannot be installed",
    )
  }
  const link = entry.fn
  entry.fn = (state) => {
    if (!state.inlineMode) link(state)
  }
}

const SITE_NAME = "Silvery"
/** The one page allowed to carry the bare site name as its <title>. */
const TITLE_EXEMPT = new Set(["index.md"])
/** Every page's final title, as VitePress resolved it, recorded for the check below. */
const pageTitles = new Map<string, string>()

/**
 * Every page's <title> must be its own, not the bare site name: a page whose title
 * resolves to "" (or to "Silvery") tells search engines and tabs nothing.
 */
function checkEveryPageHasItsOwnTitle(): void {
  if (pageTitles.size === 0) {
    throw new Error(
      "[seo] transformPageData recorded no page titles — the <title> check measured nothing",
    )
  }
  const bare: string[] = []
  for (const [file, title] of pageTitles) {
    if (TITLE_EXEMPT.has(file)) continue
    const trimmed = title.trim()
    if (trimmed === "" || trimmed === SITE_NAME) {
      bare.push(`${file} → ${trimmed === "" ? "no title" : `"${trimmed}"`}`)
    }
  }
  if (bare.length > 0) {
    throw new Error(
      `[seo] ${bare.length} page(s) would be titled with the bare site name "${SITE_NAME}": ${bare.join("; ")}`,
    )
  }
}

const seoOptions = {
  hostname: "https://silvery.dev",
  siteName: "Silvery",
  description: "React for modern terminal apps — powerful apps, polished UIs, proudly terminal",
  ogImage: "https://silvery.dev/og-image.png",
  author: {
    name: "Bjørn Stabell",
    url: "https://beorn.codes",
    sameAs: ["https://github.com/beorn"],
  },
  codeRepository: "https://github.com/beorn/silvery",
}

export default withMermaid(
  defineConfig({
    sitemap: { hostname: "https://silvery.dev" },
    lastUpdated: true,
    // Blog excluded by default (not ready for public). Use INCLUDE_BLOG=1 for local preview.
    srcExclude: [...(process.env.INCLUDE_BLOG ? [] : ["blog/**"]), "showcase-inventory.md"],
    vite: {
      optimizeDeps: {
        // dayjs is CJS; Vite needs to pre-bundle it for mermaid's ESM import
        include: ["dayjs"],
      },
      plugins: [
        llmstxt({
          // Auto-generates llms.txt (index) and llms-full.txt (complete docs)
          // at build time following the llmstxt.org standard
        }),
      ],
      build: {
        rollupOptions: {
          // Termless packages are runtime-only (STRICT_TERMINAL verification)
          // and not available in the standalone silvery repo CI
          external: ["@termless/core", "@termless/xtermjs", "@termless/ghostty"],
        },
      },
      ssr: {
        noExternal: ["vitepress-enrich"],
        external: ["@termless/core", "@termless/xtermjs", "@termless/ghostty"],
      },
    },

    title: "Silvery",
    description:
      "Silvery — React for modern terminal apps. Responsive layouts, incremental rendering, a component library. Ink-compatible. Pure TypeScript, no WASM.",
    base: "/",

    markdown: {
      config(md) {
        md.use(glossaryPlugin, { entities: glossary })
        keepTitlesOutOfGlossaryLinks(md)
      },
    },

    head: [
      ["link", { rel: "icon", type: "image/svg+xml", href: "/logo.svg" }],
      [
        "script",
        {
          defer: "",
          src: "https://static.cloudflareinsights.com/beacon.min.js",
          "data-cf-beacon": '{"token": "22f9c4cb26ce4f21bd36ed1b772c226e"}',
        },
      ],
      ...seoHead(seoOptions),
    ],

    transformPageData(pageData, ctx) {
      // Glossary autolinks in frontmatter feature card details
      const features = pageData.frontmatter.features as Array<{ details?: string }> | undefined
      if (features) {
        for (const feature of features) {
          if (feature.details) {
            feature.details = enrichManualLinks(replaceInHtml(feature.details, compiledGlossary))
          }
        }
      }
      // SEO metadata
      const transformed = seoTransformPageData(seoOptions)(pageData, ctx)
      pageTitles.set(pageData.relativePath, pageData.title ?? "")
      return transformed
    },

    buildEnd(siteConfig) {
      validateGlossary(glossary, siteConfig)
      checkEveryPageHasItsOwnTitle()
    },

    themeConfig: {
      logo: "/logo.svg",
      siteTitle: "Silvery",

      nav: [
        {
          text: "Getting Started",
          items: [
            { text: "Quick Start", link: "/getting-started/quick-start" },
            { text: "Migrate from Ink", link: "/getting-started/migrate-from-ink" },
          ],
        },
        { text: "The Silvery Way", link: "/guide/the-silvery-way" },
        {
          text: "Guides",
          items: [
            { text: "Why Silvery?", link: "/guide/why-silvery" },
            { text: "Silvery vs Ink", link: "/guide/silvery-vs-ink" },
            { text: "FAQ", link: "/guide/faq" },
            { text: "Components", link: "/guides/components" },
            { text: "Building an App", link: "/guides/terminal-apps" },
            // "State Management" gated: documents Silvertea (@silvery/create), not yet shipped — see /guides/state-management
            { text: "Layouts", link: "/guide/layouts" },
            { text: "Responsive Layout", link: "/guide/responsive-layout" },
            { text: "Minimum Width", link: "/guide/min-width" },
            { text: "Styling", link: "/guide/styling" },
            { text: "Scrolling", link: "/guide/scrolling" },
            { text: "Text Selection", link: "/guide/text-selection" },
            { text: "Clipboard", link: "/guide/clipboard" },
            { text: "Find", link: "/guide/find" },
            { text: "Islands", link: "/guide/island" },
            { text: "Testing", link: "/guide/testing" },
            { text: "Debugging", link: "/guide/debugging" },
          ],
        },
        {
          text: "Reference",
          items: [
            { text: "Components & Hooks", link: "/reference/components-hooks" },
            { text: "Packages", link: "/reference/packages" },
            { text: "Compatibility", link: "/reference/compatibility" },
            { text: "Lifecycle", link: "/reference/lifecycle" },
            { text: "Sterling", link: "/reference/sterling" },
            { text: "Token Taxonomy", link: "/reference/token-taxonomy" },
            { text: "Color Schemes", link: "/reference/color-schemes" },
            { text: "Capability Tiers", link: "/reference/capability-tiers" },
            { text: "Custom Tokens", link: "/reference/custom-tokens" },
            { text: "Style", link: "/reference/style" },
            { text: "Term — the I/O umbrella", link: "/reference/term" },
            { text: "CLS", link: "/reference/cls" },
            { text: "Recipes", link: "/reference/recipes" },
          ],
        },
        {
          text: "Examples",
          items: [
            { text: "Components", link: "/examples/components" },
            { text: "Layout", link: "/examples/layout" },
            { text: "Forms & Input", link: "/examples/forms" },
            { text: "Tables & Data", link: "/examples/tables" },
            { text: "Scrollback", link: "/examples/scrollback" },
            { text: "Terminal Protocols", link: "/examples/terminal" },
            { text: "AI Coding Agent", link: "/examples/ai-chat" },
            { text: "Testing", link: "/examples/testing" },
          ],
        },
        { text: "Themes", link: "/themes" },
        // Blog hidden until we have 5+ articles — see km-market.blog-content
        // { text: "Blog", link: "/blog/" },
        { text: "About", link: "/about" },
      ],

      sidebar: [
        {
          text: "Getting Started",
          items: [
            { text: "Quick Start", link: "/getting-started/quick-start" },
            { text: "Migrate from Ink", link: "/getting-started/migrate-from-ink" },
          ],
        },
        {
          text: "The Silvery Way",
          link: "/guide/the-silvery-way",
        },
        {
          text: "Guides",
          collapsed: false,
          items: [
            { text: "Components", link: "/guides/components" },
            { text: "Building an App", link: "/guides/terminal-apps" },
            // "State Management" gated: documents Silvertea (@silvery/create), not yet shipped — see /guides/state-management
            { text: "Layouts", link: "/guide/layouts" },
            { text: "Responsive Layout", link: "/guide/responsive-layout" },
            { text: "Minimum Width", link: "/guide/min-width" },
            { text: "Styling", link: "/guide/styling" },
            { text: "Scrolling", link: "/guide/scrolling" },
            { text: "Text Selection", link: "/guide/text-selection" },
            { text: "Clipboard", link: "/guide/clipboard" },
            { text: "Find", link: "/guide/find" },
            { text: "Islands", link: "/guide/island" },
            { text: "Testing", link: "/guide/testing" },
            { text: "Debugging", link: "/guide/debugging" },
            { text: "Why Silvery?", link: "/guide/why-silvery" },
            { text: "FAQ", link: "/guide/faq" },
            {
              text: "Comparisons",
              collapsed: true,
              items: [
                { text: "Silvery vs Ink", link: "/guide/silvery-vs-ink" },
                { text: "Silvery vs BubbleTea", link: "/guide/silvery-vs-bubbletea" },
                { text: "Silvery vs Textual", link: "/guide/silvery-vs-textual" },
                { text: "Silvery vs Blessed", link: "/guide/silvery-vs-blessed" },
              ],
            },
          ],
        },
        {
          text: "API Reference",
          link: "/api/",
          collapsed: false,
          items: [
            {
              text: "Components",
              collapsed: false,
              items: [
                { text: "Box", link: "/api/box" },
                { text: "Text", link: "/api/text" },
                { text: "SelectList", link: "/api/select-list" },
                { text: "TextInput", link: "/api/text-input" },
                { text: "TextArea", link: "/api/text-area" },
                { text: "ListView", link: "/api/list-view" },
                { text: "Tabs", link: "/api/tabs" },
                { text: "Table", link: "/api/table" },
                { text: "Spinner", link: "/api/spinner" },
                { text: "ProgressBar", link: "/api/progress-bar" },
                { text: "CommandPalette", link: "/api/command-palette" },
                { text: "Newline", link: "/api/newline" },
                { text: "Spacer", link: "/api/spacer" },
                { text: "Static", link: "/api/static" },
              ],
            },
            {
              text: "Hooks",
              collapsed: false,
              items: [
                { text: "useBoxRectDangerously", link: "/api/use-box-rect" },
                { text: "useScrollRect", link: "/api/use-scroll-rect" },
                { text: "useScreenRect", link: "/api/use-screen-rect" },
                { text: "useResponsiveBoxProps", link: "/api/use-responsive-box-props" },
                { text: "useResponsiveValue", link: "/api/use-responsive-value" },
                { text: "useHotkey", link: "/api/use-hotkey" },
                { text: "useTextInput", link: "/api/use-text-input" },
                { text: "useInput", link: "/api/use-input" },
                { text: "useRawKeyEvent", link: "/api/use-raw-key-event" },
                { text: "useApp", link: "/api/use-app" },
                { text: "useStdout", link: "/api/use-stdout" },
                { text: "Focus Hooks", link: "/api/use-focus" },
              ],
            },
            {
              text: "Term sub-owners",
              collapsed: false,
              items: [
                { text: "term.input", link: "/api/term-input" },
                { text: "term.output", link: "/api/term-output" },
                { text: "term.modes", link: "/api/term-modes" },
                { text: "term.size", link: "/api/term-size" },
                { text: "term.signals", link: "/api/term-signals" },
                { text: "term.console", link: "/api/term-console" },
              ],
            },
            { text: "render", link: "/api/render" },
          ],
        },
        {
          text: "Reference",
          collapsed: true,
          items: [
            { text: "Components & Hooks", link: "/reference/components-hooks" },
            { text: "Packages", link: "/reference/packages" },
            { text: "Ink/Chalk Compatibility", link: "/reference/compatibility" },
            { text: "Components", link: "/reference/components" },
            { text: "Hooks", link: "/reference/hooks" },
            { text: "Lifecycle", link: "/reference/lifecycle" },
            { text: "Sterling", link: "/reference/sterling" },
            { text: "Token Taxonomy", link: "/reference/token-taxonomy" },
            { text: "Color Schemes", link: "/reference/color-schemes" },
            { text: "Capability Tiers", link: "/reference/capability-tiers" },
            { text: "Custom Tokens", link: "/reference/custom-tokens" },
            { text: "Input Features", link: "/reference/input-features" },
            { text: "Streams", link: "/reference/streams" },
            { text: "Text Cursor", link: "/reference/text-cursor" },
            { text: "Text Sizing", link: "/reference/text-sizing" },
            { text: "Style", link: "/reference/style" },
            { text: "Scroll Regions", link: "/reference/scroll-regions" },
            { text: "Robust Ops", link: "/reference/robust-ops" },
            { text: "Terminal Capabilities", link: "/reference/terminal-capabilities" },
            { text: "Terminal Matrix", link: "/reference/terminal-matrix" },
            { text: "Term — the I/O umbrella", link: "/reference/term" },
            { text: "CLS", link: "/reference/cls" },
            { text: "Devtools", link: "/reference/devtools" },
            { text: "Environment Variables", link: "/reference/environment-variables" },
            { text: "Recipes", link: "/reference/recipes" },
            { text: "@silvery/commander", link: "/reference/commander" },
            { text: "@silvery/ansi", link: "/reference/ansi" },
            { text: "@silvery/ansi/schemes", link: "/reference/theme" },
          ],
        },
        {
          text: "Deep Dives",
          collapsed: true,
          items: [
            { text: "Hooks", link: "/guide/hooks" },
            { text: "Layouts", link: "/guide/layouts" },
            { text: "Event Handling", link: "/guide/event-handling" },
            { text: "Input Limitations", link: "/guide/input-limitations" },
            { text: "Cursor API", link: "/guide/cursor-api" },
            { text: "TextArea Design", link: "/guide/textarea-design" },
            { text: "Kitty Protocol", link: "/guide/kitty-protocol" },
            { text: "Layout Engine", link: "/guide/layout-engine" },
            { text: "Layout as Output", link: "/guide/layout-as-output" },
            { text: "Layout Coordinates", link: "/guide/layout-coordinates" },
            { text: "CSS Alignment", link: "/guide/css-alignment" },
            { text: "ANSI Layering", link: "/guide/ansi-layering" },
            { text: "Runtime Layers", link: "/guide/runtime-layers" },
            { text: "Providers and Plugins", link: "/guide/providers" },
            { text: "Headless Machines", link: "/guide/headless-machines" },
            { text: "Runtime Getting Started", link: "/guide/runtime-getting-started" },
            { text: "Imports", link: "/guide/imports" },
            { text: "React 19", link: "/guide/react-19" },
            { text: "Troubleshooting", link: "/guide/troubleshooting" },
          ],
        },
        {
          text: "Examples",
          collapsed: true,
          items: [
            { text: "Overview", link: "/examples/" },

            { text: "Components", link: "/examples/components" },
            { text: "Layout", link: "/examples/layout" },
            { text: "Forms & Input", link: "/examples/forms" },
            { text: "Tables & Data", link: "/examples/tables" },
            { text: "Scrollback", link: "/examples/scrollback" },
            { text: "Terminal Protocols", link: "/examples/terminal" },
            { text: "AI Coding Agent", link: "/examples/ai-chat" },
            { text: "Testing", link: "/examples/testing" },
          ],
        },
        // Blog hidden until we have 5+ polished articles — see km-market.blog-content
        // {
        //   text: "Blog",
        //   collapsed: true,
        //   items: [
        //     { text: "All Posts", link: "/blog/" },
        //     { text: "Why Claude Code Flickers", link: "/blog/claude-code-rendering-dilemma" },
        //     { text: "Build a CLI Dashboard in 50 Lines", link: "/blog/build-cli-dashboard" },
        //     { text: "Silvery vs Ink: Benchmarks", link: "/blog/silvery-vs-ink-benchmarks" },
        //     { text: "Layout-First Rendering", link: "/blog/layout-first-rendering" },
        //     { text: "Building an AI Agent TUI", link: "/blog/building-ai-agent-tui" },
        //   ],
        // },
        {
          text: "Components Library",
          collapsed: true,
          items: [
            { text: "Overview", link: "/components/README" },
            { text: "Badge", link: "/components/Badge" },
            { text: "Breadcrumb", link: "/components/Breadcrumb" },
            { text: "Button", link: "/components/Button" },
            { text: "Console", link: "/components/Console" },
            { text: "Divider", link: "/components/Divider" },
            { text: "ErrorBoundary", link: "/components/ErrorBoundary" },
            { text: "Form", link: "/components/Form" },
            { text: "Image", link: "/components/Image" },
            { text: "Link", link: "/components/Link" },
            { text: "ModalDialog", link: "/components/ModalDialog" },
            { text: "PickerDialog", link: "/components/PickerDialog" },
            { text: "Screen", link: "/components/Screen" },
            { text: "ScrollbackView", link: "/components/ScrollbackView" },
            { text: "ScrollbackList", link: "/components/ScrollbackList" },
            { text: "SearchBar", link: "/components/SearchBar" },
            { text: "Skeleton", link: "/components/Skeleton" },
            { text: "SplitView", link: "/components/SplitView" },
            { text: "Toast", link: "/components/Toast" },
            { text: "Toggle", link: "/components/Toggle" },
            { text: "Tooltip", link: "/components/Tooltip" },
            { text: "TreeView", link: "/components/TreeView" },
            { text: "Typography", link: "/components/typography" },
          ],
        },
        {
          text: "Design",
          collapsed: true,
          items: [
            { text: "Dynamic Scrollback", link: "/design/dynamic-scrollback" },
            { text: "Terminal Support Strategy", link: "/design/terminal-support-strategy" },
          ],
        },
        {
          text: "Project",
          collapsed: true,
          items: [{ text: "Contributing", link: "/contributing" }],
        },
      ],

      socialLinks: [
        { icon: "github", link: "https://github.com/beorn/silvery" },
        {
          icon: {
            svg: '<svg viewBox="0 0 780 250"><path fill="currentColor" d="M240 250h100v-50h100V0H240v250zm-30-250H70C31.4 0 0 31.4 0 70v110c0 38.6 31.4 70 70 70h140v-50H70c-11 0-20-9-20-20V70c0-11 9-20 20-20h140V0zm390 0H390v250h100V150h110c38.6 0 70-31.4 70-70V70c0-38.6-31.4-70-70-70zm-30 100H490V50h110c11 0 20 9 20 20s-9 20-20 20z"/></svg>',
          },
          link: "https://www.npmjs.com/package/silvery",
        },
      ],

      outline: { level: [2, 3] },

      search: {
        provider: "local",
      },

      footer: {
        message:
          'Layout by <a href="https://beorn.codes/flexily">Flexily</a> · Tested with <a href="https://termless.dev">Termless</a> · Compatibility at <a href="https://terminfo.dev">terminfo.dev</a>',
        copyright: 'Built by <a href="https://beorn.codes">Bjørn Stabell</a>',
      },
    },
  }),
)
