import { useEffect, useState } from 'react'
import type { LibraryTrack } from '../../shared/library'
import type { Session } from './session'

/** A track's artwork, or a plain record when it has none. */
export function Cover({
  session,
  track
}: {
  session: Session
  track: LibraryTrack | undefined
}): React.JSX.Element {
  const [shown, setShown] = useState<{ path: string; url: string } | null>(null)
  const path = track?.hasArt ? track.path : null
  const version = track?.version

  useEffect(() => {
    if (path === null) return
    let alive = true
    void session.library.art(path).then((url) => {
      if (alive && url !== null) setShown({ path, url })
    })
    return () => {
      alive = false
    }
  }, [session, path, version])

  return (
    <span className="cover">
      {path !== null && shown?.path === path ? (
        <img src={shown.url} alt="" draggable={false} />
      ) : (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx={10} cy={10} r={6.5} />
          <circle cx={10} cy={10} r={1.8} />
        </svg>
      )}
    </span>
  )
}
