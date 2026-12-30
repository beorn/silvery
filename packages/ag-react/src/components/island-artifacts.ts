import type { IslandOutputArtifact } from "@silvery/ag/island-types"

const KITTY_COMMAND = /\x1b_G([A-Za-z0-9=,+-]*)(?:;[A-Za-z0-9+/=]*)?\x1b\\/y
const SIXEL_PICTURE = /^\x1bP[0-9;]*q[\x20-\x7e\t\r\n]*\x1b\\$/

/**
 * Whether a guest's packet is what an island projects: one Sixel picture, or Kitty graphics commands that carry their
 * data inline (`t=d`, the protocol's default medium).
 */
export function isPictureOnly({ protocol, sequence }: IslandOutputArtifact): boolean {
  if (protocol === "sixel") return SIXEL_PICTURE.test(sequence)
  let end = 0
  while (end < sequence.length) {
    KITTY_COMMAND.lastIndex = end
    const command = KITTY_COMMAND.exec(sequence)
    if (!command) return false
    if (command[1]!.split(",").some((key) => key.startsWith("t=") && key !== "t=d")) return false
    end = KITTY_COMMAND.lastIndex
  }
  return end > 0
}
