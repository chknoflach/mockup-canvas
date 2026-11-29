// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountMockupCanvas } from '../src/canvas'
import { GROUP_HEADER_GAP, GROUP_HEADER_HEIGHT } from '../src/layout'
import type { CanvasNote, CanvasPage, CanvasPersistedState } from '../src/types'

// Read from disk: vitest serves `?raw` CSS imports as an empty string, which would make CSS checks vacuous.
const stylesCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/styles.css'), 'utf8')

const PAGES: CanvasPage[] = [
  {
    id: 'checkout',
    title: 'Checkout flow',
    groups: [
      {
        title: 'Order summary',
        items: [
          { id: 'A.1', title: 'Default', width: 900, height: 560, src: '?state=order-default' },
          { id: 'A.2', title: 'Mobile', width: 390, height: 640, src: '?state=order-mobile' },
        ],
      },
      {
        title: 'Payment states',
        items: [{ id: 'B.1', title: 'Card form', width: 520, height: 500, src: '?state=card-form' }],
      },
    ],
  },
  {
    id: 'passkeys',
    title: 'Passkey setup',
    groups: [
      {
        title: 'Enrollment',
        items: [{ id: 'C.1', title: 'Admin list', width: 860, height: 520, src: '?state=admin-list' }],
      },
    ],
  },
]

describe('mountMockupCanvas', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>'
    window.history.replaceState(null, '', '/')
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  it('defaults every mockup to static with unified header (ID, title, static/active toggle)', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES })

    const cards = container.querySelectorAll<HTMLElement>('.mc-mockup')
    expect(cards.length).toBe(3)

    const first = cards[0]!
    expect(first.dataset.mcMode).toBe('static')
    expect(first.querySelector('.mc-mockup-id')?.textContent).toBe('A.1')
    expect(first.querySelector('.mc-mockup-title')?.textContent).toBe('Default')

    const [staticBtn, activeBtn] = Array.from(first.querySelectorAll<HTMLButtonElement>('.mc-toggle-btn'))
    expect(staticBtn?.getAttribute('aria-pressed')).toBe('true')
    expect(activeBtn?.getAttribute('aria-pressed')).toBe('false')

    activeBtn?.click()
    expect(first.dataset.mcMode).toBe('active')
    expect(activeBtn?.getAttribute('aria-pressed')).toBe('true')
    expect(staticBtn?.getAttribute('aria-pressed')).toBe('false')

    handle.destroy()
  })

  it('renders big-type group headers and switches pages via side-panel and responsive dropdown', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES })

    const groupTitles = Array.from(container.querySelectorAll('.mc-group-header')).map((el) => el.textContent)
    expect(groupTitles).toEqual(['Order summary', 'Payment states'])

    // Switch via side-panel list
    const sidePasskeyBtn = container.querySelector<HTMLButtonElement>(
      '[data-mc-page-source="sidebar"][data-mc-page-id="passkeys"]',
    )!
    sidePasskeyBtn.click()
    expect(handle.getActivePageId()).toBe('passkeys')
    expect(container.querySelectorAll('.mc-mockup').length).toBe(1)
    expect(container.querySelector('.mc-mockup-id')?.textContent).toBe('C.1')
    expect(container.querySelector('.mc-dropdown-label')?.textContent).toBe('Passkey setup')

    // Switch back via responsive top-left dropdown
    const trigger = container.querySelector<HTMLButtonElement>('.mc-dropdown-trigger')!
    const menu = container.querySelector<HTMLElement>('.mc-dropdown-menu')!
    expect(menu.hidden).toBe(true)
    trigger.click()
    expect(menu.hidden).toBe(false)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const dropCheckoutBtn = container.querySelector<HTMLButtonElement>(
      '[data-mc-page-source="dropdown"][data-mc-page-id="checkout"]',
    )!
    dropCheckoutBtn.click()
    expect(handle.getActivePageId()).toBe('checkout')
    expect(menu.hidden).toBe(true)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('.mc-dropdown-label')?.textContent).toBe('Checkout flow')

    // Escape closes an open dropdown
    trigger.click()
    expect(menu.hidden).toBe(false)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(menu.hidden).toBe(true)

    // Space toggles page switcher; arrow keys navigate with wrap-around; Enter confirms switch
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }))
    expect(menu.hidden).toBe(false)
    expect(menu.querySelector<HTMLElement>('[data-mc-highlighted="true"]')?.dataset.mcPageId).toBe('checkout')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    expect(menu.querySelector<HTMLElement>('[data-mc-highlighted="true"]')?.dataset.mcPageId).toBe('passkeys')
    expect(handle.getActivePageId()).toBe('checkout')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(menu.hidden).toBe(true)
    expect(handle.getActivePageId()).toBe('passkeys')

    // Space again toggles open, then Space again closes without switching
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }))
    expect(menu.hidden).toBe(false)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }))
    expect(menu.hidden).toBe(true)

    handle.destroy()
  })

  it('deep-links to a target mockup by panning ONLY without changing zoom scale', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES })

    // Simulate user zooming to a custom scale via ctrl+wheel
    const rootEl = container.querySelector('.mc-root')!
    rootEl.dispatchEvent(
      new WheelEvent('wheel', { ctrlKey: true, deltaY: -60, clientX: 500, clientY: 300, cancelable: true }),
    )
    const zoomedScale = handle.getViewport().scale
    expect(zoomedScale).not.toBe(1)

    // Now deep-link to a mockup on another page: scale MUST stay identical
    handle.goTo({ pageId: 'passkeys', mockupId: 'C.1', animate: false })
    expect(handle.getActivePageId()).toBe('passkeys')
    expect(handle.getViewport().scale).toBeCloseTo(zoomedScale, 6)

    // And deep-link to another mockup on checkout: scale still stays identical
    handle.goTo({ mockupId: 'B.1', animate: false })
    expect(handle.getActivePageId()).toBe('checkout')
    expect(handle.getViewport().scale).toBeCloseTo(zoomedScale, 6)

    handle.destroy()
  })

  it('recenters to fit all mockups on the current page via the top-right recenter button', () => {
    vi.useFakeTimers()
    try {
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages: PAGES })
      const initial = handle.getViewport()

      const rootEl = container.querySelector('.mc-root')!
      rootEl.dispatchEvent(new WheelEvent('wheel', { deltaX: 500, deltaY: 400, cancelable: true }))
      const panned = handle.getViewport()
      expect(panned.tx).not.toBe(initial.tx)

      const recenterBtn = container.querySelector<HTMLButtonElement>('.mc-recenter')!
      recenterBtn.click()
      vi.advanceTimersByTime(300)

      const recentered = handle.getViewport()
      expect(recentered.tx).toBeCloseTo(initial.tx, 2)
      expect(recentered.ty).toBeCloseTo(initial.ty, 2)
      expect(recentered.scale).toBeCloseTo(initial.scale, 4)

      handle.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('captures wheel events over static mockups and passes them through when active', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES })
    const frame = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-frame')!

    const beforeStatic = handle.getViewport()
    const staticWheel = new WheelEvent('wheel', { deltaX: 40, deltaY: 60, bubbles: true, cancelable: true })
    frame.dispatchEvent(staticWheel)
    expect(staticWheel.defaultPrevented).toBe(true)
    expect(handle.getViewport().tx).toBe(beforeStatic.tx - 40)

    handle.setMockupMode('A.1', 'active')
    const beforeActive = handle.getViewport()
    const activeWheel = new WheelEvent('wheel', { deltaX: 40, deltaY: 60, bubbles: true, cancelable: true })
    frame.dispatchEvent(activeWheel)
    expect(activeWheel.defaultPrevented).toBe(false)
    expect(handle.getViewport().tx).toBe(beforeActive.tx)

    handle.destroy()
  })

  it('toggles note mode via button and "n" shortcut, places lettered notes, and marks changed mockups', () => {
    const container = document.getElementById('root')!
    const pagesWithChange: CanvasPage[] = [
      {
        ...PAGES[0]!,
        groups: [
          {
            ...PAGES[0]!.groups[0]!,
            items: [
              PAGES[0]!.groups[0]!.items[0]!,
              { ...PAGES[0]!.groups[0]!.items[1]!, changed: true },
            ],
          },
        ],
      },
    ]

    const handle = mountMockupCanvas(container, { pages: pagesWithChange, stateEndpoint: false })

    // Changed mockup pill state on A.2, plain on A.1
    const a1Id = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-mockup-id')!
    const a2Id = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.2"] .mc-mockup-id')!
    expect(a1Id.dataset.mcChanged).toBeUndefined()
    expect(a2Id.dataset.mcChanged).toBe('true')

    // Dynamic changed marking
    handle.setChangedMockups(['A.1'])
    expect(a1Id.dataset.mcChanged).toBe('true')

    // Toggle note mode with 'n' shortcut
    expect(handle.isNoteMode()).toBe(false)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }))
    expect(handle.isNoteMode()).toBe(true)

    // Clicking a mockup in note mode drops letter (A) and opens the floating input
    const shield = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-static-shield')!
    shield.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 120, clientY: 140, bubbles: true }))

    const popover = container.querySelector<HTMLElement>('.mc-note-popover')!
    expect(popover.hidden).toBe(false)
    expect(container.querySelector('[data-mc-note-draft="true"]')?.textContent).toBe('A')

    const input = container.querySelector<HTMLTextAreaElement>('.mc-note-input')!
    expect(document.activeElement).toBe(input)
    input.value = 'Tighten spacing here'
    container.querySelector<HTMLButtonElement>('.mc-note-submit')!.click()

    expect(popover.hidden).toBe(true)
    const saved = handle.getNotes()
    expect(saved).toHaveLength(1)
    expect(saved[0]?.letter).toBe('A')
    expect(saved[0]?.mockupId).toBe('A.1')
    expect(saved[0]?.text).toBe('Tighten spacing here')
    expect(saved[0]?.status).toBe('open')

    // Second note gets letter (B) and allows empty optional note
    shield.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 200, clientY: 180, bubbles: true }))
    expect(container.querySelector('[data-mc-note-draft="true"]')?.textContent).toBe('B')
    expect(document.activeElement).toBe(input)
    container.querySelector<HTMLButtonElement>('.mc-note-submit')!.click()
    expect(handle.getNotes().map((n) => n.letter)).toEqual(['A', 'B'])

    // Escape while focused in the note input closes ONLY the popover and keeps note mode active
    shield.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 240, clientY: 220, bubbles: true }))
    expect(popover.hidden).toBe(false)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(popover.hidden).toBe(true)
    expect(handle.isNoteMode()).toBe(true)

    // Second Escape (with no note popup open) exits note mode
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(handle.isNoteMode()).toBe(false)

    handle.destroy()
  })

  it('uses arrow keys for spatial mockup navigation by default and scopes changes mode to the active page', () => {
    const container = document.getElementById('root')!
    const pagesWithChanges: CanvasPage[] = [
      {
        ...PAGES[0]!,
        groups: [
          {
            ...PAGES[0]!.groups[0]!,
            items: [
              PAGES[0]!.groups[0]!.items[0]!,
              { ...PAGES[0]!.groups[0]!.items[1]!, changed: true },
            ],
          },
          {
            ...PAGES[0]!.groups[1]!,
            items: [{ ...PAGES[0]!.groups[1]!.items[0]!, changed: true }],
          },
        ],
      },
      {
        ...PAGES[1]!,
        groups: [
          {
            ...PAGES[1]!.groups[0]!,
            items: [PAGES[1]!.groups[0]!.items[0]!],
          },
        ],
      },
    ]

    const handle = mountMockupCanvas(container, { pages: pagesWithChanges, stateEndpoint: false })

    const changedGroup = container.querySelector<HTMLElement>('.mc-changed-group')!
    expect(changedGroup.hidden).toBe(false)
    expect(handle.isChangesMode()).toBe(false)
    // Middle segment shows only the dot (no count text)
    expect(container.querySelector('.mc-changed-list-btn')?.textContent?.trim()).toBe('')

    // Page selector shows changed dot on checkout (has changes) and hides it on passkeys (no changes)
    const checkoutDot = container.querySelector<HTMLElement>(
      '[data-mc-page-source="sidebar"][data-mc-page-id="checkout"] .mc-page-changed-dot',
    )!
    const passkeysDot = container.querySelector<HTMLElement>(
      '[data-mc-page-source="sidebar"][data-mc-page-id="passkeys"] .mc-page-changed-dot',
    )!
    expect(checkoutDot.hidden).toBe(false)
    expect(passkeysDot.hidden).toBe(true)

    // Normal mode (changesMode OFF): arrow keys preserve zoom when target fits, and shrink to fill-width if overflowing
    vi.useFakeTimers()
    try {
      const startScale = handle.getViewport().scale
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      vi.advanceTimersByTime(300)
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('A.1')
      expect(handle.getViewport().scale).toBeCloseTo(startScale, 6)

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      vi.advanceTimersByTime(300)
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('A.2')
      expect(handle.getViewport().scale).toBeCloseTo(startScale, 6)

      // Tapping Shift on tall portrait A.2 zooms to fit; tapping Shift again toggles to fill-width
      const tapShift = () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }))
        vi.advanceTimersByTime(300)
      }
      tapShift()
      const a2FitScale = handle.getViewport().scale
      tapShift()
      const a2FillScale = handle.getViewport().scale
      expect(a2FillScale).toBeGreaterThan(a2FitScale)

      // Shift+other key does NOT trigger shift-tap zoom
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'A', shiftKey: true }))
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }))
      vi.advanceTimersByTime(300)
      expect(handle.getViewport().scale).toBeCloseTo(a2FillScale, 4)

      // Now zoomed way in on A.2 (a2FillScale), stepping back to wide A.1 shrinks cleanly to fill-width
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      vi.advanceTimersByTime(300)
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('A.1')
      expect(handle.getViewport().scale).toBeLessThan(a2FillScale)

      // Stepping Down from A.1 to B.1 brings B.1 up to A.1's exact top-edge rail (never leaving B.1 low)
      const a1El = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"]')!
      const b1El = container.querySelector<HTMLElement>('[data-mc-mockup-id="B.1"]')!
      const a1TopWorld = parseFloat(a1El.style.top)
      const b1TopWorld = parseFloat(b1El.style.top)
      const vpAtA1 = handle.getViewport()
      const a1TopOnScreen = vpAtA1.ty + a1TopWorld * vpAtA1.scale

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
      vi.advanceTimersByTime(300)
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('B.1')
      const vpAtB1 = handle.getViewport()
      const b1TopOnScreen = vpAtB1.ty + b1TopWorld * vpAtB1.scale
      expect(b1TopOnScreen).toBeCloseTo(a1TopOnScreen, 1)

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
      vi.advanceTimersByTime(300)
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('A.1')
    } finally {
      vi.useRealTimers()
    }

    // Keyboard zoom using the two physical keys next to right Shift (Period = out, Slash = in)
    const beforeKeyZoom = handle.getViewport().scale
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', key: '-' }))
    const zoomedInScale = handle.getViewport().scale
    expect(zoomedInScale).toBeGreaterThan(beforeKeyZoom)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Period', key: '.' }))
    expect(handle.getViewport().scale).toBeCloseTo(beforeKeyZoom, 6)

    // Press 'c' to enter Changes mode
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }))
    expect(handle.isChangesMode()).toBe(true)

    // Zoom way out first so A.2 fits comfortably -> Changes navigation preserves that zoom
    const rootEl = container.querySelector('.mc-root')!
    rootEl.dispatchEvent(
      new WheelEvent('wheel', { ctrlKey: true, deltaY: 120, clientX: 500, clientY: 300, cancelable: true }),
    )
    const tinyScale = handle.getViewport().scale
    expect(tinyScale).toBeLessThan(0.5)

    // In Changes mode: steps ONLY across active page's changed screens (A.2 <-> B.1) with wrap-around
    vi.useFakeTimers()
    try {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      vi.advanceTimersByTime(300)
      expect(handle.getActivePageId()).toBe('checkout')
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('A.2')
      expect(handle.getViewport().scale).toBeCloseTo(tinyScale, 6)

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      vi.advanceTimersByTime(300)
      expect(handle.getActivePageId()).toBe('checkout')
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('B.1')

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      vi.advanceTimersByTime(300)
      expect(handle.getActivePageId()).toBe('checkout')
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('A.2')

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
      vi.advanceTimersByTime(300)
      expect(handle.getActivePageId()).toBe('checkout')
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('B.1')

      // Down arrow opens the active page's changed list; Up/Down navigate with wrap-around WITHOUT panning
      const menu = container.querySelector<HTMLElement>('.mc-changed-menu')!
      const beforeMenu = handle.getViewport()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
      expect(menu.hidden).toBe(false)
      expect(menu.querySelectorAll('.mc-changed-row').length).toBe(2)
      expect(menu.querySelector<HTMLElement>('[data-mc-highlighted="true"]')?.dataset.mcChangedTarget).toBe('B.1')

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
      expect(menu.querySelector<HTMLElement>('[data-mc-highlighted="true"]')?.dataset.mcChangedTarget).toBe('A.2')
      expect(handle.getViewport()).toEqual(beforeMenu)

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      vi.advanceTimersByTime(300)
      expect(menu.hidden).toBe(true)
      expect(handle.getActivePageId()).toBe('checkout')
      expect(new URLSearchParams(window.location.search).get('mockup')).toBe('A.2')

      // Switching to a page with no changes hides the changes control and exits changes mode
      handle.goTo({ pageId: 'passkeys', animate: false })
      expect(changedGroup.hidden).toBe(true)
      expect(handle.isChangesMode()).toBe(false)
    } finally {
      vi.useRealTimers()
    }

    handle.destroy()
  })

  it('saves new notes against the latest server state so agent edits made meanwhile survive', async () => {
    const agentNote: CanvasNote = {
      id: 'agent-a',
      letter: 'A',
      pageId: 'checkout',
      mockupId: 'A.2',
      mockupTitle: 'Mobile',
      x: 10,
      y: 10,
      text: 'Fix the header',
      element: { tag: 'h1', selector: 'h1', rect: { x: 0, y: 0, width: 100, height: 20 } },
      status: 'open',
      createdAt: '2026-11-29T09:00:00.000Z',
    }
    let serverState: CanvasPersistedState = { notes: [agentNote], changedMockups: [] }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') serverState = JSON.parse(String(init.body))
        return new Response(JSON.stringify(serverState), { status: 200 })
      }),
    )
    try {
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages: PAGES })
      await vi.waitFor(() => expect(handle.getNotes()).toHaveLength(1))

      // Agent resolves note A and marks A.1 changed on disk before the next poll reaches the tab.
      serverState = {
        notes: [{ ...agentNote, status: 'resolved', resolvedAt: '2026-11-29T09:05:00.000Z' }],
        changedMockups: ['A.1'],
      }

      // User drops a note: the tab still believes "A" is taken, so it drafts "B".
      handle.setNoteMode(true)
      const shield = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-static-shield')!
      shield.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 50, clientY: 60, bubbles: true }))
      container.querySelector<HTMLTextAreaElement>('.mc-note-input')!.value = 'New one'
      container.querySelector<HTMLButtonElement>('.mc-note-submit')!.click()
      expect(handle.getNotes().map((n) => n.text)).toEqual(['Fix the header', 'New one'])

      await vi.waitFor(() => expect(serverState.notes).toHaveLength(2))
      expect(serverState.changedMockups).toEqual(['A.1'])
      expect(serverState.notes.map((n) => `${n.text}:${n.status}`)).toEqual([
        'Fix the header:resolved',
        'New one:open',
      ])
      await vi.waitFor(() =>
        expect(
          container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-mockup-id')!.dataset.mcChanged,
        ).toBe('true'),
      )
      expect(handle.getNotes().find((n) => n.id === 'agent-a')?.status).toBe('resolved')
      handle.destroy()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('scopes "pageId:mockupId" changed keys to one page while bare IDs match every page', () => {
    const twin = (id: string, title: string): CanvasPage => ({
      id,
      title,
      groups: [{ title: 'Screens', items: [{ id: 'A.1', title: 'Start', width: 400, height: 300, src: `?p=${id}` }] }],
    })
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, {
      pages: [twin('pageA', 'Track A'), twin('pageB', 'Track B')],
      stateEndpoint: false,
    })
    const pill = () => container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-mockup-id')!
    const dot = (pageId: string) =>
      container.querySelector<HTMLElement>(
        `[data-mc-page-source="sidebar"][data-mc-page-id="${pageId}"] .mc-page-changed-dot`,
      )!

    handle.setChangedMockups(['pageA:A.1'])
    expect(pill().dataset.mcChanged).toBe('true')
    expect(dot('pageA').hidden).toBe(false)
    expect(dot('pageB').hidden).toBe(true)

    handle.goTo({ pageId: 'pageB', animate: false })
    expect(pill().dataset.mcChanged).toBeUndefined()
    expect(container.querySelector<HTMLElement>('.mc-changed-group')!.hidden).toBe(true)

    handle.setChangedMockups(['A.1'])
    expect(pill().dataset.mcChanged).toBe('true')
    expect(dot('pageA').hidden).toBe(false)
    expect(dot('pageB').hidden).toBe(false)

    handle.destroy()
  })

  it('setPages() patches iframe src and changed markers in place without resetting the viewport', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
    const rootEl = container.querySelector('.mc-root')!
    rootEl.dispatchEvent(new WheelEvent('wheel', { deltaX: 120, deltaY: 80, cancelable: true }))
    const vp = handle.getViewport()
    handle.setMockupMode('A.2', 'active')

    const iframeOf = (id: string) =>
      container.querySelector<HTMLIFrameElement>(`[data-mc-mockup-id="${id}"] iframe`)!
    const [a1, a2, b1] = ['A.1', 'A.2', 'B.1'].map(iframeOf)
    const a1Card = container.querySelector('[data-mc-mockup-id="A.1"]')

    const next = structuredClone(PAGES)
    next[0]!.groups[0]!.items[0]!.src = '?state=order-default&v=2'
    next[0]!.groups[1]!.items[0]!.changed = true
    next.push({ id: 'refunds', title: 'Refunds', groups: [] })
    handle.setPages(next)

    expect(iframeOf('A.1')).toBe(a1)
    expect(iframeOf('A.2')).toBe(a2)
    expect(iframeOf('B.1')).toBe(b1)
    expect(container.querySelector('[data-mc-mockup-id="A.1"]')).toBe(a1Card)
    expect(a1!.getAttribute('src')).toBe('?state=order-default&v=2')
    expect(a2!.getAttribute('src')).toBe('?state=order-mobile')
    expect(handle.getViewport()).toEqual(vp)
    expect(
      container.querySelector<HTMLElement>('[data-mc-mockup-id="B.1"] .mc-mockup-id')!.dataset.mcChanged,
    ).toBe('true')
    expect(container.querySelectorAll('[data-mc-page-source="sidebar"]').length).toBe(3)
    expect(container.querySelectorAll('[data-mc-page-source="dropdown"]').length).toBe(3)
    expect(
      container.querySelector('[data-mc-page-source="sidebar"][data-mc-page-id="checkout"]')!.getAttribute('aria-current'),
    ).toBe('page')

    // Structural change (A.2 resized): cards are patched in place, viewport and static/active modes persist.
    const resized = structuredClone(next)
    resized[0]!.groups[0]!.items[1]!.height = 700
    handle.setPages(resized)
    expect(iframeOf('A.1')).toBe(a1)
    expect(iframeOf('A.2')).toBe(a2)
    expect(container.querySelector('[data-mc-mockup-id="A.2"] .mc-frame')!.getAttribute('style')).toContain(
      'height: 700px',
    )
    expect(container.querySelector<HTMLElement>('[data-mc-mockup-id="A.2"]')!.dataset.mcMode).toBe('active')
    expect(handle.getViewport()).toEqual(vp)
    expect(handle.getActivePageId()).toBe('checkout')

    // Removing the active page falls back to a remaining page.
    handle.setPages(resized.slice(1))
    expect(handle.getActivePageId()).toBe('passkeys')
    expect(container.querySelector('.mc-mockup-id')?.textContent).toBe('C.1')

    handle.destroy()
  })

  it('setPages() reloads iframes from pages mutated in place and re-renders on new render functions', () => {
    const pages = structuredClone(PAGES)
    let renders = 0
    const firstRender = (host: HTMLElement) => {
      renders += 1
      host.textContent = 'first'
    }
    pages[1]!.groups[0]!.items.push({ id: 'C.2', title: 'Rendered', width: 300, height: 200, render: firstRender })
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages, stateEndpoint: false })
    const iframeOf = (id: string) =>
      container.querySelector<HTMLIFrameElement>(`[data-mc-mockup-id="${id}"] iframe`)!
    const a1 = iframeOf('A.1')

    // Caller mutates its own page object in place and hands the same array back.
    pages[0]!.groups[0]!.items[0]!.src = '?state=order-default&v=3'
    handle.setPages(pages)
    expect(iframeOf('A.1')).toBe(a1)
    expect(a1.getAttribute('src')).toBe('?state=order-default&v=3')

    // Same src again: no reload (the attribute keeps any reload token).
    handle.reloadMockups(['A.1'])
    const reloaded = a1.getAttribute('src')
    handle.setPages(pages)
    expect(a1.getAttribute('src')).toBe(reloaded)

    handle.goTo({ pageId: 'passkeys', animate: false })
    const rendered = () => container.querySelector('[data-mc-mockup-id="C.2"] .mc-frame-content')!.textContent
    expect(rendered()).toBe('first')
    const vp = handle.getViewport()

    handle.setPages(pages)
    expect(renders).toBe(1)

    pages[1]!.groups[0]!.items[1]!.render = (host) => {
      host.textContent = 'second'
    }
    handle.setPages(pages)
    expect(rendered()).toBe('second')
    expect(handle.getViewport()).toEqual(vp)

    handle.destroy()
  })

  it('setPages() starts from an empty canvas and tears down cleanly back to empty', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: [], stateEndpoint: false })
    const sidebar = container.querySelector<HTMLElement>('.mc-sidebar')!
    const dropdown = container.querySelector<HTMLElement>('.mc-dropdown')!
    expect(sidebar.hidden).toBe(true)
    expect(dropdown.hidden).toBe(true)
    expect(handle.getActivePageId()).toBeNull()

    handle.setPages(PAGES)
    expect(sidebar.hidden).toBe(false)
    expect(dropdown.hidden).toBe(false)
    expect(handle.getActivePageId()).toBe('checkout')
    expect(container.querySelectorAll('.mc-mockup').length).toBe(3)
    expect(container.querySelector('.mc-dropdown-label')?.textContent).toBe('Checkout flow')
    expect(handle.getViewport().scale).toBeGreaterThan(0)

    handle.setPages([])
    expect(sidebar.hidden).toBe(true)
    expect(handle.getActivePageId()).toBeNull()
    expect(container.querySelectorAll('.mc-mockup').length).toBe(0)

    handle.destroy()
  })

  it('reloadMockups() reloads all or only targeted iframes with a cache-busting _mc_r param', () => {
    const pages = structuredClone(PAGES)
    pages[0]!.groups[0]!.items[1]!.src = '?state=order-mobile#top'
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages, stateEndpoint: false })
    const src = (id: string) =>
      new URL(container.querySelector<HTMLIFrameElement>(`[data-mc-mockup-id="${id}"] iframe`)!.src)

    handle.reloadMockups()
    expect(src('A.1').searchParams.get('_mc_r')).toBe('1')
    expect(src('A.1').searchParams.get('state')).toBe('order-default')
    expect(src('A.2').searchParams.get('_mc_r')).toBe('1')
    expect(src('A.2').hash).toBe('#top')
    expect(src('B.1').searchParams.get('_mc_r')).toBe('1')

    handle.reloadMockups(['A.2'])
    expect(src('A.2').searchParams.get('_mc_r')).toBe('2')
    expect(src('A.2').searchParams.getAll('_mc_r')).toHaveLength(1)
    expect(src('A.1').searchParams.get('_mc_r')).toBe('1')

    const before = ['A.1', 'A.2', 'B.1'].map((id) => src(id).toString())
    handle.reloadMockups([])
    expect(['A.1', 'A.2', 'B.1'].map((id) => src(id).toString())).toEqual(before)

    handle.destroy()
  })

  it('writes zoom scale to sessionStorage only when it changes, never while panning', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
    const rootEl = container.querySelector('.mc-root')!
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    try {
      for (let i = 0; i < 5; i += 1) {
        rootEl.dispatchEvent(new WheelEvent('wheel', { deltaX: 30, deltaY: 20, cancelable: true }))
      }
      expect(setItem).not.toHaveBeenCalled()

      rootEl.dispatchEvent(
        new WheelEvent('wheel', { ctrlKey: true, deltaY: -60, clientX: 500, clientY: 300, cancelable: true }),
      )
      expect(setItem).toHaveBeenCalledTimes(1)
      expect(Number(window.sessionStorage.getItem('mockup-canvas:scale'))).toBeCloseTo(handle.getViewport().scale, 6)
    } finally {
      setItem.mockRestore()
      handle.destroy()
    }
  })

  it('flushes viewport DOM once per animation frame and shifts the dot grid by translate3d', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    try {
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
      const rootEl = container.querySelector<HTMLElement>('.mc-root')!
      const world = container.querySelector<HTMLElement>('.mc-world')!
      const grid = rootEl.querySelector<HTMLElement>(':scope > .mc-grid')!
      expect(grid.getAttribute('aria-hidden')).toBe('true')
      expect(grid.nextElementSibling).toBe(world)

      // Initial mount flushes synchronously.
      const initialTransform = world.style.transform
      expect(initialTransform).toContain('translate3d(')
      expect(frames).toHaveLength(0)

      // A burst of pans updates state immediately but schedules a single frame.
      for (let i = 0; i < 3; i += 1) {
        rootEl.dispatchEvent(new WheelEvent('wheel', { deltaX: 50, deltaY: 30, cancelable: true }))
      }
      const vp = handle.getViewport()
      expect(frames).toHaveLength(1)
      expect(world.style.transform).toBe(initialTransform)
      frames.shift()!(performance.now())
      expect(world.style.transform).toBe(`translate3d(${vp.tx}px, ${vp.ty}px, 0) scale(${vp.scale})`)

      const mod = (v: number) => Math.round(((v % 24) + 24) % 24) % 24
      expect(grid.style.transform).toBe(`translate3d(${mod(vp.tx)}px, ${mod(vp.ty)}px, 0)`)
      expect(mod(vp.tx)).toBeGreaterThanOrEqual(0)
      expect(mod(vp.tx)).toBeLessThan(24)
      expect(rootEl.style.backgroundPosition).toBe('')
      handle.destroy()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('puts the dot grid on its own layer with overscan and lazy-loads iframes', () => {
    expect(stylesCss).toMatch(/\.mc-grid\s*\{[^}]*inset:\s*-24px[^}]*will-change:\s*transform[^}]*background-size:\s*24px 24px/)
    expect(stylesCss).not.toMatch(/\.mc-root\s*\{[^}]*background-image/)

    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
    const iframes = Array.from(container.querySelectorAll('iframe'))
    expect(iframes).toHaveLength(3)
    for (const iframe of iframes) expect(iframe.getAttribute('loading')).toBe('lazy')
    handle.destroy()
  })

  it('setPages() reuses unchanged cards when boards are added, removed, moved or retitled', () => {
    const pages = structuredClone(PAGES)
    let cleanups = 0
    pages[0]!.groups[1]!.items.push({
      id: 'B.2',
      title: 'Rendered',
      width: 300,
      height: 200,
      render: (host) => {
        host.textContent = 'rendered'
        return () => {
          cleanups += 1
        }
      },
    })
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages, stateEndpoint: false })
    const card = (id: string) => container.querySelector<HTMLElement>(`[data-mc-mockup-id="${id}"]`)
    const iframeOf = (id: string) => card(id)?.querySelector('iframe') ?? null
    const [a1, a2, b1] = ['A.1', 'A.2', 'B.1'].map(iframeOf)
    const [a1Card, b1Card, b2Card] = ['A.1', 'B.1', 'B.2'].map(card)
    const srcSets = new Map<HTMLIFrameElement, number>()
    for (const frame of [a1, a2, b1]) {
      const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src')!
      Object.defineProperty(frame, 'src', {
        get: () => desc.get!.call(frame),
        set: (v: string) => {
          srcSets.set(frame!, (srcSets.get(frame!) ?? 0) + 1)
          desc.set!.call(frame, v)
        },
      })
    }
    handle.setMockupMode('A.1', 'active')
    const vp = handle.getViewport()

    const next = structuredClone(PAGES)
    // Remove A.2, retitle A.1, move B.1 into a new first group, add D.1, change only B.1's src.
    const b1Item = { ...next[0]!.groups[1]!.items[0]!, src: '?state=card-form&v=2' }
    next[0]!.groups = [
      { title: 'Moved', items: [b1Item] },
      {
        title: 'Order summary',
        items: [
          { ...next[0]!.groups[0]!.items[0]!, title: 'Default (wide)' },
          { id: 'D.1', title: 'New', width: 400, height: 300, src: '?state=new' },
        ],
      },
      { title: 'Payment states', items: [pages[0]!.groups[1]!.items[1]!] },
    ]
    handle.setPages(next)

    expect(card('A.1')).toBe(a1Card)
    expect(card('B.1')).toBe(b1Card)
    expect(card('B.2')).toBe(b2Card)
    expect(iframeOf('A.1')).toBe(a1)
    expect(iframeOf('B.1')).toBe(b1)
    expect(card('A.2')).toBeNull()
    expect(cleanups).toBe(0)
    expect(srcSets.get(a1!)).toBeUndefined()
    expect(srcSets.get(b1!)).toBe(1)
    expect(b1!.getAttribute('src')).toBe('?state=card-form&v=2')

    expect(card('A.1')!.querySelector('.mc-mockup-title')!.textContent).toBe('Default (wide)')
    expect(a1!.title).toBe('A.1 Default (wide)')
    expect(card('A.1')!.dataset.mcMode).toBe('active')
    expect(card('B.1')!.style.top).toBe(`${GROUP_HEADER_HEIGHT + GROUP_HEADER_GAP}px`)
    expect(iframeOf('D.1')!.getAttribute('loading')).toBe('lazy')
    expect(Array.from(container.querySelectorAll('.mc-group-header')).map((h) => h.textContent)).toEqual([
      'Moved',
      'Order summary',
      'Payment states',
    ])
    expect(container.querySelectorAll('.mc-mockup')).toHaveLength(4)
    expect(handle.getViewport()).toEqual(vp)

    // Dropping only the render board runs only its own cleanup.
    next[0]!.groups.pop()
    handle.setPages(next)
    expect(card('B.2')).toBeNull()
    expect(cleanups).toBe(1)
    expect(iframeOf('A.1')).toBe(a1)

    handle.destroy()
  })

  it('setPages() keeps an open note popover on a surviving board and closes it when the board goes', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
    handle.setNoteMode(true)
    const shield = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.2"] .mc-static-shield')!
    shield.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 50, clientY: 60, bubbles: true }))
    const popover = container.querySelector<HTMLElement>('.mc-note-popover')!
    const input = container.querySelector<HTMLTextAreaElement>('.mc-note-input')!
    input.value = 'draft'

    const retitled = structuredClone(PAGES)
    retitled[0]!.groups[0]!.items[0]!.title = 'Renamed'
    handle.setPages(retitled)
    expect(popover.hidden).toBe(false)
    expect(input.value).toBe('draft')
    expect(container.querySelector('[data-mc-note-draft="true"]')).not.toBeNull()

    const removed = structuredClone(retitled)
    removed[0]!.groups[0]!.items.splice(1, 1)
    handle.setPages(removed)
    expect(popover.hidden).toBe(true)

    handle.destroy()
  })

  it('contains zero blur() calls anywhere in styles.css', () => {
    expect(stylesCss).toContain('.mc-root')
    expect(stylesCss).not.toMatch(/blur\s*\(/i)
  })
})
