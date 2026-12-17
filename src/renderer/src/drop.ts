import { useState } from 'react'
import type { DeckId } from '../../shared/types'
import type { Session } from './session'

/** Marks a track dragged out of the library, as opposed to a file from outside the app. */
export const TRACK_MIME = 'application/x-backspin-track'
/** Every track dragged out of the library at once, as a JSON list of paths. */
export const TRACKS_MIME = 'application/x-backspin-tracks'

interface DeckDrop {
  dropping: boolean
  dropProps: Pick<React.HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>
}

/** Lets a track be dropped on anything that belongs to a deck. */
export function useDeckDrop(session: Session, deck: DeckId): DeckDrop {
  const [dropping, setDropping] = useState(false)
  return {
    dropping,
    dropProps: {
      onDragOver: (ev) => {
        ev.preventDefault()
        setDropping(true)
      },
      onDragLeave: (ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setDropping(false)
      },
      onDrop: (ev) => {
        ev.preventDefault()
        setDropping(false)
        const file = ev.dataTransfer.files[0]
        const path =
          ev.dataTransfer.getData(TRACK_MIME) ||
          (file === undefined ? '' : window.api.pathForFile(file))
        if (path !== '') void session.loadPath(deck, path)
      }
    }
  }
}
