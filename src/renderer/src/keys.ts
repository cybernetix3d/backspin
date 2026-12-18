// The deck shortcuts. The app listens for them (session.ts) and the help guide lists them.
import type { DeckId } from '../../shared/types'

export type KeyAction = [DeckId, 'play' | 'cue' | 'sync' | 'loop' | number]
/** Keyboard shortcuts, by key position. Shift with a pad key clears that hot cue. */
export const KEYS: Record<string, KeyAction> = {
  KeyZ: [0, 'cue'],
  KeyX: [0, 'play'],
  KeyC: [0, 'sync'],
  KeyV: [0, 'loop'],
  KeyM: [1, 'loop'],
  Comma: [1, 'sync'],
  Period: [1, 'cue'],
  Slash: [1, 'play'],
  ...Object.fromEntries(
    ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyQ', 'KeyW', 'KeyE', 'KeyR'].map(
      (k, i): [string, KeyAction] => [k, [0, i]]
    )
  ),
  ...Object.fromEntries(
    ['Digit7', 'Digit8', 'Digit9', 'Digit0', 'KeyU', 'KeyI', 'KeyO', 'KeyP'].map(
      (k, i): [string, KeyAction] => [k, [1, i]]
    )
  )
}

const SYMBOLS: Record<string, string> = { Comma: ',', Period: '.', Slash: '/' }

/** What is printed on a key, on a US or UK keyboard. */
const keyCap = (code: string): string => SYMBOLS[code] ?? code.replace(/^(Key|Digit)/, '')

/** The key for an action on a deck. Pads are 0 to 7. */
export function keyFor(deck: DeckId, action: KeyAction[1]): string {
  const code = Object.keys(KEYS).find((k) => KEYS[k][0] === deck && KEYS[k][1] === action)
  return code === undefined ? '' : keyCap(code)
}
