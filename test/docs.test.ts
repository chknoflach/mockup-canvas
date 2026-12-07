// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { docHighlightRect, MAX_DOC_ENTRY_CHARS, normalizeDocEntries, resolveDocTargetRects } from '../src/docs'

const rectAt = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect

describe('normalizeDocEntries', () => {
  it('trims, drops empty entries and targets, and caps text at 160 characters', () => {
    const long = 'x'.repeat(200)
    const exact = 'y'.repeat(MAX_DOC_ENTRY_CHARS)
    const out = normalizeDocEntries([
      { text: '  Hello  ', target: '  [data-a]  ' },
      { text: '   ' },
      { text: 'No target', target: '   ' },
      { text: long },
      { text: exact },
    ])
    expect(MAX_DOC_ENTRY_CHARS).toBe(160)
    expect(out).toEqual([
      { text: 'Hello', target: '[data-a]' },
      { text: 'No target' },
      { text: `${'x'.repeat(159)}…` },
      { text: exact },
    ])
    expect(out[2]!.text.length).toBe(160)
    expect(normalizeDocEntries(undefined)).toEqual([])
  })
})

describe('resolveDocTargetRects', () => {
  it('maps matches in a direct DOM renderer to mockup-local rects at the current scale', () => {
    const frameEl = document.createElement('div')
    const contentHost = document.createElement('div')
    contentHost.innerHTML = '<button class="a"></button><button class="a"></button>'
    frameEl.appendChild(contentHost)
    frameEl.getBoundingClientRect = () => rectAt(100, 50, 400, 300)
    const [b1, b2] = Array.from(contentHost.querySelectorAll('button'))
    b1!.getBoundingClientRect = () => rectAt(120, 70, 40, 20)
    b2!.getBoundingClientRect = () => rectAt(200, 90, 60, 30)

    expect(resolveDocTargetRects({ selector: '.a', frameEl, contentHost, scale: 2 })).toEqual([
      { x: 10, y: 10, width: 20, height: 10 },
      { x: 50, y: 20, width: 30, height: 15 },
    ])
    expect(resolveDocTargetRects({ selector: '.missing', frameEl, contentHost, scale: 2 })).toEqual([])
    expect(resolveDocTargetRects({ selector: '[[bad', frameEl, contentHost, scale: 2 })).toEqual([])
  })

  it('clips matches to scrolling ancestors so items scrolled out of view get empty rects', () => {
    const frameEl = document.createElement('div')
    const contentHost = document.createElement('div')
    contentHost.innerHTML = '<div class="list" style="overflow-y: auto"><p></p><p></p><p></p></div>'
    frameEl.appendChild(contentHost)
    document.body.appendChild(frameEl)
    frameEl.getBoundingClientRect = () => rectAt(0, 0, 400, 300)
    contentHost.querySelector<HTMLElement>('.list')!.getBoundingClientRect = () => rectAt(0, 100, 400, 100)
    const rows = Array.from(contentHost.querySelectorAll('p'))
    rows.forEach((row, idx) => {
      row.getBoundingClientRect = () => rectAt(0, 100 + idx * 60, 400, 60)
    })

    expect(resolveDocTargetRects({ selector: 'p', frameEl, contentHost, scale: 1 })).toEqual([
      { x: 0, y: 100, width: 400, height: 60 },
      { x: 0, y: 160, width: 400, height: 40 },
      { x: 0, y: 220, width: 400, height: 0 },
    ])
    frameEl.remove()
  })

  it('reads iframe documents directly and fails gracefully without one', () => {
    const frameEl = document.createElement('div')
    const iframe = document.createElement('iframe')
    frameEl.appendChild(iframe)
    document.body.appendChild(frameEl)
    const doc = iframe.contentDocument!
    doc.body.innerHTML = '<a id="go"></a>'
    doc.getElementById('go')!.getBoundingClientRect = () => rectAt(12.4, 30.6, 80, 24)

    expect(resolveDocTargetRects({ selector: '#go', frameEl, iframe, scale: 0.5 })).toEqual([
      { x: 12, y: 31, width: 80, height: 24 },
    ])
    expect(resolveDocTargetRects({ selector: ':::', frameEl, iframe, scale: 1 })).toEqual([])

    // Cross-origin / unloaded: no document to query.
    const blocked = document.createElement('iframe')
    Object.defineProperty(blocked, 'contentDocument', { get: () => null })
    expect(resolveDocTargetRects({ selector: '#go', frameEl, iframe: blocked, scale: 1 })).toEqual([])
    frameEl.remove()
  })
})

describe('docHighlightRect', () => {
  it('pads by 2px, clamps to the frame, and skips empty or off-frame elements', () => {
    expect(docHighlightRect({ x: 10, y: 10, width: 20, height: 10 }, 300, 200)).toEqual({
      x: 8,
      y: 8,
      width: 24,
      height: 14,
    })
    expect(docHighlightRect({ x: 0, y: 190, width: 400, height: 40 }, 300, 200)).toEqual({
      x: 0,
      y: 188,
      width: 300,
      height: 12,
    })
    expect(docHighlightRect({ x: 0, y: 0, width: 0, height: 0 }, 300, 200)).toBeNull()
    expect(docHighlightRect({ x: 0, y: 220, width: 400, height: 0 }, 300, 400)).toBeNull()
    expect(docHighlightRect({ x: 10, y: 400, width: 20, height: 10 }, 300, 200)).toBeNull()
  })
})
