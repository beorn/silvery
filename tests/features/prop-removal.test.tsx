/**
 * Prop Removal Tests
 *
 * Tests that layout props are properly reset when removed on rerender.
 * Bug: applyBoxProps only set layout properties when they were defined,
 * but never reset them when they became undefined on rerender.
 * Fix: wasRemoved() helper detects when a prop was in oldProps but not newProps.
 */

import React from "react"
import { describe, test, expect } from "vitest"
import { createRenderer, stripAnsi } from "@silvery/test"
import { Box, Text } from "@silvery/ag-react"
import { Box as InkBox, Text as InkText, render } from "../../packages/ink/src/ink"
import createStdout from "../compat/ink/helpers/create-stdout"

describe("one prop for another on rerender", () => {
  test.each<[string, React.ReactElement, React.ReactElement]>([
    ["an id for a color", <Text testID="x">hi</Text>, <Text color="red">hi</Text>],
    [
      "an id for a width",
      <Box testID="x" borderStyle="single" alignSelf="flex-start">
        <Text>hi</Text>
      </Box>,
      <Box width={12} borderStyle="single" alignSelf="flex-start">
        <Text>hi</Text>
      </Box>,
    ],
    [
      "one fitWidth for another",
      <Box fitWidth={[18]} borderStyle="single" alignSelf="flex-start">
        <Text>hi</Text>
      </Box>,
      <Box fitWidth={[8]} borderStyle="single" alignSelf="flex-start">
        <Text>hi</Text>
      </Box>,
    ],
    [
      "truncating for wrapping",
      <Box width={5} flexDirection="column">
        <Text wrap="truncate">hello world</Text>
        <Text>end</Text>
      </Box>,
      <Box width={5} flexDirection="column">
        <Text wrap="wrap">hello world</Text>
        <Text>end</Text>
      </Box>,
    ],
  ])("%s looks like a fresh render", (_name, from, to) => {
    const app = createRenderer({ cols: 20, rows: 5 })(from)
    app.rerender(to)
    expect(app.ansi).toBe(createRenderer({ cols: 20, rows: 5 })(to).ansi)
  })
})

describe("prop removal on rerender", () => {
  test("marginLeft is removed", () => {
    const r = createRenderer({ cols: 20, rows: 5 })
    const app = r(
      <Box marginLeft={1}>
        <Text>X</Text>
      </Box>,
    )
    expect(stripAnsi(app.text)).toBe(" X")

    app.rerender(
      <Box>
        <Text>X</Text>
      </Box>,
    )
    expect(stripAnsi(app.text)).toBe("X")
  })

  test("marginLeft is removed (ink compat render)", () => {
    const stdout = createStdout(100)
    const instance = render(
      <InkBox marginLeft={1}>
        <InkText>X</InkText>
      </InkBox>,
      { stdout },
    )
    expect(stripAnsi(stdout.get())).toBe(" X")

    instance.rerender(
      <InkBox>
        <InkText>X</InkText>
      </InkBox>,
    )
    expect(stripAnsi(stdout.get())).toBe("X")
    instance.unmount()
  })

  test("paddingLeft is removed", () => {
    const r = createRenderer({ cols: 20, rows: 5 })
    const app = r(
      <Box paddingLeft={2}>
        <Text>X</Text>
      </Box>,
    )
    expect(stripAnsi(app.text)).toBe("  X")

    app.rerender(
      <Box>
        <Text>X</Text>
      </Box>,
    )
    expect(stripAnsi(app.text)).toBe("X")
  })

  test("flexGrow removal resets to default", () => {
    const stdout = createStdout(20)
    const instance = render(
      <InkBox>
        <InkBox flexGrow={1}>
          <InkText>X</InkText>
        </InkBox>
        <InkText>Y</InkText>
      </InkBox>,
      { stdout },
    )

    instance.rerender(
      <InkBox>
        <InkBox>
          <InkText>X</InkText>
        </InkBox>
        <InkText>Y</InkText>
      </InkBox>,
    )
    expect(stripAnsi(stdout.get())).toBe("XY")
    instance.unmount()
  })

  test("width removal resets to auto sizing", () => {
    const r = createRenderer({ cols: 20, rows: 5 })
    const app = r(
      <Box flexDirection="column">
        <Box width={15}>
          <Text>ABCDE</Text>
        </Box>
      </Box>,
    )

    app.rerender(
      <Box flexDirection="column">
        <Box>
          <Text>ABCDE</Text>
        </Box>
      </Box>,
    )
    expect(stripAnsi(app.text)).toBe("ABCDE")
  })

  test("height removal resets to auto sizing", () => {
    const r = createRenderer({ cols: 20, rows: 10 })
    const app = r(
      <Box height={3}>
        <Text>X</Text>
      </Box>,
    )

    app.rerender(
      <Box>
        <Text>X</Text>
      </Box>,
    )
    expect(stripAnsi(app.text)).toBe("X")
  })

  test("maxWidth removal only resets when prop was previously set", () => {
    const r = createRenderer({ cols: 20, rows: 5 })
    // First render without maxWidth — should not trigger unconditional reset
    const app = r(
      <Box flexDirection="column">
        <Box maxWidth={5}>
          <Text>ABCDEFGHIJ</Text>
        </Box>
      </Box>,
    )
    // Text should be constrained to 5 chars
    expect(stripAnsi(app.text)).toContain("ABCDE")

    // Remove maxWidth — should reset to unconstrained
    app.rerender(
      <Box flexDirection="column">
        <Box>
          <Text>ABCDEFGHIJ</Text>
        </Box>
      </Box>,
    )
    expect(stripAnsi(app.text)).toContain("ABCDEFGHIJ")
  })

  test("maxHeight removal only resets when prop was previously set", () => {
    const r = createRenderer({ cols: 20, rows: 10 })
    const app = r(
      <Box flexDirection="column">
        <Box maxHeight={1} flexDirection="column">
          <Text>Line1</Text>
          <Text>Line2</Text>
        </Box>
      </Box>,
    )

    // Remove maxHeight — should reset to unconstrained
    app.rerender(
      <Box flexDirection="column">
        <Box flexDirection="column">
          <Text>Line1</Text>
          <Text>Line2</Text>
        </Box>
      </Box>,
    )
    expect(stripAnsi(app.text)).toContain("Line2")
  })
})
