/**
 * Connection to one MIDI controller, found by part of its name.
 * Survives the controller being unplugged and plugged back in.
 */
export class MidiLink {
  private input: MIDIInput | null = null
  private output: MIDIOutput | null = null
  private readonly messageListeners = new Set<(msg: Uint8Array) => void>()
  private readonly connectionListeners = new Set<(connected: boolean) => void>()
  private wasConnected = false

  private constructor(
    private readonly access: MIDIAccess,
    private readonly needle: string
  ) {}

  /** Resolves even if the controller is absent; it attaches when it appears. */
  static async open(nameContains: string): Promise<MidiLink> {
    const access = await navigator.requestMIDIAccess({ sysex: false })
    const link = new MidiLink(access, nameContains.toLowerCase())
    access.onstatechange = (): void => link.attach()
    link.attach()
    return link
  }

  get connected(): boolean {
    return this.wasConnected
  }

  private find<T extends MIDIPort>(ports: Iterable<T>): T | null {
    for (const p of ports) {
      if (p.state === 'connected' && (p.name ?? '').toLowerCase().includes(this.needle)) return p
    }
    return null
  }

  private attach(): void {
    const input = this.find(this.access.inputs.values())
    const output = this.find(this.access.outputs.values())
    if (input !== this.input) {
      if (this.input !== null) this.input.onmidimessage = null
      this.input = input
      if (input !== null) {
        input.onmidimessage = (ev): void => {
          if (ev.data === null) return
          for (const cb of this.messageListeners) cb(ev.data)
        }
      }
    }
    this.output = output
    // Connected means both directions: lights sent before the output exists would be lost.
    const now = input !== null && output !== null
    if (now !== this.wasConnected) {
      this.wasConnected = now
      for (const cb of this.connectionListeners) cb(now)
    }
  }

  onMessage(cb: (msg: Uint8Array) => void): void {
    this.messageListeners.add(cb)
  }

  /** Fires on unplug and replug. */
  onConnection(cb: (connected: boolean) => void): void {
    this.connectionListeners.add(cb)
  }

  /** Does nothing while the controller is disconnected. */
  send(bytes: number[]): void {
    try {
      this.output?.send(bytes)
    } catch {
      // The port vanished between the check and the send: the statechange event follows.
    }
  }
}
