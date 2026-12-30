/**
 * Plain text and color values for use inside a terminal command.
 */

// C0, DEL and C1.
const CONTROLS = /[\x00-\x1f\x7f-\x9f]/g

/** @internal Remove C0, DEL and C1 characters. */
export function stripControls(text: string): string {
  return text.replace(CONTROLS, "")
}

/** @internal A color the way terminals and CSS write one: a name, `#rrggbb`, `rgb:rr/gg/bb`, `rgb(1, 2, 3)`. */
export function colorValue(color: string): string {
  if (!/^[\w#:/.,()% +-]+$/.test(color)) {
    throw new TypeError(`Not a color: ${JSON.stringify(color)}`)
  }
  return color
}
