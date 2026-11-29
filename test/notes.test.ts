// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStateStore, indexToLetter, nextNoteLetter } from '../src/notes'
import type { CanvasNote, CanvasPersistedState } from '../src/types'

function makeNote(letter: string, status: 'open' | 'resolved' = 'open'): CanvasNote {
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
