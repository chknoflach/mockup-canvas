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

/** An open note (or a user reply on one) arrived after the last send, or nothing was sent yet. */
export function hasNotesNewerThan(openNotes: CanvasNote[], sentAt: string | null | undefined): boolean {
  const sent = sentAt ? Date.parse(sentAt) : NaN
  if (!Number.isFinite(sent)) return true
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

/** Read the send fields a host endpoint returned, keeping `current` for any it left out. */
export function mergeSendState(current: CanvasSendState, body: unknown): CanvasSendState {
  if (!body || typeof body !== 'object') return current
  const raw = body as Record<string, unknown>
  const next = { ...current }
  if (typeof raw.available === 'boolean') next.available = raw.available
  if (typeof raw.sending === 'boolean') next.sending = raw.sending
  if (typeof raw.sentAt === 'string' || raw.sentAt === null) next.sentAt = raw.sentAt
  if (typeof raw.lastError === 'string' || raw.lastError === null) next.lastError = raw.lastError
  return next
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json()
  } catch {
    return null
  }
}

/** GET the host's send state; an endpoint that does not exist turns the action off. */
export async function fetchSendState(endpoint: string, current: CanvasSendState): Promise<CanvasSendState> {
  try {
    const res = await fetch(endpoint, { headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (res.ok) return mergeSendState(current, await readJson(res))
    if (res.status === 404 || res.status === 405) return { ...current, available: false }
  } catch {
    // Transient: keep the last known state.
  }
  return current
}

/** POST a send request; a failure keeps the state and records why, so the user can retry. */
export async function postSend(endpoint: string, current: CanvasSendState): Promise<CanvasSendState> {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{}',
    })
    const body = await readJson(res)
    if (res.ok) return mergeSendState(current, body)
    const error = body && typeof body === 'object' ? (body as Record<string, unknown>).error : null
    return { ...current, lastError: typeof error === 'string' && error ? error : `Send failed (${res.status})` }
  } catch {
    return { ...current, lastError: 'Could not reach the server' }
  }
}
