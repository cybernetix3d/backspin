# In-app help

Written 2026-12-18. Approved by Tim, who added: cover shifting the beat grid.

**Why:** the only help was tooltips and developer notes. Backspin is now public, so new people need a guide, and
Tim needs a quick look-up during a session.

**What:** a Help key at the right of the top bar opens a guide over the app: topics on the left, the topic on the
right, and a search over everything. F1 or Cmd/Ctrl+/ opens it too. `?` is not used: it shares a key with Play on
deck B. Esc, the close button or a click outside closes it.

**While it is open:** sound and the FLX4 carry on. The app's keyboard shortcuts pause, so typing a search cannot
start a deck.

**Content:** plain and short, checked against the code, works offline. Includes how to shift the beat grid, whose
buttons are only in the Full decks view.

**Approaches:**

- A guide inside the app (chosen): always there, works offline.
- A web page: easier to update, but needs internet, which is a poor fit during a set.
- Labels over the live controls: good to look at, but cannot explain sync or importing from rekordbox.

**Not included:** a first-run tour, translations, changes to the controls themselves.

**Parts:**

- `src/renderer/src/keys.ts`: the deck shortcuts, moved out of `session.ts` so the app and the guide share one list.
- `src/renderer/src/helpText.ts`: the guide's text and its search. No React, so it can be tested.
- `src/renderer/src/Help.tsx`: the key and the guide.
