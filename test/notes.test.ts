// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computePopoverPosition } from '../src/note-popover'
import {
  createStateStore,
  indexToLetter,
  isPixelPinned,
  nextNoteLetter,
  normalizeState,
  noteTargetSelector,
  placeAnchoredPin,
  type PinPoint,
} from '../src/notes'
import type { CanvasNote, CanvasPersistedState, NoteStatus, Rect } from '../src/types'

function makeNote(letter: string, status: NoteStatus = 'open'): CanvasNote {
  return {
    id: `n-${letter}`,
    letter,
    pageId: 'checkout',
    mockupId: 'A.1',
    mockupTitle: 'Default',
    x: 10,
    y: 10,
    text: '',
    element: { tag: 'button', selector: 'button', rect: { x: 0, y: 0, width: 80, height: 32 } },
    status,
    createdAt: '2026-11-24T12:00:00.000Z',
  }
}

describe('note helpers', () => {
  it('converts indices to spreadsheet-style letters starting at A', () => {
    expect(indexToLetter(0)).toBe('A')
    expect(indexToLetter(1)).toBe('B')
    expect(indexToLetter(25)).toBe('Z')
    expect(indexToLetter(26)).toBe('AA')
  })

  it('picks the next unused open letter and resets to A when none are open', () => {
    expect(nextNoteLetter([])).toBe('A')
    expect(nextNoteLetter([makeNote('A')])).toBe('B')
    expect(nextNoteLetter([makeNote('A'), makeNote('C')])).toBe('B')
  })

  it('never reuses the letter of an answered pin, but frees resolved ones', () => {
    const page = [makeNote('A', 'open'), makeNote('B', 'answered'), makeNote('C', 'resolved')]
    expect(nextNoteLetter(page)).toBe('C')
    expect(nextNoteLetter([makeNote('A', 'answered')])).toBe('B')
  })

  it('keeps note replies through state normalization and drops malformed entries', () => {
    const agent = { author: 'agent', text: 'Done, tighter now', createdAt: '2026-12-01T10:00:00.000Z' }
    const state = normalizeState({
      notes: [
        { ...makeNote('A', 'answered'), replies: [agent, { author: 'bot', text: 1 }] },
        { ...makeNote('B'), replies: 'nope' },
        makeNote('C'),
      ],
      changedMockups: ['A.1', 3],
    })
    expect(state.notes[0]?.replies).toEqual([agent])
    expect(state.notes[1]).not.toHaveProperty('replies')
    expect(state.notes[2]).toEqual(makeNote('C'))
    expect(state.changedMockups).toEqual(['A.1'])
  })
})

describe('selector-anchored notes', () => {
  const frame = { frameWidth: 400, frameHeight: 300 }
  const place = (anchor: Rect | null, taken: PinPoint[] = []) => placeAnchoredPin({ anchor, ...frame, taken })
  /** The pin (≈27px round) drawn at `p` stays clear of `r`. */
  const clearOf = (p: PinPoint, r: Rect) =>
    p.x + 14 <= r.x || p.x - 14 >= r.x + r.width || p.y + 14 <= r.y || p.y - 14 >= r.y + r.height

  it('keeps click points, falls back from target to element selector, and treats missing coordinates as anchored', () => {
    const note = makeNote('A')
    expect(isPixelPinned(note)).toBe(true)
    expect(noteTargetSelector(note)).toBe('button')
    const { x: _x, y: _y, element: _el, ...bare } = note
    expect(isPixelPinned(bare)).toBe(false)
    expect(isPixelPinned({ ...note, y: Number.NaN })).toBe(false)
    expect(noteTargetSelector(bare)).toBeNull()
    expect(noteTargetSelector({ ...bare, target: '  ' })).toBeNull()
    expect(noteTargetSelector({ ...note, target: ' [data-step] ' })).toBe('[data-step]')
  })

  it('picks the first clear side (right, left, top, bottom), beside the first line of large elements', () => {
    const button = { x: 20, y: 40, width: 120, height: 36 }
    expect(place(button)).toEqual({ x: 158, y: 58 })

    const nearRightEdge = { x: 300, y: 100, width: 90, height: 30 }
    expect(place(nearRightEdge)).toEqual({ x: 282, y: 115 })

    const fullWidthHeader = { x: 0, y: 0, width: 400, height: 40 }
    expect(place(fullWidthHeader)).toEqual({ x: 18, y: 58 })

    const fullWidthFooter = { x: 0, y: 260, width: 400, height: 40 }
    expect(place(fullWidthFooter)).toEqual({ x: 18, y: 242 })

    const tallPanel = { x: 20, y: 20, width: 100, height: 250 }
    expect(place(tallPanel)).toEqual({ x: 138, y: 38 })

    for (const r of [button, nearRightEdge, fullWidthHeader, fullWidthFooter, tallPanel]) {
      expect(clearOf(place(r), r)).toBe(true)
    }
  })

  it('clamps inside the frame with a margin, even when the element fills it', () => {
    expect(place({ x: 20, y: -50, width: 60, height: 40 })).toEqual({ x: 98, y: 16 })
    expect(place({ x: 0, y: 0, width: 400, height: 300 })).toEqual({ x: 384, y: 16 })
    expect(placeAnchoredPin({ anchor: null, frameWidth: 20, frameHeight: 20, taken: [] })).toEqual({ x: 16, y: 16 })
  })

  it('steps around pins already placed on the same side, never stacking two on one spot', () => {
    const button = { x: 20, y: 40, width: 120, height: 36 }
    const first = place(button)
    const second = place(button, [first])
    const third = place(button, [first, second])
    expect([first, second, third]).toEqual([
      { x: 158, y: 58 },
      { x: 158, y: 88 },
      { x: 158, y: 28 },
    ])
    for (const p of [second, third]) expect(clearOf(p, button)).toBe(true)
  })

  it('puts pins without an element in the top-right corner, offset leftward per pin', () => {
    const taken: PinPoint[] = []
    for (let i = 0; i < 3; i += 1) taken.push(place(null, taken))
    expect(taken).toEqual([
      { x: 384, y: 16 },
      { x: 354, y: 16 },
      { x: 324, y: 16 },
    ])
  })
})

describe('computePopoverPosition', () => {
  const viewport = { width: 1280, height: 800 }
  const popover = { width: 260, height: 84 }
  const rectOf = (p: { left: number; top: number }): Rect => ({ x: p.left, y: p.top, ...popover })
  const overlaps = (a: Rect, b: Rect) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  const inView = (p: { left: number; top: number }) =>
    p.left >= 16 && p.left + popover.width <= viewport.width - 16 && p.top >= 60 && p.top + popover.height <= viewport.height - 16

  it('puts the popover right next to a small button without covering it', () => {
    const el = { x: 400, y: 300, width: 80, height: 32 }
    const pos = computePopoverPosition({ elementRect: el, pin: { x: 440, y: 316 }, popover, viewport })
    expect(overlaps(rectOf(pos), el)).toBe(false)
    expect(inView(pos)).toBe(true)
    // Below the button, centered on the pin (closest clear side).
    expect(pos).toEqual({ left: 310, top: 344 })
  })

  it('places below a wide row near the click instead of jumping past its far end', () => {
    const el = { x: 100, y: 300, width: 1000, height: 40 }
    const pos = computePopoverPosition({ elementRect: el, pin: { x: 800, y: 320 }, popover, viewport })
    expect(pos).toEqual({ left: 670, top: 352 })
  })

  it('places beside a tall sidebar near the click', () => {
    const el = { x: 0, y: 60, width: 240, height: 740 }
    const pos = computePopoverPosition({ elementRect: el, pin: { x: 120, y: 400 }, popover, viewport })
    expect(pos).toEqual({ left: 252, top: 358 })
  })

  it('avoids covering an element at the right edge of the viewport', () => {
    const el = { x: 1150, y: 300, width: 110, height: 40 }
    const pos = computePopoverPosition({ elementRect: el, pin: { x: 1200, y: 320 }, popover, viewport })
    expect(overlaps(rectOf(pos), el)).toBe(false)
    expect(inView(pos)).toBe(true)
  })

  it('keeps clear of both the element and a pin sitting just outside it', () => {
    const el = { x: 400, y: 300, width: 80, height: 32 }
    // Selector-anchored pins sit 18px past the element edge, inside the gap a popover would use.
    for (const pin of [{ x: 498, y: 316 }, { x: 382, y: 316 }, { x: 440, y: 282 }, { x: 440, y: 350 }]) {
      const pos = computePopoverPosition({ elementRect: el, pin, popover, viewport })
      const pinBox = { x: pin.x - 14, y: pin.y - 14, width: 28, height: 28 }
      expect(overlaps(rectOf(pos), el)).toBe(false)
      expect(overlaps(rectOf(pos), pinBox)).toBe(false)
      expect(inView(pos)).toBe(true)
    }
  })

  it('falls back to the clearest spot beside the pin when the element fills the view', () => {
    const el = { x: 0, y: 0, width: 1280, height: 800 }
    const pin = { x: 640, y: 400 }
    const pos = computePopoverPosition({ elementRect: el, pin, popover, viewport })
    const pinBox = { x: pin.x - 14, y: pin.y - 14, width: 28, height: 28 }
    expect(overlaps(rectOf(pos), pinBox)).toBe(false)
    expect(pos).toEqual({ left: 658, top: 358 })
  })
})

type ServerMode = 'ok' | 'down' | number

/** In-memory stand-in for the dev-server state endpoint. */
function fakeServer(initial: CanvasPersistedState) {
  const server = {
    state: structuredClone(initial),
    mode: 'ok' as ServerMode,
    /** Status forced on PUT only (GET keeps following `mode`). */
    putStatus: null as number | null,
    requests: [] as string[],
    /** Optional server-side normalization applied on PUT. */
    normalize: (s: CanvasPersistedState) => s,
  }
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    server.requests.push(method)
    if (server.mode === 'down') throw new TypeError('Failed to fetch')
    if (typeof server.mode === 'number') return new Response('', { status: server.mode })
    if (method === 'PUT' && server.putStatus !== null) return new Response('', { status: server.putStatus })
    if (method === 'PUT') {
      server.state = server.normalize(JSON.parse(String(init!.body)))
    }
    return new Response(JSON.stringify(server.state), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return server
}

describe('createStateStore', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('keeps remote sync on after a network error and reconnects on the next load/save', async () => {
    const server = fakeServer({ notes: [makeNote('A')], changedMockups: [] })
    const store = createStateStore('/state')

    server.mode = 'down'
    expect((await store.load()).notes).toEqual([])
    await store.save({ notes: [], changedMockups: ['A.1'] })

    server.mode = 'ok'
    expect((await store.load()).notes.map((n) => n.letter)).toEqual(['A'])
    await store.save({ notes: [], changedMockups: ['B.1'] })
    expect(server.state.changedMockups).toEqual(['B.1'])
  })

  it('keeps remote sync on after a 5xx response', async () => {
    const server = fakeServer({ notes: [], changedMockups: ['A.1'] })
    const store = createStateStore('/state')

    server.mode = 503
    expect((await store.load()).changedMockups).toEqual([])
    server.mode = 'ok'
    expect((await store.load()).changedMockups).toEqual(['A.1'])
  })

  it.each([404, 405])('disables remote sync cleanly when the endpoint answers %i', async (status) => {
    const server = fakeServer({ notes: [makeNote('A')], changedMockups: [] })
    const store = createStateStore('/state')

    server.mode = status
    await store.save({ notes: [], changedMockups: ['A.2'] })
    const before = server.requests.length

    server.mode = 'ok'
    expect(await store.load()).toEqual({ notes: [], changedMockups: ['A.2'] })
    await store.save({ notes: [], changedMockups: ['B.1'] })
    expect(server.requests.length).toBe(before)
    expect(server.state.notes).toHaveLength(1)
  })

  it('mutate() applies updates to the latest server state so concurrent agent edits survive', async () => {
    const server = fakeServer({ notes: [makeNote('A')], changedMockups: [] })
    const store = createStateStore('/state')
    await store.load()

    // Agent resolves note A and marks A.2 changed directly on disk after the tab loaded.
    server.state = {
      notes: [{ ...makeNote('A', 'resolved'), resolvedAt: '2026-11-29T10:00:00.000Z' }],
      changedMockups: ['A.2'],
    }

    // Two rapid user writes are serialized; neither clobbers the agent's edits nor each other.
    const [first, second] = await Promise.all([
      store.mutate((s) => ({ ...s, notes: [...s.notes, makeNote('B')] })),
      store.mutate((s) => ({ ...s, notes: [...s.notes, makeNote('C')] })),
    ])

    expect(first.notes.map((n) => n.letter)).toEqual(['A', 'B'])
    expect(second.notes.map((n) => `${n.letter}:${n.status}`)).toEqual(['A:resolved', 'B:open', 'C:open'])
    expect(server.state.changedMockups).toEqual(['A.2'])
    expect(server.state.notes.map((n) => n.letter)).toEqual(['A', 'B', 'C'])
  })

  it('mutate() adopts the state returned by the server on PUT', async () => {
    const server = fakeServer({ notes: [], changedMockups: [] })
    server.normalize = (s) => ({ ...s, changedMockups: s.changedMockups.filter((id) => id !== 'gone') })
    const store = createStateStore('/state')

    const saved = await store.mutate((s) => ({ ...s, changedMockups: ['A.1', 'gone'] }))
    expect(saved.changedMockups).toEqual(['A.1'])
  })

  it('mutate() falls back to local state while the server is unreachable', async () => {
    const server = fakeServer({ notes: [], changedMockups: [] })
    const store = createStateStore('/state')
    await store.save({ notes: [makeNote('A')], changedMockups: [] })

    server.mode = 'down'
    const saved = await store.mutate((s) => ({ ...s, notes: [...s.notes, makeNote('B')] }))
    expect(saved.notes.map((n) => n.letter)).toEqual(['A', 'B'])
    expect(server.requests.filter((m) => m === 'GET').length).toBeGreaterThan(0)
  })

  it('mutate() never PUTs stale local state when the GET fails, and load() flushes the edit later', async () => {
    const server = fakeServer({ notes: [makeNote('A')], changedMockups: [] })
    const store = createStateStore('/state')
    await store.load()

    server.mode = 503
    const before = server.requests.length
    const optimistic = await store.mutate((s) => ({ ...s, notes: [...s.notes, makeNote('B')] }))
    expect(optimistic.notes.map((n) => n.letter)).toEqual(['A', 'B'])
    expect(server.requests.slice(before)).toEqual(['GET'])

    // Still offline: the next poll keeps showing the queued edit.
    expect((await store.load()).notes.map((n) => n.letter)).toEqual(['A', 'B'])
    expect(server.requests.slice(before)).not.toContain('PUT')

    // Meanwhile an agent edits the server state; once it recovers, the edit lands on top of it.
    server.state = { notes: [{ ...makeNote('A', 'resolved') }], changedMockups: ['A.2'] }
    server.mode = 'ok'
    const recovered = await store.load()
    expect(recovered.notes.map((n) => `${n.letter}:${n.status}`)).toEqual(['A:resolved', 'B:open'])
    expect(server.state.notes.map((n) => `${n.letter}:${n.status}`)).toEqual(['A:resolved', 'B:open'])
    expect(server.state.changedMockups).toEqual(['A.2'])

    // Flushed once: later polls only read.
    const settled = server.requests.length
    await store.load()
    expect(server.requests.slice(settled)).toEqual(['GET'])
  })

  it('a failed PUT keeps the edit queued across load() and flushes it once the server accepts writes', async () => {
    const server = fakeServer({ notes: [makeNote('A')], changedMockups: [] })
    const store = createStateStore('/state')
    await store.load()

    server.putStatus = 503
    await store.mutate((s) => ({ ...s, notes: [...s.notes, makeNote('B')] }))
    expect(server.state.notes.map((n) => n.letter)).toEqual(['A'])
    expect((await store.load()).notes.map((n) => n.letter)).toEqual(['A', 'B'])
    expect(server.state.notes.map((n) => n.letter)).toEqual(['A'])

    server.putStatus = null
    expect((await store.load()).notes.map((n) => n.letter)).toEqual(['A', 'B'])
    expect(server.state.notes.map((n) => n.letter)).toEqual(['A', 'B'])

    const settled = server.requests.length
    await store.load()
    expect(server.requests.slice(settled)).toEqual(['GET'])
  })
})
