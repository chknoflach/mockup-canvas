import type { CanvasNote, CanvasSendState } from './types.js'

export const INITIAL_SEND_STATE: CanvasSendState = {
  available: false,
  sending: false,
  sentAt: null,
  lastError: null,
}

export interface SendButtonView {
  hidden: boolean
  disabled: boolean
  label: string
  title: string
  /** `ready`: clickable; `posting`: request in flight; `sent`: waiting for the agent. */
  mode: 'ready' | 'posting' | 'sent'
}

function isAfter(value: string | undefined, sentAt: number): boolean {
  if (!value) return false
  const time = Date.parse(value)
  return Number.isFinite(time) && time > sentAt
}

/** An open note (or a user reply on one) arrived strictly after `sentAt`; never without a `sentAt`. */
export function hasNotesNewerThan(openNotes: CanvasNote[], sentAt: string | null | undefined): boolean {
  const sent = sentAt ? Date.parse(sentAt) : NaN
  if (!Number.isFinite(sent)) return false
  return openNotes.some(
    (note) =>
      isAfter(note.createdAt, sent) ||
      (note.replies ?? []).some((reply) => reply.author === 'user' && isAfter(reply.createdAt, sent)),
  )
}

/** What the "Send to agent" toolbar button shows for the given notes and send state. */
export function describeSendButton(
  notes: CanvasNote[],
  state: CanvasSendState,
  posting: boolean,
): SendButtonView {
  const openNotes = notes.filter((note) => note.status === 'open')
  const count = openNotes.length
  const hidden = !state.available || (count === 0 && !state.sending && !state.lastError && !posting)
  if (posting) {
    return { hidden, disabled: true, label: 'Sending…', title: 'Sending open notes to agent', mode: 'posting' }
  }
  const waiting = state.sending && (count === 0 || !hasNotesNewerThan(openNotes, state.sentAt))
  if (waiting) {
    return { hidden, disabled: true, label: 'Sent', title: 'Sent to agent — waiting for updates', mode: 'sent' }
  }
  const error = state.lastError
  if (count === 0) {
    // Only reachable with an error (hidden otherwise): nothing left to retry.
    return { hidden, disabled: true, label: 'Send failed', title: error ?? '', mode: 'ready' }
  }
  return {
    hidden,
    disabled: false,
    label: `${error ? 'Retry' : 'Send'} (${count})`,
    title: error ? `Send open notes to agent — ${error}` : 'Send open notes to agent',
    mode: 'ready',
  }
}

/** The send fields a host endpoint returned (only those it set). */
function readSendFields(body: unknown): Partial<CanvasSendState> {
  if (!body || typeof body !== 'object') return {}
  const raw = body as Record<string, unknown>
  const fields: Partial<CanvasSendState> = {}
  if (typeof raw.available === 'boolean') fields.available = raw.available
  if (typeof raw.sending === 'boolean') fields.sending = raw.sending
  if (typeof raw.sentAt === 'string' || raw.sentAt === null) fields.sentAt = raw.sentAt
  if (typeof raw.lastError === 'string' || raw.lastError === null) fields.lastError = raw.lastError
  return fields
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json()
  } catch {
    return null
  }
}

/** GET the host's send state; an endpoint that does not exist turns the action off. */
async function fetchSendState(endpoint: string): Promise<Partial<CanvasSendState>> {
  try {
    const res = await fetch(endpoint, { headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (res.ok) return readSendFields(await readJson(res))
    if (res.status === 404 || res.status === 405) return { available: false }
  } catch {
    // Transient: keep the last known state.
  }
  return {}
}

/** POST a send request; a failure records why, so the user can retry. */
async function postSend(endpoint: string): Promise<Partial<CanvasSendState>> {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{}',
    })
    const body = await readJson(res)
    if (res.ok) return { lastError: null, ...readSendFields(body) }
    const error = body && typeof body === 'object' ? (body as Record<string, unknown>).error : null
    return { lastError: typeof error === 'string' && error ? error : `Send failed (${res.status})` }
  } catch {
    return { lastError: 'Could not reach the server' }
  }
}

export interface SendController {
  /** The toolbar button for the given notes (always hidden without an endpoint). */
  view(notes: CanvasNote[]): SendButtonView
  /** Merge host-pushed state. */
  set(next: Partial<CanvasSendState>): void
  /** Re-read the state from the endpoint. */
  refresh(): Promise<void>
  /** Store pending note edits, then POST; never POSTs when the notes could not be stored. */
  send(): Promise<void>
  dispose(): void
}

export const NOTES_NOT_SAVED_ERROR = 'Could not save notes before sending'

/**
 * Owns the send state. Every `set`, `refresh` and `send` starts a new epoch, and an async response
 * is applied only while its epoch is still the latest, so a slow GET or POST never overwrites a
 * newer push or read.
 */
export function createSendController(options: {
  endpoint: string | null
  /** Persist queued note edits; `false` when they did not reach the server. */
  flushNotes: () => Promise<boolean>
  onChange: () => void
}): SendController {
  const { endpoint, flushNotes, onChange } = options
  let state: CanvasSendState = { ...INITIAL_SEND_STATE }
  let posting = false
  let epoch = 0
  let disposed = false

  const apply = (patch: Partial<CanvasSendState>, started: number): void => {
    if (disposed || started !== epoch) return
    state = { ...state, ...patch }
    onChange()
  }

  return {
    view(notes) {
      return describeSendButton(notes, { ...state, available: Boolean(endpoint) && state.available }, posting)
    },

    set(next) {
      epoch += 1
      state = { ...state, ...next }
      onChange()
    },

    async refresh() {
      // A send in flight reports its own outcome.
      if (!endpoint || disposed || posting) return
      const started = ++epoch
      apply(await fetchSendState(endpoint), started)
    },

    async send() {
      if (!endpoint || disposed || posting) return
      const started = ++epoch
      posting = true
      onChange()
      let patch: Partial<CanvasSendState>
      try {
        patch = (await flushNotes()) ? await postSend(endpoint) : { lastError: NOTES_NOT_SAVED_ERROR }
      } catch {
        patch = { lastError: NOTES_NOT_SAVED_ERROR }
      }
      posting = false
      if (disposed) return
      if (started === epoch) state = { ...state, ...patch }
      onChange()
    },

    dispose() {
      disposed = true
    },
  }
}
