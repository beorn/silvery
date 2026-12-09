/**
 * @failure  A host-config method that react-reconciler calls on transition or
 *           Suspense-retry commits is missing, so those commits throw an
 *           uncaught TypeError and never land.
 * @level    l2
 * @consumer #42331 (ag-code side panel's Suspense version suffix); every
 *           startTransition caller
 * @testonly none
 *
 * Host config: a commit on a transition or Suspense-retry lane.
 *
 * react-reconciler 0.34 sends every commit whose lanes are all transition or
 * retry lanes through `completeRootWhenReady`, which calls the host config's
 * `suspendOnActiveViewTransition(state, container)`. A host config without it
 * throws `suspendOnActiveViewTransition is not a function` out of the
 * scheduler as an uncaught exception, so the commit never lands (#42331,
 * first seen from ag-code's side panel, whose Suspense boundary resolves on
 * a retry lane).
 */

import React, { startTransition, Suspense, use, useState } from "react"
import { describe, expect, test, vi } from "vitest"
import { createRenderer } from "@silvery/test"
import { Box, Text } from "@silvery/ag-react"

function settle(): Promise<void> {
  return new Promise((r) => setTimeout(r, 50))
}

describe("reconciler: commits on transition and retry lanes", () => {
  test("a startTransition update commits", async () => {
    const render = createRenderer({ cols: 40, rows: 3, autoRender: true })
    let setLabel!: (v: string) => void

    function App() {
      const [label, set] = useState("before")
      setLabel = set
      return (
        <Box>
          <Text>{label}</Text>
        </Box>
      )
    }

    const app = render(<App />)
    expect(app.text).toContain("before")

    startTransition(() => setLabel("after"))
    await settle()

    expect(app.text).toContain("after")
  })

  test("a Suspense boundary mounted by an update reveals its content on the retry lane", async () => {
    const render = createRenderer({ cols: 40, rows: 3, autoRender: true })
    let resolve!: (v: string) => void
    const promise = new Promise<string>((r) => {
      resolve = r
    })
    let show!: () => void

    function Async() {
      return <Text>{use(promise)}</Text>
    }

    function App() {
      const [visible, setVisible] = useState(false)
      show = () => setVisible(true)
      return (
        <Box>
          {visible ? (
            <Suspense fallback={<Text>Loading</Text>}>
              <Async />
            </Suspense>
          ) : (
            <Text>idle</Text>
          )}
        </Box>
      )
    }

    const app = render(<App />)
    show()
    await settle()
    expect(app.text).toContain("Loading")

    // React holds a just-shown fallback for its 300 ms throttle before the
    // retry-lane commit that reveals the content.
    resolve("Resolved")
    await vi.waitFor(() => expect(app.text).toContain("Resolved"), { timeout: 2_000 })
  })
})
