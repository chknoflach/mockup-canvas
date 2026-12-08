// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountMockupCanvas } from '../src/canvas'
import { computePageLayout, GROUP_HEADER_GAP, GROUP_HEADER_HEIGHT } from '../src/layout'
import { computePopoverPosition } from '../src/note-popover'
import type { CanvasNote, CanvasPage, CanvasPersistedState, Rect } from '../src/types'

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

  it('renders big-type group headers and switches pages via the top-left dropdown', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES })

    const groupTitles = Array.from(container.querySelectorAll('.mc-group-header')).map((el) => el.textContent)
    expect(groupTitles).toEqual(['Order summary', 'Payment states'])

    // The dropdown is the only page navigation, with exactly one item per page
    expect(container.querySelector('.mc-sidebar')).toBeNull()
    const trigger = container.querySelector<HTMLButtonElement>('.mc-dropdown-trigger')!
    const menu = container.querySelector<HTMLElement>('.mc-dropdown-menu')!
    const pageItem = (pageId: string) =>
      menu.querySelector<HTMLButtonElement>(`.mc-page-item[data-mc-page-id="${pageId}"]`)!
    expect(container.querySelectorAll('.mc-page-item').length).toBe(PAGES.length)
    expect(menu.hidden).toBe(true)

    trigger.click()
    expect(menu.hidden).toBe(false)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    pageItem('passkeys').click()
    expect(handle.getActivePageId()).toBe('passkeys')
    expect(menu.hidden).toBe(true)
    expect(container.querySelectorAll('.mc-mockup').length).toBe(1)
    expect(container.querySelector('.mc-mockup-id')?.textContent).toBe('C.1')
    expect(container.querySelector('.mc-dropdown-label')?.textContent).toBe('Passkey setup')
    expect(pageItem('passkeys').getAttribute('aria-current')).toBe('page')
    expect(pageItem('checkout').hasAttribute('aria-current')).toBe(false)

    // Switch back via the dropdown
    trigger.click()
    expect(menu.hidden).toBe(false)
    pageItem('checkout').click()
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

    // Focusing a page button (e.g. via Tab) aligns keyboard highlight so Enter activates it
    trigger.click()
    expect(menu.hidden).toBe(false)
    pageItem('checkout').focus()
    expect(menu.querySelector<HTMLElement>('[data-mc-highlighted="true"]')?.dataset.mcPageId).toBe('checkout')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(menu.hidden).toBe(true)
    expect(handle.getActivePageId()).toBe('checkout')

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

  it('keeps wheel panning and zooming across mockup header controls while yielding to open menus', () => {
    const container = document.getElementById('root')!
    const pages = structuredClone(PAGES)
    pages[0]!.groups[0]!.items[0]!.docs = [{ text: 'Doc entry.' }]
    const handle = mountMockupCanvas(container, { pages, stateEndpoint: false })

    const targets = [
      container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-mockup-id')!,
      container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-mockup-docs-btn')!,
      container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"] .mc-toggle-btn')!,
      container.querySelector<HTMLElement>('.mc-recenter')!,
    ]
    for (const target of targets) {
      const before = handle.getViewport()
      const pan = new WheelEvent('wheel', { deltaX: 30, deltaY: 20, bubbles: true, cancelable: true })
      target.dispatchEvent(pan)
      expect(pan.defaultPrevented).toBe(true)
      expect(handle.getViewport().tx).toBe(before.tx - 30)
      expect(handle.getViewport().ty).toBe(before.ty - 20)

      const beforeZoom = handle.getViewport()
      const zoom = new WheelEvent('wheel', { deltaY: -40, ctrlKey: true, bubbles: true, cancelable: true })
      target.dispatchEvent(zoom)
      expect(zoom.defaultPrevented).toBe(true)
      expect(handle.getViewport().scale).toBeGreaterThan(beforeZoom.scale)
    }

    // Open dropdown menu keeps wheel scrolling for itself instead of panning the canvas behind it.
    container.querySelector<HTMLButtonElement>('.mc-dropdown-trigger')!.click()
    const menu = container.querySelector<HTMLElement>('.mc-dropdown-menu')!
    expect(menu.hidden).toBe(false)
    const beforeMenuWheel = handle.getViewport()
    const menuWheel = new WheelEvent('wheel', { deltaY: 50, bubbles: true, cancelable: true })
    menu.dispatchEvent(menuWheel)
    expect(menuWheel.defaultPrevented).toBe(false)
    expect(handle.getViewport()).toEqual(beforeMenuWheel)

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
      '.mc-dropdown-menu [data-mc-page-id="checkout"] .mc-page-changed-dot',
    )!
    const passkeysDot = container.querySelector<HTMLElement>(
      '.mc-dropdown-menu [data-mc-page-id="passkeys"] .mc-page-changed-dot',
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
        `.mc-dropdown-menu [data-mc-page-id="${pageId}"] .mc-page-changed-dot`,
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

  it('setPages() swaps only changed-src iframes in place without resetting the viewport', () => {
    const container = document.getElementById('root')!
    const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
    const rootEl = container.querySelector('.mc-root')!
    rootEl.dispatchEvent(new WheelEvent('wheel', { deltaX: 120, deltaY: 80, cancelable: true }))
    const vp = handle.getViewport()
    handle.setMockupMode('A.1', 'active')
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

    const a1Next = iframeOf('A.1')
    expect(a1Next).not.toBe(a1)
    expect(a1!.isConnected).toBe(false)
    expect(a1Next.getAttribute('loading')).toBe('lazy')
    expect(a1Next.tabIndex).toBe(0)
    expect(a1Next.nextElementSibling?.className).toBe('mc-static-shield')
    expect(iframeOf('A.2')).toBe(a2)
    expect(iframeOf('B.1')).toBe(b1)
    expect(container.querySelector('[data-mc-mockup-id="A.1"]')).toBe(a1Card)
    expect(a1Next.getAttribute('src')).toBe('?state=order-default&v=2')
    expect(a2!.getAttribute('src')).toBe('?state=order-mobile')
    expect(handle.getViewport()).toEqual(vp)
    expect(
      container.querySelector<HTMLElement>('[data-mc-mockup-id="B.1"] .mc-mockup-id')!.dataset.mcChanged,
    ).toBe('true')
    expect(container.querySelectorAll('.mc-dropdown-menu .mc-page-item').length).toBe(3)
    expect(
      container.querySelector('.mc-dropdown-menu [data-mc-page-id="checkout"]')!.getAttribute('aria-current'),
    ).toBe('page')

    // Structural change (A.2 resized): cards and unchanged-src iframes stay put; viewport and modes persist.
    const resized = structuredClone(next)
    resized[0]!.groups[0]!.items[1]!.height = 700
    handle.setPages(resized)
    expect(iframeOf('A.1')).toBe(a1Next)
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

  it('setPages() swaps iframes from pages mutated in place and re-renders on new render functions', () => {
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
    const a1Updated = iframeOf('A.1')
    expect(a1Updated).not.toBe(a1)
    expect(a1Updated.getAttribute('src')).toBe('?state=order-default&v=3')

    // Same src again: no reload (the swapped reload iframe keeps its reload token).
    handle.reloadMockups(['A.1'])
    const a1Reloaded = iframeOf('A.1')
    expect(a1Reloaded).not.toBe(a1Updated)
    const reloaded = a1Reloaded.getAttribute('src')
    handle.setPages(pages)
    expect(iframeOf('A.1')).toBe(a1Reloaded)
    expect(a1Reloaded.getAttribute('src')).toBe(reloaded)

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
    expect(container.querySelector('.mc-sidebar')).toBeNull()
    const dropdown = container.querySelector<HTMLElement>('.mc-dropdown')!
    expect(dropdown.hidden).toBe(true)
    expect(handle.getActivePageId()).toBeNull()

    handle.setPages(PAGES)
    expect(dropdown.hidden).toBe(false)
    expect(container.querySelectorAll('.mc-dropdown-menu .mc-page-item').length).toBe(PAGES.length)
    expect(handle.getActivePageId()).toBe('checkout')
    expect(container.querySelectorAll('.mc-mockup').length).toBe(3)
    expect(container.querySelector('.mc-dropdown-label')?.textContent).toBe('Checkout flow')
    expect(handle.getViewport().scale).toBeGreaterThan(0)

    handle.setPages([])
    expect(dropdown.hidden).toBe(true)
    expect(container.querySelectorAll('.mc-page-item').length).toBe(0)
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
    expect(iframeOf('B.1')).not.toBe(b1)
    expect(b1!.isConnected).toBe(false)
    expect(card('A.2')).toBeNull()
    expect(cleanups).toBe(0)
    expect(srcSets.get(a1!)).toBeUndefined()
    expect(srcSets.get(b1!)).toBeUndefined()
    expect(iframeOf('B.1')!.getAttribute('src')).toBe('?state=card-form&v=2')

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

  describe('note replies', () => {
    const baseNote = (letter: string, extra: Partial<CanvasNote>): CanvasNote => ({
      id: `note-${letter}`,
      letter,
      pageId: 'checkout',
      mockupId: 'A.1',
      mockupTitle: 'Default',
      x: 40 + letter.charCodeAt(0),
      y: 60,
      text: '',
      element: { tag: 'button', selector: 'button.cta', rect: { x: 20, y: 40, width: 120, height: 36 } },
      status: 'open',
      createdAt: '2026-12-01T09:00:00.000Z',
      ...extra,
    })

    const seeded = (): CanvasNote[] => [
      baseNote('A', { text: 'Bigger title' }),
      baseNote('B', {
        text: 'Make the CTA green',
        status: 'answered',
        replies: [
          { author: 'agent', text: 'Switched to the brand green', createdAt: '2026-12-01T09:05:00.000Z' },
        ],
      }),
      baseNote('C', { text: 'Old one', status: 'resolved', resolvedAt: '2026-12-01T09:01:00.000Z' }),
    ]

    async function mountSeeded(notes: CanvasNote[] = seeded()) {
      window.localStorage.setItem('mockup-canvas:state', JSON.stringify({ notes, changedMockups: [] }))
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
      await vi.waitFor(() => expect(handle.getNotes()).toHaveLength(notes.length))
      const pin = (letter: string) =>
        container.querySelector<HTMLButtonElement>(`.mc-note-pin[data-mc-note-letter="${letter}"]`)
      const stored = (): CanvasPersistedState => JSON.parse(window.localStorage.getItem('mockup-canvas:state')!)
      return { container, handle, pin, stored }
    }

    it('renders answered pins louder next to open pins and keeps their letters taken', async () => {
      const { container, handle, pin } = await mountSeeded()

      expect(container.querySelectorAll('.mc-note-pin')).toHaveLength(2)
      expect(pin('A')?.dataset.mcNoteStatus).toBe('open')
      expect(pin('B')?.dataset.mcNoteStatus).toBe('answered')
      expect(pin('B')?.title).toBe('B: Switched to the brand green')
      expect(pin('C')).toBeNull()

      expect(stylesCss).toMatch(/\.mc-note-pin\[data-mc-note-status='answered'\]\s*\{[^}]*box-shadow: 0 0 0 3px var\(--mc-replied-ring\)/)

      // A new note skips the answered "B" and reuses the resolved "C".
      handle.setNoteMode(true)
      const shield = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.2"] .mc-static-shield')!
      shield.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 50, clientY: 60, bubbles: true }))
      expect(container.querySelector('[data-mc-note-draft="true"]')?.textContent).toBe('C')

      handle.destroy()
    })

    it('shows the thread in order with an inline resolve, and sends follow-ups back to the agent', async () => {
      const { container, handle, pin, stored } = await mountSeeded()
      const popover = container.querySelector<HTMLElement>('.mc-note-popover')!

      // Un-replied notes keep the bare input.
      pin('A')!.click()
      expect(popover.dataset.mcNoteView).toBe('bare')
      expect(container.querySelector<HTMLTextAreaElement>('.mc-note-input')!.value).toBe('Bigger title')
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(popover.hidden).toBe(true)

      pin('B')!.click()
      expect(popover.hidden).toBe(false)
      expect(popover.dataset.mcNoteView).toBe('thread')
      const messages = Array.from(popover.querySelectorAll<HTMLElement>('.mc-note-thread .mc-note-msg'))
      expect(messages.map((m) => [m.dataset.mcAuthor, m.querySelector('.mc-note-msg-text')?.textContent])).toEqual([
        ['user', 'Make the CTA green'],
        ['agent', 'Switched to the brand green'],
      ])
      const resolve = popover.querySelector<HTMLButtonElement>('.mc-note-resolve')!
      expect(resolve.parentElement).toBe(messages[1])
      expect(resolve.title).toBe('Resolve')

      // Empty follow-up: nothing happens.
      const reply = popover.querySelector<HTMLTextAreaElement>('.mc-note-reply-input')!
      expect(document.activeElement).toBe(reply)
      reply.value = '   '
      reply.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      expect(popover.hidden).toBe(false)
      expect(handle.getNotes().find((n) => n.id === 'note-B')?.replies).toHaveLength(1)

      // Follow-up: appended as the user's reply and the note goes back to the agent.
      reply.value = 'Slightly darker please'
      reply.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      expect(popover.hidden).toBe(true)
      const followed = handle.getNotes().find((n) => n.id === 'note-B')!
      expect(followed.status).toBe('open')
      expect(followed.replies?.map((r) => [r.author, r.text])).toEqual([
        ['agent', 'Switched to the brand green'],
        ['user', 'Slightly darker please'],
      ])
      expect(typeof followed.replies?.[1]?.createdAt).toBe('string')
      expect(pin('B')?.dataset.mcNoteStatus).toBe('open')
      expect(pin('B')?.title).toBe('B: Slightly darker please')
      await vi.waitFor(() => expect(stored().notes.find((n) => n.id === 'note-B')?.replies).toHaveLength(2))

      // Still threaded after the follow-up; ✓ resolves and removes the pin.
      pin('B')!.click()
      expect(popover.dataset.mcNoteView).toBe('thread')
      expect(popover.querySelectorAll('.mc-note-msg')).toHaveLength(3)
      popover.querySelector<HTMLButtonElement>('.mc-note-resolve')!.click()
      expect(popover.hidden).toBe(true)
      const resolved = handle.getNotes().find((n) => n.id === 'note-B')!
      expect(resolved.status).toBe('resolved')
      expect(resolved.resolvedAt).toEqual(expect.any(String))
      expect(pin('B')).toBeNull()
      await vi.waitFor(() => expect(stored().notes.find((n) => n.id === 'note-B')?.status).toBe('resolved'))

      handle.destroy()
    })

    it('drags the popover temporarily: survives pan/zoom, resets on reopen, never persists', async () => {
      const { container, handle, pin, stored } = await mountSeeded()
      const popover = container.querySelector<HTMLElement>('.mc-note-popover')!
      const at = () => ({ left: parseFloat(popover.style.left), top: parseFloat(popover.style.top) })

      pin('B')!.click()
      const placed = at()
      const before = handle.getViewport()
      const thread = popover.querySelector<HTMLElement>('.mc-note-thread')!
      thread.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 300, clientY: 300, bubbles: true }))
      expect(popover.dataset.mcDragging).toBe('true')
      popover.dispatchEvent(new MouseEvent('pointermove', { clientX: 260, clientY: 280, bubbles: true }))
      popover.dispatchEvent(new MouseEvent('pointerup', { clientX: 260, clientY: 280, bubbles: true }))
      const dragged = { left: placed.left - 40, top: placed.top - 20 }
      expect(at()).toEqual(dragged)
      expect(popover.dataset.mcDragging).toBeUndefined()
      expect(handle.getViewport()).toEqual(before)

      // Pan + zoom keep the dragged spot.
      handle.goTo({ pageId: 'checkout', mockupId: 'B.1', zoom: 'fill', animate: false })
      expect(handle.getViewport()).not.toEqual(before)
      expect(at()).toEqual(dragged)
      expect(popover.hidden).toBe(false)

      // Closing and reopening restores smart placement.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(popover.hidden).toBe(true)
      handle.recenter(false)
      expect(handle.getViewport()).toEqual(before)
      pin('B')!.click()
      expect(at()).toEqual(placed)

      // Bare popover: a press in the empty input drags only after the pointer travels.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      handle.setNoteMode(true)
      const shield = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.2"] .mc-static-shield')!
      shield.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 50, clientY: 60, bubbles: true }))
      const input = container.querySelector<HTMLTextAreaElement>('.mc-note-input')!
      const bareAt = at()
      input.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 100, clientY: 100, bubbles: true }))
      popover.dispatchEvent(new MouseEvent('pointermove', { clientX: 102, clientY: 101, bubbles: true }))
      expect(at()).toEqual(bareAt)
      popover.dispatchEvent(new MouseEvent('pointermove', { clientX: 130, clientY: 110, bubbles: true }))
      popover.dispatchEvent(new MouseEvent('pointerup', { clientX: 130, clientY: 110, bubbles: true }))
      expect(at()).toEqual({ left: bareAt.left + 30, top: bareAt.top + 10 })

      expect(JSON.stringify(stored())).not.toContain('draggedPos')
      expect(JSON.stringify(handle.getNotes())).not.toMatch(/dragged|left|top/)
      handle.destroy()
    })

    it('keeps non-empty bare text selectable, drags outward from the border band, and cleans up aborted drags', async () => {
      const { container, handle, pin } = await mountSeeded()
      const popover = container.querySelector<HTMLElement>('.mc-note-popover')!
      const at = () => ({ left: parseFloat(popover.style.left), top: parseFloat(popover.style.top) })

      pin('A')!.click()
      const input = container.querySelector<HTMLTextAreaElement>('.mc-note-input')!
      const placed = at()
      vi.spyOn(popover, 'getBoundingClientRect').mockReturnValue({
        left: placed.left,
        top: placed.top,
        right: placed.left + 260,
        bottom: placed.top + 84,
        width: 260,
        height: 84,
        x: placed.left,
        y: placed.top,
        toJSON: () => ({}),
      })

      // Interior drag on non-empty input does not move the popover (preserves text selection).
      input.dispatchEvent(
        new MouseEvent('pointerdown', { button: 0, clientX: placed.left + 80, clientY: placed.top + 40, bubbles: true }),
      )
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: placed.left + 120, clientY: placed.top + 60 }))
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: placed.left + 120, clientY: placed.top + 60 }))
      expect(at()).toEqual(placed)

      // Press in the 10px edge band, release outside before the 4px threshold: hover later must NOT drag.
      input.dispatchEvent(
        new MouseEvent('pointerdown', { button: 0, clientX: placed.left + 4, clientY: placed.top + 4, bubbles: true }),
      )
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: placed.left - 1, clientY: placed.top - 1 }))
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: placed.left + 90, clientY: placed.top + 90 }))
      expect(at()).toEqual(placed)

      // Drag outward from the top 10px band (moves past el onto window): drags cleanly.
      input.dispatchEvent(
        new MouseEvent('pointerdown', { button: 0, clientX: placed.left + 40, clientY: placed.top + 4, bubbles: true }),
      )
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: placed.left + 40, clientY: placed.top - 26 }))
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: placed.left + 40, clientY: placed.top - 26 }))
      expect(at()).toEqual({ left: placed.left, top: Math.max(8, placed.top - 30) })

      // Thread view: pressing inside replyInput or on Resolve never starts a drag.
      pin('B')!.click()
      const threadAt = at()
      const reply = popover.querySelector<HTMLTextAreaElement>('.mc-note-reply-input')!
      reply.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 200, clientY: 200, bubbles: true }))
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 260, clientY: 240 }))
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 260, clientY: 240 }))
      expect(at()).toEqual(threadAt)

      // Measured offsetWidth/offsetHeight drive placement instead of fallback constants.
      Object.defineProperty(popover, 'offsetWidth', { configurable: true, value: 420 })
      Object.defineProperty(popover, 'offsetHeight', { configurable: true, value: 300 })
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      pin('B')!.click()
      expect(parseFloat(popover.style.left) + 420).toBeLessThanOrEqual(1280 - 16)
      expect(parseFloat(popover.style.top) + 300).toBeLessThanOrEqual(800 - 16)

      handle.destroy()
    })
  })

  describe('selector-anchored notes', () => {
    const rectAt = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect

    const note = (letter: string, extra: Partial<CanvasNote>): CanvasNote => ({
      id: `note-${letter}`,
      letter,
      pageId: 'checkout',
      mockupId: 'A.1',
      mockupTitle: 'Default',
      text: `Question ${letter}`,
      status: 'open',
      createdAt: '2026-12-01T09:00:00.000Z',
      ...extra,
    })

    async function mountWithNotes(notes: CanvasNote[]) {
      window.localStorage.setItem('mockup-canvas:state', JSON.stringify({ notes, changedMockups: [] }))
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages: PAGES, stateEndpoint: false })
      await vi.waitFor(() => expect(handle.getNotes()).toHaveLength(notes.length))
      const card = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"]')!
      const pin = (letter: string) =>
        container.querySelector<HTMLButtonElement>(`.mc-note-pin[data-mc-note-letter="${letter}"]`)!
      const at = (letter: string) => ({ x: parseFloat(pin(letter).style.left), y: parseFloat(pin(letter).style.top) })
      /** Stand in for the mockup document finishing its (lazy) load. */
      const loadDocument = (html: string, rects: Record<string, Rect>) => {
        const doc = document.implementation.createHTMLDocument('mockup')
        doc.body.innerHTML = html
        for (const [selector, r] of Object.entries(rects)) {
          doc.querySelector<HTMLElement>(selector)!.getBoundingClientRect = () => rectAt(r.x, r.y, r.width, r.height)
        }
        const iframe = card.querySelector('iframe')!
        Object.defineProperty(iframe, 'contentDocument', { value: doc, configurable: true })
        iframe.dispatchEvent(new Event('load'))
        return doc
      }
      return { container, handle, card, pin, at, loadDocument }
    }

    it('places pins beside their element once the iframe loads, with fallbacks for screen-wide and unmatched notes', async () => {
      const { card, pin, at, loadDocument, handle } = await mountWithNotes([
        note('A', { target: '[data-step]' }),
        note('B', {}),
        note('C', {
          x: 50,
          y: 60,
          element: { tag: 'button', selector: '[data-step]', rect: { x: 40, y: 50, width: 20, height: 20 } },
        }),
        note('D', { target: '.missing' }),
      ])

      // Before the document loads nothing matches: every anchored pin waits in the top-right corner, none stacked.
      expect(at('A')).toEqual({ x: 884, y: 16 })
      expect(at('B')).toEqual({ x: 854, y: 16 })
      expect(at('C')).toEqual({ x: 50, y: 60 })
      expect(at('D')).toEqual({ x: 824, y: 16 })
      expect(pin('A').title).toBe('A: Question A')

      loadDocument('<button data-step></button>', { '[data-step]': { x: 100, y: 40, width: 30, height: 30 } })
      expect(at('A')).toEqual({ x: 148, y: 55 })
      expect(at('B')).toEqual({ x: 884, y: 16 })
      expect(at('C')).toEqual({ x: 50, y: 60 })
      expect(at('D')).toEqual({ x: 854, y: 16 })

      // A reload swaps the iframe; its load re-positions the pins against the new document.
      handle.reloadMockups(['A.1'])
      const swapped = card.querySelector('iframe')!
      const doc = document.implementation.createHTMLDocument('mockup')
      doc.body.innerHTML = '<button data-step></button>'
      doc.querySelector<HTMLElement>('[data-step]')!.getBoundingClientRect = () => rectAt(860, 200, 30, 30)
      Object.defineProperty(swapped, 'contentDocument', { value: doc })
      swapped.dispatchEvent(new Event('load'))
      expect(at('A')).toEqual({ x: 842, y: 215 })

      handle.destroy()
    })

    it('opens the thread beside the element where it is now, never over it', async () => {
      const { container, handle, pin, at, loadDocument } = await mountWithNotes([note('A', { target: '[data-step]' })])
      const doc = loadDocument('<button data-step></button>', { '[data-step]': { x: 100, y: 40, width: 30, height: 30 } })
      // The element moved after the pins rendered: pin and popover follow the live rect.
      const live = { x: 120, y: 200, width: 200, height: 60 }
      doc.querySelector<HTMLElement>('[data-step]')!.getBoundingClientRect = () => rectAt(live.x, live.y, live.width, live.height)
      pin('A').click()
      expect(at('A')).toEqual({ x: 338, y: 218 })

      const popover = container.querySelector<HTMLElement>('.mc-note-popover')!
      expect(popover.hidden).toBe(false)
      const { tx, ty, scale } = handle.getViewport()
      const frame = computePageLayout(PAGES[0]!).byId.get('A.1')!.frameRect
      const screen = (x: number, y: number) => ({ x: tx + (frame.x + x) * scale, y: ty + (frame.y + y) * scale })
      const el = { ...screen(live.x, live.y), width: live.width * scale, height: live.height * scale }
      const expected = computePopoverPosition({
        elementRect: el,
        pin: screen(338, 218),
        popover: { width: 260, height: 84 },
        viewport: { width: window.innerWidth, height: window.innerHeight },
      })
      const placed = { left: parseFloat(popover.style.left), top: parseFloat(popover.style.top) }
      expect(placed).toEqual(expected)
      const covers = (r: Rect) =>
        placed.left < r.x + r.width && placed.left + 260 > r.x && placed.top < r.y + r.height && placed.top + 84 > r.y
      expect(covers(el)).toBe(false)
      const pinAt = screen(338, 218)
      expect(covers({ x: pinAt.x - 14 * scale, y: pinAt.y - 14 * scale, width: 28 * scale, height: 28 * scale })).toBe(false)

      handle.destroy()
    })

    it('moves an open thread with its pin when the document loads, and resolves late elements on hover', async () => {
      const { container, handle, card, pin, at, loadDocument } = await mountWithNotes([
        note('A', { target: '[data-step]', element: { tag: 'div', selector: 'div', rect: { x: 0, y: 0, width: 900, height: 560 } } }),
      ])
      const popover = container.querySelector<HTMLElement>('.mc-note-popover')!
      const placed = () => ({ left: parseFloat(popover.style.left), top: parseFloat(popover.style.top) })
      const { tx, ty, scale } = handle.getViewport()
      const frame = computePageLayout(PAGES[0]!).byId.get('A.1')!.frameRect
      const screenBox = (r: Rect) => ({
        x: tx + (frame.x + r.x) * scale,
        y: ty + (frame.y + r.y) * scale,
        width: r.width * scale,
        height: r.height * scale,
      })
      const expectedFor = (pinAt: { x: number; y: number }, r: Rect) => {
        const box = screenBox(r)
        return computePopoverPosition({
          elementRect: box,
          pin: { x: tx + (frame.x + pinAt.x) * scale, y: ty + (frame.y + pinAt.y) * scale },
          popover: { width: 260, height: 84 },
          viewport: { width: window.innerWidth, height: window.innerHeight },
        })
      }

      // Unmatched: the corner pin is what the popover avoids, not the stale recorded element.
      pin('A').click()
      expect(at('A')).toEqual({ x: 884, y: 16 })
      expect(placed()).toEqual(expectedFor({ x: 884, y: 16 }, { x: 870, y: 2, width: 28, height: 28 }))

      // The element appears without a load event: hovering still finds it.
      const doc = document.implementation.createHTMLDocument('mockup')
      doc.body.innerHTML = '<button data-step></button>'
      doc.querySelector<HTMLElement>('[data-step]')!.getBoundingClientRect = () => rectAt(100, 40, 30, 30)
      Object.defineProperty(card.querySelector('iframe')!, 'contentDocument', { value: doc, configurable: true })
      pin('A').dispatchEvent(new Event('pointerenter'))
      expect(card.querySelectorAll('.mc-frame .mc-doc-highlight')).toHaveLength(1)
      pin('A').dispatchEvent(new Event('pointerleave'))

      // The load re-positions the pin and the open thread follows it.
      loadDocument('<button data-step></button>', { '[data-step]': { x: 100, y: 40, width: 30, height: 30 } })
      expect(at('A')).toEqual({ x: 148, y: 55 })
      expect(popover.hidden).toBe(false)
      expect(placed()).toEqual(expectedFor({ x: 148, y: 55 }, { x: 100, y: 40, width: 30, height: 30 }))

      handle.destroy()
    })

    it('outlines the element while its pin is hovered or focused, and only for pins with a match', async () => {
      const { card, pin, loadDocument, handle } = await mountWithNotes([
        note('A', { target: '[data-step]' }),
        note('B', {}),
        note('C', { x: 50, y: 60, element: { tag: 'button', selector: '[data-step]', rect: { x: 0, y: 0, width: 1, height: 1 } } }),
      ])
      loadDocument('<button data-step></button>', { '[data-step]': { x: 100, y: 40, width: 30, height: 30 } })
      const highlights = () =>
        Array.from(card.querySelectorAll<HTMLElement>('.mc-frame .mc-doc-highlight')).map((h) => [
          h.style.left,
          h.style.top,
          h.style.width,
          h.style.height,
        ])

      pin('A').dispatchEvent(new Event('pointerenter'))
      expect(highlights()).toEqual([['98px', '38px', '34px', '34px']])
      pin('A').dispatchEvent(new Event('pointerleave'))
      expect(highlights()).toEqual([])

      pin('A').dispatchEvent(new Event('focus'))
      expect(highlights()).toHaveLength(1)
      pin('A').dispatchEvent(new Event('blur'))
      expect(highlights()).toEqual([])

      // Screen-wide and click-pinned notes keep their plain pins.
      pin('B').dispatchEvent(new Event('pointerenter'))
      pin('C').dispatchEvent(new Event('pointerenter'))
      expect(highlights()).toEqual([])

      // A re-render under the pointer never leaves a stale outline behind.
      pin('A').dispatchEvent(new Event('pointerenter'))
      card.querySelector('iframe')!.dispatchEvent(new Event('load'))
      expect(highlights()).toEqual([])

      handle.destroy()
    })
  })

  describe('screen docs', () => {
    const rectAt = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect

    const docsPages = (): CanvasPage[] => {
      const pages = structuredClone(PAGES)
      pages[0]!.groups[0]!.items[0]!.docs = [
        { text: '  Entry point after the offer email.  ' },
        { text: 'Seat stepper.', target: '[data-step]' },
        { text: '   ' },
        { text: 'Broken selector stays harmless.', target: '[[bad' },
      ]
      return pages
    }

    const docsOf = (container: HTMLElement, id: string) =>
      container.querySelector<HTMLElement>(`[data-mc-mockup-id="${id}"] .mc-docs`)!

    it('attaches docs to the frame hidden by default, toggles with "d" and the button without reflow, and hides off-page', () => {
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages: docsPages(), stateEndpoint: false })
      const docsBtn = container.querySelector<HTMLButtonElement>('.mc-docs-toggle')!
      const card = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"]')!
      const panel = docsOf(container, 'A.1')

      expect(docsBtn.parentElement!.firstElementChild).toBe(docsBtn)
      expect(docsBtn.hidden).toBe(false)
      expect(docsBtn.getAttribute('aria-pressed')).toBe('false')
      expect(handle.isDocsVisible()).toBe(false)
      expect(panel.hidden).toBe(true)
      expect(panel.parentElement).toBe(card)
      expect(card.dataset.mcDocsOpen).toBeUndefined()
      expect(panel.querySelector('.mc-mockup-id, .mc-mockup-title')).toBeNull()
      const rows = Array.from(panel.querySelectorAll<HTMLElement>('.mc-doc-entry'))
      expect(rows.map((r) => r.textContent)).toEqual([
        'Entry point after the offer email.',
        'Seat stepper.',
        'Broken selector stays harmless.',
      ])
      expect(rows.map((r) => r.dataset.mcDocTarget)).toEqual([undefined, '[data-step]', '[[bad'])

      const snapshot = () => ({
        vp: handle.getViewport(),
        cards: Array.from(container.querySelectorAll<HTMLElement>('.mc-mockup')).map((c) => c.getAttribute('style')),
      })
      const before = snapshot()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))
      expect(handle.isDocsVisible()).toBe(true)
      expect(panel.hidden).toBe(false)
      expect(card.dataset.mcDocsOpen).toBe('true')
      expect(docsBtn.getAttribute('aria-pressed')).toBe('true')
      // Mockups without docs stay closed and keep their rounded frame even when docs are on.
      expect(docsOf(container, 'A.2').hidden).toBe(true)
      expect(container.querySelector<HTMLElement>('[data-mc-mockup-id="A.2"]')!.dataset.mcDocsOpen).toBeUndefined()
      expect(snapshot()).toEqual(before)

      docsBtn.click()
      expect(handle.isDocsVisible()).toBe(false)
      expect(panel.hidden).toBe(true)
      expect(card.dataset.mcDocsOpen).toBeUndefined()
      expect(snapshot()).toEqual(before)

      // Page without docs: no toggle, and "d" is a no-op.
      handle.goTo({ pageId: 'passkeys', animate: false })
      expect(docsBtn.hidden).toBe(true)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))
      expect(handle.isDocsVisible()).toBe(false)

      handle.destroy()
    })

    it('highlights all matches on entry hover and clears on leave, toggle off and page switch', () => {
      const pages = docsPages()
      pages[0]!.groups[1]!.items.push({
        id: 'B.2',
        title: 'Rendered',
        width: 300,
        height: 200,
        render: (host) => {
          host.innerHTML = '<button data-pay></button><button data-pay></button>'
        },
        docs: [{ text: 'Both pay buttons.', target: '[data-pay]' }, { text: 'Plain note.' }],
      })
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages, stateEndpoint: false })
      const card = container.querySelector<HTMLElement>('[data-mc-mockup-id="B.2"]')!
      const frame = card.querySelector<HTMLElement>('.mc-frame')!
      frame.getBoundingClientRect = () => rectAt(0, 0, 300, 200)
      const [p1, p2] = Array.from(card.querySelectorAll<HTMLElement>('[data-pay]'))
      p1!.getBoundingClientRect = () => rectAt(10, 20, 50, 30)
      p2!.getBoundingClientRect = () => rectAt(280, 180, 60, 40)

      const [targeted, plain] = Array.from(card.querySelectorAll<HTMLElement>('.mc-doc-entry'))
      expect(plain!.dataset.mcDocTarget).toBeUndefined()
      plain!.dispatchEvent(new Event('pointerenter'))
      expect(frame.querySelectorAll('.mc-doc-highlight').length).toBe(0)

      // Scale 1 here: highlights are padded by 2px and clamped to the 300×200 frame.
      handle.goTo({ pageId: 'checkout', animate: false })
      const scale = handle.getViewport().scale
      p1!.getBoundingClientRect = () => rectAt(10 * scale, 20 * scale, 50 * scale, 30 * scale)
      p2!.getBoundingClientRect = () => rectAt(280 * scale, 180 * scale, 60 * scale, 40 * scale)
      targeted!.dispatchEvent(new Event('pointerenter'))
      const boxes = Array.from(frame.querySelectorAll<HTMLElement>('.mc-doc-highlight')).map((el) => ({
        left: el.style.left,
        top: el.style.top,
        width: el.style.width,
        height: el.style.height,
      }))
      expect(boxes).toEqual([
        { left: '8px', top: '18px', width: '54px', height: '34px' },
        { left: '278px', top: '178px', width: '22px', height: '22px' },
      ])
      targeted!.dispatchEvent(new Event('pointerleave'))
      expect(frame.querySelectorAll('.mc-doc-highlight').length).toBe(0)

      targeted!.dispatchEvent(new Event('pointerenter'))
      expect(frame.querySelectorAll('.mc-doc-highlight').length).toBe(2)
      handle.setDocsVisible(false)
      expect(frame.querySelectorAll('.mc-doc-highlight').length).toBe(0)
      handle.setDocsVisible(true)

      // Invalid selector on A.1 highlights nothing and throws nothing.
      const broken = docsOf(container, 'A.1').querySelectorAll<HTMLElement>('.mc-doc-entry')[2]!
      expect(() => broken.dispatchEvent(new Event('pointerenter'))).not.toThrow()
      expect(container.querySelectorAll('.mc-doc-highlight').length).toBe(0)

      targeted!.dispatchEvent(new Event('pointerenter'))
      expect(frame.querySelectorAll('.mc-doc-highlight').length).toBe(2)
      handle.goTo({ pageId: 'passkeys', animate: false })
      expect(container.querySelectorAll('.mc-doc-highlight').length).toBe(0)

      handle.destroy()
    })

    it('highlights matches inside a same-origin iframe document', () => {
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages: docsPages(), stateEndpoint: false })
      const card = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"]')!
      // Stand in for the loaded same-origin mockup document.
      const doc = document.implementation.createHTMLDocument('mockup')
      Object.defineProperty(card.querySelector('iframe')!, 'contentDocument', { value: doc })
      doc.body.innerHTML = '<button data-step></button>'
      doc.querySelector<HTMLElement>('[data-step]')!.getBoundingClientRect = () => rectAt(100, 40, 30, 30)

      card.querySelectorAll<HTMLElement>('.mc-doc-entry')[1]!.dispatchEvent(new Event('pointerenter'))
      const hl = card.querySelector<HTMLElement>('.mc-frame .mc-doc-highlight')!
      expect([hl.style.left, hl.style.top, hl.style.width, hl.style.height]).toEqual(['98px', '38px', '34px', '34px'])

      handle.destroy()
    })

    it('keeps text selectable on pointerdown and only lets an overflowing list take the wheel', () => {
      const container = document.getElementById('root')!
      const handle = mountMockupCanvas(container, { pages: docsPages(), stateEndpoint: false })
      const rootEl = container.querySelector<HTMLElement>('.mc-root')!
      const list = docsOf(container, 'A.1').querySelector<HTMLElement>('.mc-docs-list')!
      const entry = list.querySelector<HTMLElement>('.mc-doc-entry')!

      entry.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
      expect(rootEl.dataset.mcDragging).toBeUndefined()
      rootEl.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
      expect(rootEl.dataset.mcDragging).toBe('true')
      rootEl.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }))

      // Fits: the wheel pans the canvas.
      const vp = handle.getViewport()
      const pan = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true })
      entry.dispatchEvent(pan)
      expect(pan.defaultPrevented).toBe(true)
      expect(handle.getViewport()).not.toEqual(vp)

      // Overflows: native scroll, canvas stays put; Cmd/Ctrl still zooms the canvas.
      Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 900 })
      Object.defineProperty(list, 'clientHeight', { configurable: true, value: 500 })
      const vp2 = handle.getViewport()
      const scroll = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true })
      entry.dispatchEvent(scroll)
      expect(scroll.defaultPrevented).toBe(false)
      expect(handle.getViewport()).toEqual(vp2)
      const zoom = new WheelEvent('wheel', { deltaY: 40, ctrlKey: true, bubbles: true, cancelable: true })
      entry.dispatchEvent(zoom)
      expect(zoom.defaultPrevented).toBe(true)
      expect(handle.getViewport().scale).not.toBe(vp2.scale)

      handle.destroy()
    })

    it('setPages() updates docs in place without reloading the iframe', () => {
      const container = document.getElementById('root')!
      const pages = docsPages()
      const handle = mountMockupCanvas(container, { pages, stateEndpoint: false })
      const iframe = container.querySelector('[data-mc-mockup-id="A.1"] iframe')
      const src = iframe!.getAttribute('src')

      pages[0]!.groups[0]!.items[0]!.docs = [{ text: 'Rewritten.' }]
      handle.setPages(pages)
      expect(container.querySelector('[data-mc-mockup-id="A.1"] iframe')).toBe(iframe)
      expect(iframe!.getAttribute('src')).toBe(src)
      expect(
        Array.from(docsOf(container, 'A.1').querySelectorAll('.mc-doc-entry')).map((r) => r.textContent),
      ).toEqual(['Rewritten.'])

      // Docs added to another mockup stay hidden by default and appear once docs are enabled;
      // removing all docs hides the panels and the toggle.
      pages[0]!.groups[0]!.items[1]!.docs = [{ text: 'Mobile note.' }]
      handle.setPages(pages)
      expect(docsOf(container, 'A.2').hidden).toBe(true)
      handle.setDocsVisible(true)
      expect(docsOf(container, 'A.2').hidden).toBe(false)
      for (const item of pages[0]!.groups[0]!.items) delete item.docs
      handle.setPages(pages)
      expect(docsOf(container, 'A.1').hidden).toBe(true)
      expect(docsOf(container, 'A.2').hidden).toBe(true)
      expect(container.querySelector<HTMLButtonElement>('.mc-docs-toggle')!.hidden).toBe(true)
      expect(container.querySelector('[data-mc-mockup-id="A.1"] iframe')).toBe(iframe)

      handle.destroy()
    })

    describe('per-mockup docs toggle', () => {
      const btnOf = (container: HTMLElement, id: string) =>
        container.querySelector<HTMLButtonElement>(`[data-mc-mockup-id="${id}"] .mc-mockup-docs-btn`)!
      const twoDocsPages = (): CanvasPage[] => {
        const pages = docsPages()
        pages[0]!.groups[1]!.items[0]!.docs = [{ text: 'Card note.' }]
        return pages
      }
      const press = (el: Element) => el.getAttribute('aria-pressed')

      it('shows the indicator right after the ID only on mockups with docs', () => {
        const container = document.getElementById('root')!
        const handle = mountMockupCanvas(container, { pages: docsPages(), stateEndpoint: false })

        for (const id of ['A.1', 'A.2', 'B.1']) {
          const meta = container.querySelector<HTMLElement>(`[data-mc-mockup-id="${id}"] .mc-mockup-meta`)!
          const btn = btnOf(container, id)
          expect(meta.firstElementChild!.classList.contains('mc-mockup-id')).toBe(true)
          expect(meta.firstElementChild!.nextElementSibling).toBe(btn)
          expect(btn.nextElementSibling!.classList.contains('mc-mockup-title')).toBe(true)
          expect(btn.type).toBe('button')
          expect(btn.dataset.mcInteractive).toBe('true')
          expect(btn.getAttribute('aria-label')).toBe(`${id} docs`)
          expect(btn.querySelector('svg')).not.toBeNull()
        }
        expect(btnOf(container, 'A.1').hidden).toBe(false)
        expect(press(btnOf(container, 'A.1'))).toBe('false')
        expect(btnOf(container, 'A.2').hidden).toBe(true)
        expect(btnOf(container, 'B.1').hidden).toBe(true)

        // Indicator stays visible and marks pressed once docs are opened.
        handle.setDocsVisible(true)
        expect(btnOf(container, 'A.1').hidden).toBe(false)
        expect(press(btnOf(container, 'A.1'))).toBe('true')

        handle.destroy()
      })

      it("toggles only that mockup's docs without reflow, drag or a stale highlight", () => {
        const container = document.getElementById('root')!
        const handle = mountMockupCanvas(container, { pages: twoDocsPages(), stateEndpoint: false })
        const rootEl = container.querySelector<HTMLElement>('.mc-root')!
        const btn = btnOf(container, 'A.1')
        const card = container.querySelector<HTMLElement>('[data-mc-mockup-id="A.1"]')!
        const frame = card.querySelector<HTMLElement>('.mc-frame')!
        const iframe = card.querySelector('iframe')
        frame.getBoundingClientRect = () => rectAt(0, 0, 900, 560)
        const doc = document.implementation.createHTMLDocument('mockup')
        Object.defineProperty(iframe!, 'contentDocument', { value: doc })
        doc.body.innerHTML = '<button data-step></button>'
        doc.querySelector<HTMLElement>('[data-step]')!.getBoundingClientRect = () => rectAt(100, 40, 30, 30)

        expect(press(btn)).toBe('false')
        expect(btn.title).toBe('Show docs')
        expect(docsOf(container, 'A.1').hidden).toBe(true)
        expect(docsOf(container, 'B.1').hidden).toBe(true)

        btn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
        expect(rootEl.dataset.mcDragging).toBeUndefined()

        const snapshot = () => ({
          vp: handle.getViewport(),
          cards: Array.from(container.querySelectorAll<HTMLElement>('.mc-mockup')).map((c) => c.getAttribute('style')),
        })
        const before = snapshot()
        btn.click()
        expect(docsOf(container, 'A.1').hidden).toBe(false)
        expect(card.dataset.mcDocsOpen).toBe('true')
        expect(press(btn)).toBe('true')
        expect(btn.title).toBe('Hide docs')
        expect(docsOf(container, 'B.1').hidden).toBe(true)
        expect(press(btnOf(container, 'B.1'))).toBe('false')
        expect(snapshot()).toEqual(before)
        expect(card.querySelector('iframe')).toBe(iframe)

        card.querySelectorAll<HTMLElement>('.mc-doc-entry')[1]!.dispatchEvent(new Event('pointerenter'))
        expect(frame.querySelectorAll('.mc-doc-highlight').length).toBe(1)

        btn.click()
        expect(docsOf(container, 'A.1').hidden).toBe(true)
        expect(card.dataset.mcDocsOpen).toBeUndefined()
        expect(frame.querySelectorAll('.mc-doc-highlight').length).toBe(0)
        expect(press(btn)).toBe('false')
        expect(btn.title).toBe('Show docs')
        expect(snapshot()).toEqual(before)

        handle.destroy()
      })

      it('works with the global toggle and "d": any open panel hides all, all closed opens all', () => {
        const container = document.getElementById('root')!
        const handle = mountMockupCanvas(container, { pages: twoDocsPages(), stateEndpoint: false })
        const docsBtn = container.querySelector<HTMLButtonElement>('.mc-docs-toggle')!
        const d = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))
        const openIds = () => ['A.1', 'B.1'].filter((id) => !docsOf(container, id).hidden)

        // Starts off by default; open one mockup: the global toggle reads as on, and one click hides it again.
        expect(openIds()).toEqual([])
        expect(press(docsBtn)).toBe('false')
        btnOf(container, 'B.1').click()
        expect(openIds()).toEqual(['B.1'])
        expect(press(docsBtn)).toBe('true')
        expect(handle.isDocsVisible()).toBe(false)
        docsBtn.click()
        expect(openIds()).toEqual([])
        expect(press(docsBtn)).toBe('false')
        expect(press(btnOf(container, 'B.1'))).toBe('false')

        // Global on, close every panel one by one: a single "d" opens all of them.
        d()
        expect(openIds()).toEqual(['A.1', 'B.1'])
        btnOf(container, 'A.1').click()
        expect(press(docsBtn)).toBe('true')
        btnOf(container, 'B.1').click()
        expect(openIds()).toEqual([])
        expect(press(docsBtn)).toBe('false')
        d()
        expect(openIds()).toEqual(['A.1', 'B.1'])
        expect(press(docsBtn)).toBe('true')
        expect(press(btnOf(container, 'A.1'))).toBe('true')

        // One individually opened panel while global is off: "d" hides it.
        d()
        btnOf(container, 'A.1').click()
        expect(openIds()).toEqual(['A.1'])
        d()
        expect(openIds()).toEqual([])

        handle.destroy()
      })

      it('keeps a mockup choice across page switches, scoped per page, until the global toggle resets it', () => {
        const pages = twoDocsPages()
        // Same mockup ID reused on another page.
        pages[1]!.groups[0]!.items.push({ id: 'A.1', title: 'Reused', width: 300, height: 200, src: '?r', docs: [{ text: 'Other page.' }] })
        const container = document.getElementById('root')!
        const handle = mountMockupCanvas(container, { pages, stateEndpoint: false })

        btnOf(container, 'A.1').click()
        expect(docsOf(container, 'A.1').hidden).toBe(false)

        handle.goTo({ pageId: 'passkeys', animate: false })
        expect(docsOf(container, 'A.1').hidden).toBe(true)
        expect(press(btnOf(container, 'A.1'))).toBe('false')

        handle.goTo({ pageId: 'checkout', animate: false })
        expect(docsOf(container, 'A.1').hidden).toBe(false)
        expect(docsOf(container, 'B.1').hidden).toBe(true)

        // Global toggle on then off resets every per-mockup choice.
        handle.setDocsVisible(true)
        handle.setDocsVisible(false)
        expect(docsOf(container, 'A.1').hidden).toBe(true)

        handle.destroy()
      })

      it('setPages() shows and hides the indicator live and drops stale choices without reloading', () => {
        const container = document.getElementById('root')!
        const pages = docsPages()
        const handle = mountMockupCanvas(container, { pages, stateEndpoint: false })
        const iframe = container.querySelector('[data-mc-mockup-id="A.2"] iframe')
        const src = iframe!.getAttribute('src')

        // Added docs reveal the indicator and follow the global default (off by default, on once enabled).
        pages[0]!.groups[0]!.items[1]!.docs = [{ text: 'Mobile note.' }]
        handle.setPages(pages)
        expect(btnOf(container, 'A.2').hidden).toBe(false)
        expect(docsOf(container, 'A.2').hidden).toBe(true)

        handle.setDocsVisible(true)
        pages[0]!.groups[1]!.items[0]!.docs = [{ text: 'Card note.' }]
        handle.setPages(pages)
        expect(btnOf(container, 'B.1').hidden).toBe(false)
        expect(docsOf(container, 'B.1').hidden).toBe(false)

        // Removing docs hides indicator and panel and forgets the choice.
        handle.setDocsVisible(false)
        btnOf(container, 'A.2').click()
        expect(docsOf(container, 'A.2').hidden).toBe(false)
        delete pages[0]!.groups[0]!.items[1]!.docs
        handle.setPages(pages)
        expect(btnOf(container, 'A.2').hidden).toBe(true)
        expect(docsOf(container, 'A.2').hidden).toBe(true)

        pages[0]!.groups[0]!.items[1]!.docs = [{ text: 'Back again.' }]
        handle.setPages(pages)
        expect(btnOf(container, 'A.2').hidden).toBe(false)
        expect(docsOf(container, 'A.2').hidden).toBe(true)
        expect(press(btnOf(container, 'A.2'))).toBe('false')

        expect(container.querySelector('[data-mc-mockup-id="A.2"] iframe')).toBe(iframe)
        expect(iframe!.getAttribute('src')).toBe(src)

        // Removing a mockup and re-adding it with the same ID forgets its open choice.
        btnOf(container, 'A.1').click()
        expect(docsOf(container, 'A.1').hidden).toBe(false)
        const removed = pages[0]!.groups[0]!.items.shift()!
        handle.setPages(pages)
        pages[0]!.groups[0]!.items.unshift(removed)
        handle.setPages(pages)
        expect(docsOf(container, 'A.1').hidden).toBe(true)
        expect(press(btnOf(container, 'A.1'))).toBe('false')

        handle.destroy()
      })
    })
  })

  it('styles docs panels flush to the frame with opaque surface fills and no blur', () => {
    expect(stylesCss).toMatch(/\.mc-docs \{[^}]*right: 100%;[^}]*width: 248px;[^}]*height: calc\(100% - 34px\);/)
    expect(stylesCss).toMatch(/\.mc-docs \{[^}]*background: var\(--mc-surface\);/)
    expect(stylesCss).toMatch(/\.mc-doc-entry\[data-mc-doc-target\]:hover \{[^}]*background: var\(--mc-surface-muted\);/)
    expect(stylesCss).not.toContain('--mc-docs-bg')
    expect(stylesCss).not.toContain('--mc-docs-hover')
    expect(stylesCss).not.toMatch(/backdrop-filter/i)
  })

  it('contains zero blur() calls anywhere in styles.css', () => {
    expect(stylesCss).toContain('.mc-root')
    expect(stylesCss).not.toMatch(/blur\s*\(/i)
  })
})
