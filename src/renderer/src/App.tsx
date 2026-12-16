import { useEffect, useState, useSyncExternalStore } from 'react'
import { Deck } from './Deck'
import { Mixer } from './Mixer'
import { getSession, NOTICES, type Session } from './session'
import { ZoomWave } from './Waveform'

function outputLabel(session: Session): { text: string; warn: boolean } {
  const { output, outputKnown, controllerSeen } = session.view
  if (!outputKnown) return { text: 'Starting sound', warn: false }
  if (output === null) return { text: controllerSeen ? 'Waiting for the controller' : NOTICES.noSound, warn: true }
  const ms = `${output.latencyMs.toFixed(1)} ms`
  if (output.controller && output.exclusive) return { text: `Direct audio, ${ms}`, warn: false }
  if (output.controller) return { text: `Shared audio, ${ms}`, warn: true }
  return { text: 'Computer speakers', warn: false }
}

function Screen({ session }: { session: Session }): React.JSX.Element {
  const view = useSyncExternalStore(session.subscribe, session.getView)
  const out = outputLabel(session)
  const lost = view.controllerSeen && !view.controllerConnected

  return (
    <div className="app">
      <header className="bar">
        {view.controllerConnected ? (
          <span className="chip">
            <span className="dot" />
            DDJ-FLX4 connected
          </span>
        ) : lost ? (
          <span className="chip warn" role="alert">
            {NOTICES.controllerLost}
          </span>
        ) : (
          <span className="chip">No controller, preview only</span>
        )}
        <span className={`chip${out.warn ? ' warn' : ''}`}>{out.text}</span>
        {view.dropouts > 0 ? (
          <span className="chip warn" role="status">
            {view.dropouts === 1 ? '1 sound dropout' : `${view.dropouts} sound dropouts`}
          </span>
        ) : null}
      </header>

      <div className="waves">
        <ZoomWave session={session} deck={0} track={view.decks[0].track} />
        <ZoomWave session={session} deck={1} track={view.decks[1].track} />
      </div>

      <div className="middle">
        <Deck session={session} deck={0} view={view.decks[0]} />
        <Mixer session={session} />
        <Deck session={session} deck={1} view={view.decks[1]} />
      </div>

      <div className="library-soon">
        <p>Your library will live here. Until then, drop a track onto a deck or press Load.</p>
      </div>
    </div>
  )
}

function App(): React.JSX.Element {
  const [session, setSession] = useState<Session | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getSession().then(
      (s) => alive && setSession(s),
      (err: unknown) => alive && setFailed(String(err instanceof Error ? err.message : err))
    )
    return () => {
      alive = false
    }
  }, [])

  if (failed !== null) {
    return (
      <div className="app-message">
        <p>The sound engine could not start. Close the app and open it again.</p>
        <p className="detail">{failed}</p>
      </div>
    )
  }
  if (session === null) return <div className="app-message" />
  return <Screen session={session} />
}

export default App
