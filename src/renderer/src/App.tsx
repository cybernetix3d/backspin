import { useEffect, useState, useSyncExternalStore } from 'react'
import { BrowseBox } from './BrowseBox'
import { HelpButton } from './Help'
import { OutputMenu } from './OutputMenu'
import { PanelMenu } from './PanelMenu'
import { QuantizeButton } from './QuantizeButton'
import { AutoGainButton } from './AutoGainButton'
import { AutoMixChip } from './AutoMixSwitch'
import { RecordButton } from './RecordButton'
import { getSession, NOTICES, type Session } from './session'
import { Stage } from './Stage'
import { ViewSwitch } from './ViewSwitch'
import { PadEditorButton } from './PadEditor'

function outputLabel(session: Session): { text: string; warn: boolean } {
  const { output, outputKnown, controllerSeen } = session.view
  if (!outputKnown) return { text: 'Starting sound', warn: false }
  if (output === null)
    return { text: controllerSeen ? 'Waiting for the controller' : NOTICES.noSound, warn: true }
  const ms = `${output.latencyMs.toFixed(1)} ms`
  if (output.controller && output.exclusive) return { text: `Direct audio, ${ms}`, warn: false }
  if (output.controller) return { text: `Shared audio, ${ms}`, warn: output.kind === 'native' }
  if (output.deviceName === '' || output.deviceName === 'Default output')
    return { text: 'Computer speakers', warn: false }
  return { text: output.deviceName, warn: false }
}

function LibraryActivity({ session }: { session: Session }): React.JSX.Element | null {
  const { scanning, waiting } = useSyncExternalStore(
    session.library.subscribe,
    session.library.getView
  )
  if (waiting > 0)
    return <span className="chip">{`Analysing, ${waiting.toLocaleString()} to go`}</span>
  return scanning ? <span className="chip">Checking your folders</span> : null
}

function Screen({ session }: { session: Session }): React.JSX.Element {
  const view = useSyncExternalStore(session.subscribe, session.getView)
  const { mode } = useSyncExternalStore(session.layout.subscribe, session.layout.getView)
  const out = outputLabel(session)
  const lost = view.controllerSeen && !view.controllerConnected

  return (
    <div className="app">
      <header className="bar">
        <ViewSwitch session={session} />
        <PadEditorButton session={session} />
        <span className="spacer" />
        <AutoMixChip session={session} />
        <LibraryActivity session={session} />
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
          <span className="chip" title="Play with the keyboard and mouse, or connect a DDJ-FLX4">
            Laptop mode
          </span>
        )}
        <OutputMenu session={session} text={out.text} warn={out.warn} />
        {view.dropouts > 0 ? (
          <span className="chip warn" role="status">
            {view.dropouts === 1 ? '1 sound dropout' : `${view.dropouts} sound dropouts`}
          </span>
        ) : null}
        <QuantizeButton session={session} />
        <AutoGainButton session={session} />
        {mode === 'full' ? <PanelMenu session={session} /> : null}
        <RecordButton session={session} />
        <HelpButton />
      </header>

      <Stage session={session} />
      <BrowseBox session={session} />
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
