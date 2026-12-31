import { describe, expect, test } from "vitest"
import { keyToAnsi, keyToKittyAnsi, matchHotkey, parseHotkey, parseKey } from "../src/keys.ts"

describe("parseKey — Alt/Option punctuation", () => {
  test("legacy ESC-prefixed punctuation preserves the meta modifier", () => {
    for (const hotkey of ["Alt+,", "Alt+.", "Alt+/"]) {
      const [input, key] = parseKey(keyToAnsi(hotkey))
      expect(input).toBe(hotkey.at(-1))
      expect(key.meta).toBe(true)
      expect(key.text).toBe(hotkey.at(-1))
    }
  })
})

describe("keyToAnsi — modifier encoding on tilde-terminated nav keys", () => {
  // Regression for @km/silvery/keyToAnsi-shift-pageup-pagedown-encoding:
  // before the fix, keyToAnsi("Shift+PageUp") returned the bare "\x1b[5~"
  // sequence (ignoring Shift) so app.press("Shift+PageUp") in tests, and
  // any caller assembling hotkey ANSI for PageUp/PageDown/Insert/Delete
  // with modifiers, lost the modifier — parseKeypress decoded it as
  // `pageUp:true, shift:false` and bindings checking `key.shift` never
  // matched. The fix encodes via xterm modifyOtherKeys-style
  // CSI number;mod ~ form (\x1b[5;2~ for Shift+PageUp).
  test("Shift+PageUp encodes via CSI 5;2 ~ and round-trips with shift=true", () => {
    const ansi = keyToAnsi("Shift+PageUp")
    expect(ansi).toBe("\x1b[5;2~")
    const [, key] = parseKey(ansi)
    expect(key.pageUp).toBe(true)
    expect(key.shift).toBe(true)
  })

  test("Shift+PageDown encodes via CSI 6;2 ~", () => {
    const ansi = keyToAnsi("Shift+PageDown")
    expect(ansi).toBe("\x1b[6;2~")
    const [, key] = parseKey(ansi)
    expect(key.pageDown).toBe(true)
    expect(key.shift).toBe(true)
  })

  test("Ctrl+PageUp encodes with mod=5", () => {
    const ansi = keyToAnsi("Control+PageUp")
    expect(ansi).toBe("\x1b[5;5~")
    const [, key] = parseKey(ansi)
    expect(key.pageUp).toBe(true)
    expect(key.ctrl).toBe(true)
    expect(key.shift).toBe(false)
  })

  test("Shift+Insert and Shift+Delete also receive the modifier", () => {
    const insertAnsi = keyToAnsi("Shift+Insert")
    expect(insertAnsi).toBe("\x1b[2;2~")
    const [, insertKey] = parseKey(insertAnsi)
    expect(insertKey.shift).toBe(true)

    const deleteAnsi = keyToAnsi("Shift+Delete")
    expect(deleteAnsi).toBe("\x1b[3;2~")
    const [, deleteKey] = parseKey(deleteAnsi)
    expect(deleteKey.shift).toBe(true)
    expect(deleteKey.delete).toBe(true)
  })

  test("bare PageUp / PageDown still emit the unmodified bare sequence", () => {
    expect(keyToAnsi("PageUp")).toBe("\x1b[5~")
    expect(keyToAnsi("PageDown")).toBe("\x1b[6~")
  })

  test("plus symbol key and combos encode correctly", () => {
    expect(keyToAnsi("+")).toBe("+")
    expect(keyToAnsi("Shift++")).toBe("+")
    expect(keyToAnsi("Shift+=")).toBe("+")
  })
})

describe("keyToAnsi / keyToKittyAnsi — Super/Hyper combos terminate (#49350 row 6)", () => {
  test("Super++ encodes '+' as Kitty CSI u without recursing", () => {
    expect(keyToAnsi("Super++")).toBe("\x1b[43;9u")
    expect(keyToKittyAnsi("Super++")).toBe("\x1b[43;9u")
    expect(keyToAnsi("cmd++")).toBe("\x1b[43;9u")
  })

  test("Super+Unknown returns mainKey without mutual recursion", () => {
    expect(keyToAnsi("Super+Unknown")).toBe("Unknown")
    expect(keyToKittyAnsi("Super+Unknown")).toBe("Unknown")
  })

  test("Super + supplementary-plane character encodes its Unicode codepoint", () => {
    expect(keyToAnsi("Super+😀")).toBe("\x1b[128512;9u")
    expect(keyToKittyAnsi("Super+😀")).toBe("\x1b[128512;9u")
  })

  test("ordinary keys stay unchanged", () => {
    expect(keyToAnsi("Super+a")).toBe("\x1b[97;9u")
    expect(keyToAnsi("Control+c")).toBe("\x03")
    expect(keyToAnsi("a")).toBe("a")
  })
})

describe("matchHotkey — shifted character punctuation (#49350 row 7)", () => {
  test("typing '?' (plain and Kitty CSI u) fires '?' and does not fire '/'", () => {
    for (const seq of ["?", "\x1b[47:63;2u"]) {
      const [input, key] = parseKey(seq)
      expect(matchHotkey(parseHotkey("/"), key, input)).toBe(false)
      expect(matchHotkey(parseHotkey("?"), key, input)).toBe(true)
    }
  })

  test("German Shift+7 (ESC [55:47;2u) fires '/' and does not fire '7'", () => {
    const [input, key] = parseKey("\x1b[55:47;2u")
    expect(matchHotkey(parseHotkey("/"), key, input)).toBe(true)
    expect(matchHotkey(parseHotkey("7"), key, input)).toBe(false)
  })

  test("Option+F, Caps Lock 'a', ctrl+a, ctrl+/, and super+k stay working", () => {
    const [optInp, optKey] = parseKey("\x1b[102;3;402u")
    expect(matchHotkey(parseHotkey("meta+f"), optKey, optInp)).toBe(true)

    const [capsInp, capsKey] = parseKey("\x1b[97;65;65u")
    expect(matchHotkey(parseHotkey("a"), capsKey, capsInp)).toBe(true)

    const [ctrlAInp, ctrlAKey] = parseKey(keyToAnsi("Control+a"))
    expect(matchHotkey(parseHotkey("ctrl+a"), ctrlAKey, ctrlAInp)).toBe(true)

    const [ctrlSlashInp, ctrlSlashKey] = parseKey(keyToAnsi("Control+/"))
    expect(matchHotkey(parseHotkey("ctrl+/"), ctrlSlashKey, ctrlSlashInp)).toBe(true)

    const [superKInp, superKKey] = parseKey(keyToAnsi("Super+k"))
    expect(matchHotkey(parseHotkey("super+k"), superKKey, superKInp)).toBe(true)
  })
})
