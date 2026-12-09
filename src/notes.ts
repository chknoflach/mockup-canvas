import type { CanvasNote, CanvasPersistedState, NoteElementInfo, NoteReply, Rect } from './types.js'

/** Notes that show a pin on the canvas and hold their letter: waiting on the agent or on the user. */
export function isVisibleNote(note: CanvasNote): boolean {
  return note.status === 'open' || note.status === 'answered'
}

/** Convert a 0-based index to spreadsheet-style letters: 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function indexToLetter(index: number): string {
  let n = Math.max(0, Math.floor(index))
  let out = ''
  do {
    out = String.fromCharCode(65 + (n % 26)) + out
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return out
}

/** Pick the next letter not used by a visible note among `notesOnPage` (starts at "A"). */
export function nextNoteLetter(notesOnPage: CanvasNote[]): string {
  const used = new Set(notesOnPage.filter(isVisibleNote).map((n) => n.letter))
  let idx = 0
  while (used.has(indexToLetter(idx))) {
    idx += 1
  }
  return indexToLetter(idx)
}

/** A pin centre in mockup-local CSS pixels. */
export interface PinPoint {
  x: number
  y: number
}

/** Whether the note keeps its recorded click point (both `x` and `y` are finite numbers). */
export function isPixelPinned(note: CanvasNote): note is CanvasNote & PinPoint {
  return Number.isFinite(note.x) && Number.isFinite(note.y)
}

/** The selector naming the element a note is about, or null for a screen-wide note. */
export function noteTargetSelector(note: CanvasNote): string | null {
  const selector = (note.target ?? note.element?.selector)?.trim()
  return selector || null
}

/** Distance from the element's edge to a pin's centre (clears the pin's radius with a small gap). */
const PIN_GAP = 18
/** Closest a pin centre comes to the frame edge, so the whole pin stays visible. */
const PIN_MARGIN = 16
/** Pin centres closer than this on both axes would overlap. */
const PIN_SPACING = 30

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Place a selector-anchored pin in clear space beside its element: the first side (right, left,
 * top, bottom) with room inside the frame, near the element's start corner. Without an element
 * (no selector or no visible match) the pin sits in the frame's top-right corner. Pins already in
 * `taken` are stepped around along that side so no two stack on one spot.
 */
export function placeAnchoredPin(input: {
  anchor: Rect | null
  frameWidth: number
  frameHeight: number
  taken: readonly PinPoint[]
}): PinPoint {
  const { anchor, frameWidth: w, frameHeight: h, taken } = input
  const inFrame = (x: number, y: number): PinPoint => ({
    x: Math.round(clamp(x, PIN_MARGIN, w - PIN_MARGIN)),
    y: Math.round(clamp(y, PIN_MARGIN, h - PIN_MARGIN)),
  })

  let base: PinPoint
  let axis: 'x' | 'y'
  if (!anchor) {
    base = inFrame(w - PIN_MARGIN, PIN_MARGIN)
    axis = 'x'
  } else {
    // Centred on small elements, beside the first line of large ones.
    const alongX = anchor.x + Math.min(anchor.width / 2, PIN_GAP)
    const alongY = anchor.y + Math.min(anchor.height / 2, PIN_GAP)
    const right = anchor.x + anchor.width + PIN_GAP
    const left = anchor.x - PIN_GAP
    const top = anchor.y - PIN_GAP
    const bottom = anchor.y + anchor.height + PIN_GAP
    const sides: Array<{ fits: boolean; x: number; y: number; axis: 'x' | 'y' }> = [
      { fits: right <= w - PIN_MARGIN, x: right, y: alongY, axis: 'y' },
      { fits: left >= PIN_MARGIN, x: left, y: alongY, axis: 'y' },
      { fits: top >= PIN_MARGIN, x: alongX, y: top, axis: 'x' },
      { fits: bottom <= h - PIN_MARGIN, x: alongX, y: bottom, axis: 'x' },
    ]
    // The element fills the frame: its own top-right corner is the clearest spot left.
    const side = sides.find((s) => s.fits) ?? {
      x: anchor.x + anchor.width - PIN_MARGIN,
      y: anchor.y + PIN_MARGIN,
      axis: 'x' as const,
    }
    base = inFrame(side.x, side.y)
    axis = side.axis
  }

  const isFree = (p: PinPoint) =>
    taken.every((t) => Math.abs(t.x - p.x) >= PIN_SPACING || Math.abs(t.y - p.y) >= PIN_SPACING)
  const steps = Math.ceil((axis === 'x' ? w : h) / PIN_SPACING)
  for (let i = 0; i <= steps; i += 1) {
    for (const dir of i === 0 ? [0] : [1, -1]) {
      const shift = dir * i * PIN_SPACING
      const p = axis === 'x' ? inFrame(base.x + shift, base.y) : inFrame(base.x, base.y + shift)
      if (isFree(p)) return p
    }
  }
  return base
}

/** Build a compact, human- and agent-readable CSS selector path for an element. */
export function describeElementSelector(el: Element): string {
  const parts: string[] = []
  let cur: Element | null = el
  let depth = 0

  while (cur && depth < 5) {
    const tag = cur.tagName.toLowerCase()
    if (tag === 'html' || tag === 'body') break

    const testId = cur.getAttribute('data-testid')
    if (testId) {
      parts.unshift(`${tag}[data-testid="${testId}"]`)
      break
    }

    if (cur.id) {
      parts.unshift(`${tag}#${cur.id}`)
      break
    }

    // Prefer a semantic data-* attribute if present (e.g. data-inc, data-submit).
    const dataAttr = Array.from(cur.attributes).find(
      (a) => a.name.startsWith('data-') && !a.name.startsWith('data-mc-'),
    )
    if (dataAttr) {
      parts.unshift(
        dataAttr.value ? `${tag}[${dataAttr.name}="${dataAttr.value}"]` : `${tag}[${dataAttr.name}]`,
      )
      depth += 1
      cur = cur.parentElement
      continue
    }

    const classes = Array.from(cur.classList)
      .filter((c) => !c.startsWith('mc-'))
      .slice(0, 2)
    let segment = classes.length > 0 ? `${tag}.${classes.join('.')}` : tag

    if (cur.parentElement) {
      const sameTagSiblings = Array.from(cur.parentElement.children).filter(
        (child) => child.tagName === cur!.tagName,
      )
      if (sameTagSiblings.length > 1) {
        const index = sameTagSiblings.indexOf(cur) + 1
        segment += `:nth-of-type(${index})`
      }
    }

    parts.unshift(segment)
    depth += 1
    cur = cur.parentElement
  }

  return parts.join(' > ') || el.tagName.toLowerCase()
}

function getAccessibleLabel(el: Element): string | undefined {
  const aria = el.getAttribute('aria-label')?.trim()
  if (aria) return aria
  const placeholder = el.getAttribute('placeholder')?.trim()
  if (placeholder) return placeholder
  const title = el.getAttribute('title')?.trim()
  if (title) return title
  const name = el.getAttribute('name')?.trim()
  if (name) return name
  return undefined
}

function getTrimmedText(el: Element): string | undefined {
  const raw = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  if (!raw) return undefined
  return raw.length > 80 ? `${raw.slice(0, 77)}...` : raw
}

export interface InspectedTarget {
  element: NoteElementInfo
  localX: number
  localY: number
}

/**
 * Inspect the deepest element inside a mockup frame at viewport coordinates (clientX, clientY).
 * Works for same-origin iframes and direct DOM renderers without mutating the mockup.
 */
export function inspectMockupElement(options: {
  frameEl: HTMLElement
  iframe?: HTMLIFrameElement
  contentHost?: HTMLElement
  clientX: number
  clientY: number
  scale: number
}): InspectedTarget | null {
  const { frameEl, iframe, contentHost, clientX, clientY, scale } = options
  const frameRect = frameEl.getBoundingClientRect()
  if (frameRect.width <= 0 || frameRect.height <= 0 || scale <= 0) return null

  const localX = (clientX - frameRect.left) / scale
  const localY = (clientY - frameRect.top) / scale
  if (localX < 0 || localY < 0 || localX > frameRect.width / scale || localY > frameRect.height / scale) {
    return null
  }

  if (iframe) {
    try {
      const doc = iframe.contentDocument
      if (!doc || typeof doc.elementFromPoint !== 'function') return null
      const hit = doc.elementFromPoint(localX, localY)
      if (!hit || hit === doc.documentElement) return null
      const r = hit.getBoundingClientRect()
      const rect: Rect = {
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      }
      return {
        localX: Math.round(localX),
        localY: Math.round(localY),
        element: {
          tag: hit.tagName.toLowerCase(),
          selector: describeElementSelector(hit),
          text: getTrimmedText(hit),
          ariaLabel: getAccessibleLabel(hit),
          rect,
        },
      }
    } catch {
      // Cross-origin iframe fallback: target the click point itself.
      return {
        localX: Math.round(localX),
        localY: Math.round(localY),
        element: {
          tag: 'iframe',
          selector: 'iframe',
          rect: { x: Math.round(localX) - 16, y: Math.round(localY) - 16, width: 32, height: 32 },
        },
      }
    }
  }

  if (contentHost && typeof document.elementsFromPoint === 'function') {
    const stack = document.elementsFromPoint(clientX, clientY)
    const hit = stack.find((el) => el !== contentHost && contentHost.contains(el))
    if (!hit) return null
    const r = hit.getBoundingClientRect()
    const rect: Rect = {
      x: Math.round((r.left - frameRect.left) / scale),
      y: Math.round((r.top - frameRect.top) / scale),
      width: Math.round(r.width / scale),
      height: Math.round(r.height / scale),
    }
    return {
      localX: Math.round(localX),
      localY: Math.round(localY),
      element: {
        tag: hit.tagName.toLowerCase(),
        selector: describeElementSelector(hit),
        text: getTrimmedText(hit),
        ariaLabel: getAccessibleLabel(hit),
        rect,
      },
    }
  }

  return null
}

const LOCAL_STATE_KEY = 'mockup-canvas:state'

function isNoteReply(raw: unknown): raw is NoteReply {
  if (!raw || typeof raw !== 'object') return false
  const rec = raw as Record<string, unknown>
  return (
    (rec.author === 'agent' || rec.author === 'user') &&
    typeof rec.text === 'string' &&
    typeof rec.createdAt === 'string'
  )
}

/** Keep a note as stored, dropping only malformed reply entries (and `replies` when not a list). */
function normalizeNote(note: CanvasNote): CanvasNote {
  if (note.replies === undefined) return note
  const { replies, ...rest } = note
  return Array.isArray(replies) ? { ...rest, replies: replies.filter(isNoteReply) } : rest
}

/** Coerce any parsed JSON into a state snapshot (shared by the browser store and the dev server). */
export function normalizeState(raw: unknown): CanvasPersistedState {
  if (!raw || typeof raw !== 'object') {
    return { notes: [], changedMockups: [] }
  }
  const rec = raw as Record<string, unknown>
  const notes = Array.isArray(rec.notes)
    ? (rec.notes as unknown[])
        .filter((n): n is CanvasNote => Boolean(n) && typeof n === 'object')
        .map(normalizeNote)
    : []
  const changedMockups = Array.isArray(rec.changedMockups)
    ? rec.changedMockups.filter((v): v is string => typeof v === 'string')
    : []
  return { notes, changedMockups }
}

export interface StateStore {
  /**
   * Read the latest state (server first, falling back to the local cache on transient failure).
   * Queued offline edits are flushed onto the fresh server state first, so a poll never wipes them.
   */
  load(): Promise<CanvasPersistedState>
  /** Persist a full state snapshot; resolves with the state the server stored (or the input). */
  save(state: CanvasPersistedState): Promise<CanvasPersistedState>
  /**
   * Serialized read-modify-write: applies `updater` locally at once, then replays it onto the latest
   * server state so concurrent writers (other tabs, agents editing the state file) are never
   * overwritten. While the server is unreachable the edit stays queued and is flushed by a later
   * `mutate()` or `load()`; stale local state is never PUT.
   */
  mutate(updater: (current: CanvasPersistedState) => CanvasPersistedState): Promise<CanvasPersistedState>
  /**
   * Wait for every queued edit to reach the server. Resolves `true` once none is left pending,
   * `false` when an edit could not be stored (server unreachable, or remote sync turned off).
   */
  flush(): Promise<boolean>
}

function isStateShape(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false
  const rec = raw as Record<string, unknown>
  return Array.isArray(rec.notes) || Array.isArray(rec.changedMockups)
}

export function createStateStore(endpoint: string | false, storageKey = LOCAL_STATE_KEY): StateStore {
  // Disabled only when the server says the endpoint does not exist; transient failures
  // (network errors, 5xx, a restarting dev server) keep remote sync on so it reconnects.
  let useRemote = Boolean(endpoint)
  let queue: Promise<unknown> = Promise.resolve()
  // Edits not yet stored on the server, replayed onto fresh server state on the next flush.
  let pendingUpdaters: Array<(state: CanvasPersistedState) => CanvasPersistedState> = []

  const readLocal = (): CanvasPersistedState => {
    try {
      const raw = window.localStorage.getItem(storageKey)
      return raw ? normalizeState(JSON.parse(raw)) : { notes: [], changedMockups: [] }
    } catch {
      return { notes: [], changedMockups: [] }
    }
  }

  const writeLocal = (state: CanvasPersistedState): void => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state))
    } catch {
      // Ignore storage errors.
    }
  }

  const remoteEnabled = (): boolean => useRemote && Boolean(endpoint) && typeof fetch === 'function'

  const noteStatus = (status: number): void => {
    if (status === 404 || status === 405) {
      useRemote = false
    }
  }

  /** Latest server state, or null when remote is off or the request failed. */
  const fetchRemote = async (): Promise<CanvasPersistedState | null> => {
    if (!remoteEnabled()) return null
    try {
      const res = await fetch(endpoint as string, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      })
      if (res.ok) {
        const parsed = normalizeState(await res.json())
        writeLocal(parsed)
        return parsed
      }
      noteStatus(res.status)
    } catch {
      // Transient: keep remote sync enabled.
    }
    return null
  }

  /** PUT `state`; `ok` is false on a transient failure (5xx, network error) so callers can retry. */
  const putRemote = async (state: CanvasPersistedState): Promise<{ ok: boolean; state: CanvasPersistedState }> => {
    try {
      const res = await fetch(endpoint as string, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state, null, 2),
      })
      if (res.ok) {
        let body: unknown = null
        try {
          body = await res.json()
        } catch {
          // No JSON body: the request state is what was stored.
        }
        const stored = isStateShape(body) ? normalizeState(body) : state
        writeLocal(stored)
        return { ok: true, state: stored }
      }
      noteStatus(res.status)
    } catch {
      // Transient: keep remote sync enabled.
    }
    return { ok: false, state }
  }

  const writeState = async (state: CanvasPersistedState): Promise<CanvasPersistedState> => {
    writeLocal(state)
    if (!remoteEnabled()) return state
    return (await putRemote(state)).state
  }

  /**
   * Replay queued updaters onto the latest server state and PUT the result. Never PUTs when the
   * GET failed (the local cache may be stale); updaters stay queued until a PUT succeeds or remote
   * sync turns off. Resolves with the state the UI should show.
   */
  const flushPending = async (): Promise<CanvasPersistedState> => {
    const latest = await fetchRemote()
    if (!latest) {
      if (!remoteEnabled()) pendingUpdaters = []
      return readLocal()
    }
    const batch = pendingUpdaters
    const next = batch.reduce((state, updater) => updater(state), latest)
    writeLocal(next)
    const result = await putRemote(next)
    if (result.ok || !remoteEnabled()) pendingUpdaters = pendingUpdaters.slice(batch.length)
    return result.state
  }

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task, task)
    queue = result.catch(() => undefined)
    return result
  }

  return {
    load(): Promise<CanvasPersistedState> {
      return enqueue(async () => {
        if (pendingUpdaters.length > 0 && remoteEnabled()) return flushPending()
        return (await fetchRemote()) ?? readLocal()
      })
    },

    save(state: CanvasPersistedState): Promise<CanvasPersistedState> {
      return enqueue(() => writeState(state))
    },

    mutate(updater): Promise<CanvasPersistedState> {
      return enqueue(async () => {
        const optimistic = updater(readLocal())
        writeLocal(optimistic)
        if (!remoteEnabled()) return optimistic
        pendingUpdaters.push(updater)
        return flushPending()
      })
    },

    flush(): Promise<boolean> {
      return enqueue(async () => {
        if (pendingUpdaters.length === 0) return true
        await flushPending()
        return pendingUpdaters.length === 0 && remoteEnabled()
      })
    },
  }
}
