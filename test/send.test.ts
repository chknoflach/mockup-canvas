// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountMockupCanvas } from '../src/canvas'
import { describeSendButton, hasNotesNewerThan } from '../src/send'
import type { CanvasNote, CanvasPage, CanvasSendState } from '../src/types'

const PAGES: CanvasPage[] = [
  {
    id: 'checkout',
    title: 'Checkout flow',
    groups: [{ title: 'Order', items: [{ id: 'A.1', title: 'Default', width: 400, height: 300, src: '?s=a' }] }],
  },
]

const SEND = '/__gallery/send'

function note(letter: string, extra: Partial<CanvasNote> = {}): CanvasNote {
  return {
    id: `note-${letter}`,
    letter,
    pageId: 'checkout',
    mockupId: 'A.1',
    mockupTitle: 'Default',
    x: 10,
    y: 10,
    text: `Note ${letter}`,
    status: 'open',
    createdAt: '2026-12-01T09:00:00.000Z',
    ...extra,
  }
}

const ready: CanvasSendState = { available: true, sending: false, sentAt: null, lastError: null }

describe('describeSendButton', () => {
  it('hides without availability or open notes', () => {
    expect(describeSendButton([note('A')], { ...ready, available: false }, false).hidden).toBe(true)
    expect(describeSendButton([note('A', { status: 'answered' })], ready, false).hidden).toBe(true)
    expect(describeSendButton([], ready, false).hidden).toBe(true)
  })

  it('counts only open notes', () => {
    const view = describeSendButton([note('A'), note('B'), note('C', { status: 'resolved' })], ready, false)
    expect(view).toMatchObject({ hidden: false, disabled: false, label: 'Send (2)', mode: 'ready' })
  })

  it('stays "Sent" while sending until a newer note or user reply arrives', () => {
    const sent = { ...ready, sending: true, sentAt: '2026-12-01T10:00:00.000Z' }
    expect(describeSendButton([note('A')], sent, false)).toMatchObject({ label: 'Sent', disabled: true })
    expect(describeSendButton([], sent, false)).toMatchObject({ hidden: false, label: 'Sent' })

    const later = note('B', { createdAt: '2026-12-01T10:00:01.000Z' })
    expect(describeSendButton([note('A'), later], sent, false)).toMatchObject({ label: 'Send (2)', disabled: false })

    const replied = note('A', {
      replies: [
        { author: 'agent', text: 'Done?', createdAt: '2026-12-01T10:05:00.000Z' },
        { author: 'user', text: 'Not yet', createdAt: '2026-12-01T10:06:00.000Z' },
      ],
    })
    expect(hasNotesNewerThan([replied], sent.sentAt)).toBe(true)
    // Equal timestamps are not newer; agent replies never count.
    expect(hasNotesNewerThan([note('A', { createdAt: sent.sentAt })], sent.sentAt)).toBe(false)
    expect(
      hasNotesNewerThan(
        [note('A', { replies: [{ author: 'agent', text: 'x', createdAt: '2026-12-02T00:00:00.000Z' }] })],
        sent.sentAt,
      ),
    ).toBe(false)
  })

  it('offers a retry with the error in the tooltip', () => {
    const view = describeSendButton([note('A')], { ...ready, lastError: 'Agent offline' }, false)
    expect(view).toMatchObject({ label: 'Retry (1)', disabled: false })
    expect(view.title).toContain('Agent offline')
  })

  it('shows "Sending…" disabled while the request is in flight', () => {
    expect(describeSendButton([note('A')], ready, true)).toMatchObject({ label: 'Sending…', disabled: true })
  })
})

describe('Send to agent toolbar action', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>'
    window.history.replaceState(null, '', '/')
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function mount(notes: CanvasNote[], respond: (init?: RequestInit) => Response | Promise<Response>) {
    window.localStorage.setItem('mockup-canvas:state', JSON.stringify({ notes, changedMockups: [] }))
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url !== SEND) throw new Error(`unexpected fetch ${url}`)
      return respond(init)
    })
    vi.stubGlobal('fetch', fetchMock)
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false, sendEndpoint: SEND })
    await vi.waitFor(() => expect(handle.getNotes()).toHaveLength(notes.length))
    const group = container.querySelector<HTMLElement>('.mc-send-group')!
    const btn = container.querySelector<HTMLButtonElement>('.mc-send-btn')!
    const label = () => btn.querySelector('.mc-send-label')!.textContent
    return { container, handle, group, btn, label, fetchMock }
  }

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

  it('stays hidden when the host reports it unavailable or there are no open notes', async () => {
    const unavailable = await mount([note('A')], () => json({ ...ready, available: false }))
    await vi.waitFor(() => expect(unavailable.fetchMock).toHaveBeenCalled())
    expect(unavailable.group.hidden).toBe(true)
    unavailable.handle.destroy()

    const empty = await mount([note('A', { status: 'answered' })], () => json(ready))
    await vi.waitFor(() => expect(empty.fetchMock).toHaveBeenCalled())
    expect(empty.group.hidden).toBe(true)
    empty.handle.destroy()
  })

  it('stays hidden without a sendEndpoint', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
    expect(container.querySelector<HTMLElement>('.mc-send-group')!.hidden).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
    handle.destroy()
  })

  it('shows "Send (N)", POSTs on click, and turns "Sent" until a newer note arrives', async () => {
    let sendState: CanvasSendState = { ...ready }
    const { handle, group, btn, label, fetchMock } = await mount([note('A'), note('B')], (init) => {
      if (init?.method === 'POST') {
        expect(init.body).toBe('{}')
        sendState = { available: true, sending: true, sentAt: '2026-12-01T10:00:00.000Z', lastError: null }
      }
      return json(sendState)
    })
    await vi.waitFor(() => expect(group.hidden).toBe(false))
    expect(label()).toBe('Send (2)')
    expect(btn.disabled).toBe(false)
    expect(btn.querySelector('svg')?.getAttribute('width')).toBe('14')

    btn.click()
    expect(label()).toBe('Sending…')
    expect(btn.disabled).toBe(true)

    await vi.waitFor(() => expect(label()).toBe('Sent'))
    expect(btn.disabled).toBe(true)
    expect(btn.title).toBe('Sent to agent — waiting for updates')
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true)

    // The reviewer drops another note after the send: the action is back.
    handle.setNoteMode(true)
    const shield = document.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-static-shield')!
    shield.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 50, clientY: 60, bubbles: true }))
    document.querySelector<HTMLTextAreaElement>('.mc-note-input')!.value = 'One more'
    document.querySelector<HTMLButtonElement>('.mc-note-submit')!.click()

    await vi.waitFor(() => expect(label()).toBe('Send (3)'))
    expect(btn.disabled).toBe(false)
    handle.destroy()
  })

  it('shows a retry with the server error when the send fails', async () => {
    const { handle, btn, label } = await mount([note('A')], (init) =>
      init?.method === 'POST' ? json({ error: 'Agent offline' }, 503) : json(ready),
    )
    await vi.waitFor(() => expect(label()).toBe('Send (1)'))
    btn.click()
    await vi.waitFor(() => expect(label()).toBe('Retry (1)'))
    expect(btn.disabled).toBe(false)
    expect(btn.title).toContain('Agent offline')
    handle.destroy()
  })

  it('setSendState() updates visibility and label', async () => {
    const { handle, group, label } = await mount([note('A')], () => json({ ...ready, available: false }))
    await vi.waitFor(() => expect(group.hidden).toBe(true))

    handle.setSendState({ available: true })
    expect(group.hidden).toBe(false)
    expect(label()).toBe('Send (1)')

    handle.setSendState({ sending: true, sentAt: '2026-12-01T10:00:00.000Z' })
    expect(label()).toBe('Sent')

    handle.setSendState({ sending: false })
    expect(label()).toBe('Send (1)')

    handle.setSendState({ available: false })
    expect(group.hidden).toBe(true)
    handle.destroy()
  })

  it('refreshSendState() re-reads the host state', async () => {
    let sendState: CanvasSendState = { ...ready }
    const { handle, label } = await mount([note('A')], () => json(sendState))
    await vi.waitFor(() => expect(label()).toBe('Send (1)'))
    sendState = { ...ready, sending: true, sentAt: '2026-12-01T10:00:00.000Z' }
    await handle.refreshSendState()
    expect(label()).toBe('Sent')
    handle.destroy()
  })
})
