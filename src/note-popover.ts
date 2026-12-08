import type { CanvasNote, Rect } from './types.js'

/**
 * Floating note popover: the bare note input or the reply thread, its temporary drag gesture,
 * and the pure placement geometry. The canvas owns note state and decides where it sits.
 */

export interface PopoverSize {
  width: number
  height: number
}

export interface PopoverPoint {
  left: number
  top: number
}

const ENTER_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M13 3.5v4a2 2 0 0 1-2 2H3.5" />
  <path d="M6.5 6.5 3.5 9.5l3 3" />
</svg>`

const CHECK_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M3 8.5 6.5 12 13 4.5" />
</svg>`

/** Gap between the popover and the targeted element. */
const ELEMENT_GAP = 12
/** Gap between the popover and the pin when the element cannot be avoided. */
const PIN_GAP = 18
/** Box around the pin the popover should not cover. */
const PIN_BOX = 28
/** Placement margins: sides/bottom, and top (clears the top controls). */
const EDGE_MARGIN = 16
const TOP_MARGIN = 60
/** Dragging may go closer to the edges than automatic placement. */
const DRAG_MARGIN = 8
/** Pointer travel before a press inside the bare input turns into a drag. */
const DRAG_THRESHOLD = 4
/** Band along the bare popover's border that drags even when it holds text. */
const DRAG_EDGE = 10
/** Fallback sizes when layout is unavailable (e.g. jsdom). */
const BARE_SIZE: PopoverSize = { width: 260, height: 84 }
const THREAD_SIZE: PopoverSize = { width: 284, height: 160 }

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

function distanceToRect(point: { x: number; y: number }, rect: Rect): number {
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width))
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height))
  return Math.hypot(dx, dy)
}

/**
 * Place the popover next to the targeted element without covering it or its pin: try the four
 * sides of the element, pushed past the pin when it sits outside the element (clamped into the
 * viewport), and take the one covering element and pin least, then the one closest to the pin. When every side still covers the element (it fills the view), also
 * try the four sides of the pin and take the one covering the pin least, then the closest.
 * All coordinates are root-local screen pixels.
 */
export function computePopoverPosition(input: {
  elementRect: Rect
  pin: { x: number; y: number }
  popover: PopoverSize
  viewport: PopoverSize
}): PopoverPoint {
  const { elementRect: el, pin, popover, viewport } = input
  const { width: w, height: h } = popover

  const place = (x: number, y: number): Rect => ({
    x: clamp(x, EDGE_MARGIN, viewport.width - w - EDGE_MARGIN),
    y: clamp(y, TOP_MARGIN, viewport.height - h - EDGE_MARGIN),
    width: w,
    height: h,
  })

  const pick = (candidates: Rect[], cover: (c: Rect) => number): Rect => {
    let best = candidates[0]!
    let bestScore = [Infinity, Infinity]
    for (const c of candidates) {
      const score = [cover(c), distanceToRect(pin, c)]
      if (score[0]! < bestScore[0]! || (score[0] === bestScore[0] && score[1]! < bestScore[1]!)) {
        best = c
        bestScore = score
      }
    }
    return best
  }

  const pinBox = { x: pin.x - PIN_BOX / 2, y: pin.y - PIN_BOX / 2, width: PIN_BOX, height: PIN_BOX }
  const half = PIN_BOX / 2
  const besideElement = [
    place(Math.max(el.x + el.width, pin.x + half) + ELEMENT_GAP, pin.y - h / 2),
    place(Math.min(el.x, pin.x - half) - w - ELEMENT_GAP, pin.y - h / 2),
    place(pin.x - w / 2, Math.max(el.y + el.height, pin.y + half) + ELEMENT_GAP),
    place(pin.x - w / 2, Math.min(el.y, pin.y - half) - h - ELEMENT_GAP),
  ]
  const elementAndPin = (c: Rect): number => overlapArea(c, el) + overlapArea(c, pinBox)

  let chosen = pick(besideElement, elementAndPin)
  if (overlapArea(chosen, el) > 0) {
    const besidePin = [
      place(pin.x + PIN_GAP, pin.y - h / 2),
      place(pin.x - w - PIN_GAP, pin.y - h / 2),
      place(pin.x - w / 2, pin.y + PIN_GAP),
      place(pin.x - w / 2, pin.y - h - PIN_GAP),
    ]
    chosen = pick([...besideElement, ...besidePin], (c) => overlapArea(c, pinBox))
  }
  return { left: Math.round(chosen.x), top: Math.round(chosen.y) }
}

/** Keep a dragged popover fully inside the viewport. */
export function clampDraggedPosition(pos: PopoverPoint, popover: PopoverSize, viewport: PopoverSize): PopoverPoint {
  return {
    left: Math.round(clamp(pos.left, DRAG_MARGIN, viewport.width - popover.width - DRAG_MARGIN)),
    top: Math.round(clamp(pos.top, DRAG_MARGIN, viewport.height - popover.height - DRAG_MARGIN)),
  }
}

export interface NotePopoverCallbacks {
  /** Bare input submitted (`↵` / Enter). */
  onSave(text: string): void
  /** Bare `×` pressed. */
  onDelete(): void
  /** Thread `✓` pressed. */
  onResolve(): void
  /** Non-empty follow-up submitted from the thread. */
  onReply(text: string): void
  /** Escape pressed inside the popover. */
  onClose(): void
  /** The user dragged the popover to `pos` (already clamped). */
  onDrag(pos: PopoverPoint): void
  /** Current canvas viewport size in px. */
  getViewportSize(): PopoverSize
}

export interface NotePopover {
  readonly el: HTMLElement
  /** Show the bare note input with `text`; `removable` shows the `×`. */
  showBare(text: string, removable: boolean): void
  /** Show the reply thread of a note that has replies. */
  showThread(note: CanvasNote): void
  hide(): void
  isOpen(): boolean
  /** Rendered size, with a fallback when layout is unavailable. */
  size(): PopoverSize
  place(pos: PopoverPoint): void
}

function iconButton(className: string, label: string, title: string, svg: string): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = className
  btn.setAttribute('aria-label', label)
  btn.title = title
  btn.innerHTML = svg
  return btn
}

/** Messages in thread order: the initial note text (when present), then every reply. */
function threadMessages(note: CanvasNote): Array<{ author: 'agent' | 'user'; text: string }> {
  const initial = note.text ? [{ author: 'user' as const, text: note.text }] : []
  return [...initial, ...(note.replies ?? [])]
}

export function createNotePopover(callbacks: NotePopoverCallbacks): NotePopover {
  const el = document.createElement('div')
  el.className = 'mc-note-popover'
  el.dataset.mcInteractive = 'true'
  el.hidden = true

  // Bare view: just the input, `×` top-right and `↵` bottom-right.
  const bare = document.createElement('div')
  bare.className = 'mc-note-bare'
  const input = document.createElement('textarea')
  input.className = 'mc-note-input'
  input.placeholder = 'Note (optional)…'
  input.rows = 3
  const deleteBtn = document.createElement('button')
  deleteBtn.type = 'button'
  deleteBtn.className = 'mc-note-delete'
  deleteBtn.setAttribute('aria-label', 'Remove note')
  deleteBtn.title = 'Remove note'
  deleteBtn.textContent = '×'
  const saveBtn = iconButton('mc-note-submit', 'Save note', 'Save note (Enter)', ENTER_ICON_SVG)
  bare.append(input, deleteBtn, saveBtn)

  // Thread view: messages divided by lines, then the follow-up input.
  const card = document.createElement('div')
  card.className = 'mc-note-card'
  const thread = document.createElement('div')
  thread.className = 'mc-note-thread'
  const replyRow = document.createElement('div')
  replyRow.className = 'mc-note-reply'
  const replyInput = document.createElement('textarea')
  replyInput.className = 'mc-note-reply-input'
  replyInput.placeholder = 'Reply…'
  replyInput.rows = 1
  const replyBtn = iconButton('mc-note-submit mc-note-reply-submit', 'Send reply', 'Send reply (Enter)', ENTER_ICON_SVG)
  const resolveBtn = iconButton('mc-note-resolve', 'Resolve note', 'Resolve', CHECK_ICON_SVG)
  replyRow.append(replyInput, replyBtn)
  card.append(thread, replyRow)

  el.append(bare, card)

  let view: 'bare' | 'thread' = 'bare'

  const focusLater = (target: HTMLTextAreaElement) => {
    target.focus({ preventScroll: true })
    target.setSelectionRange(target.value.length, target.value.length)
    queueMicrotask(() => {
      if (!el.hidden && target.isConnected && !target.closest('[hidden]')) target.focus({ preventScroll: true })
    })
  }

  const setView = (next: 'bare' | 'thread') => {
    view = next
    el.dataset.mcNoteView = next
    bare.hidden = next !== 'bare'
    card.hidden = next !== 'thread'
    el.hidden = false
  }

  const submitReply = () => {
    const text = replyInput.value.trim()
    if (text) callbacks.onReply(text)
  }

  const onTextareaKeyDown = (submit: () => void) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      submit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      callbacks.onClose()
    }
  }

  saveBtn.addEventListener('click', () => callbacks.onSave(input.value.trim()))
  deleteBtn.addEventListener('click', () => callbacks.onDelete())
  input.addEventListener('keydown', onTextareaKeyDown(() => callbacks.onSave(input.value.trim())))
  replyBtn.addEventListener('click', submitReply)
  replyInput.addEventListener('keydown', onTextareaKeyDown(submitReply))
  resolveBtn.addEventListener('click', () => callbacks.onResolve())

  const size = (): PopoverSize => {
    const fallback = view === 'thread' ? THREAD_SIZE : BARE_SIZE
    return { width: el.offsetWidth || fallback.width, height: el.offsetHeight || fallback.height }
  }

  const place = (pos: PopoverPoint) => {
    el.style.left = `${Math.round(pos.left)}px`
    el.style.top = `${Math.round(pos.top)}px`
  }

  // Temporary drag: anywhere outside buttons and inputs; inside the bare input only along its
  // border band or while it is empty, and only after the pointer travels (a click still focuses,
  // a drag inside text still selects).
  let drag: {
    pointerId: number
    startX: number
    startY: number
    originLeft: number
    originTop: number
    active: boolean
  } | null = null

  const capture = (pointerId: number) => {
    try {
      el.setPointerCapture?.(pointerId)
    } catch {
      // Synthetic events in tests may not have an active pointer.
    }
  }

  const detachWindowDrag = () => {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', endDrag)
    window.removeEventListener('pointercancel', endDrag)
  }

  const clearDrag = () => {
    if (drag) {
      try {
        if (el.hasPointerCapture?.(drag.pointerId)) el.releasePointerCapture(drag.pointerId)
      } catch {
        // Ignore: capture may already be gone.
      }
    }
    drag = null
    delete el.dataset.mcDragging
    detachWindowDrag()
  }

  const startDragging = () => {
    if (!drag) return
    drag.active = true
    el.dataset.mcDragging = 'true'
    capture(drag.pointerId)
    // Drop any selection the press started in the input.
    input.setSelectionRange(input.selectionEnd, input.selectionEnd)
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return
    const target = e.target
    if (target.closest('button')) return
    // Let classic scrollbars on a long thread be dragged without moving the popover.
    if (target === thread && thread.scrollHeight > thread.clientHeight) {
      const tr = thread.getBoundingClientRect()
      if (e.clientX >= tr.left + thread.clientWidth) return
    }
    const inInput = target.closest('textarea')
    if (inInput) {
      if (inInput !== input) return
      const r = el.getBoundingClientRect()
      const nearEdge =
        e.clientX - r.left < DRAG_EDGE ||
        r.right - e.clientX < DRAG_EDGE ||
        e.clientY - r.top < DRAG_EDGE ||
        r.bottom - e.clientY < DRAG_EDGE
      if (!nearEdge && input.value !== '') return
    }
    // No stopPropagation here: the canvas already ignores presses on interactive overlays, and
    // document-level outside-click handlers (menus) must still see this press.
    clearDrag()
    drag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft: parseFloat(el.style.left) || 0,
      originTop: parseFloat(el.style.top) || 0,
      active: false,
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
    if (!inInput) {
      e.preventDefault()
      startDragging()
    }
  }

  const onPointerMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (!drag.active) {
      if (Math.hypot(dx, dy) <= DRAG_THRESHOLD) return
      startDragging()
    }
    e.preventDefault()
    e.stopPropagation()
    const pos = clampDraggedPosition(
      { left: drag.originLeft + dx, top: drag.originTop + dy },
      size(),
      callbacks.getViewportSize(),
    )
    place(pos)
    callbacks.onDrag(pos)
  }

  const endDrag = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return
    if (drag.active) e.stopPropagation()
    clearDrag()
  }

  el.addEventListener('pointerdown', onPointerDown)

  return {
    el,
    showBare(text, removable) {
      setView('bare')
      input.value = text
      deleteBtn.hidden = !removable
      focusLater(input)
    },
    showThread(note) {
      setView('thread')
      const messages = threadMessages(note).map((m) => {
        const msg = document.createElement('div')
        msg.className = 'mc-note-msg'
        msg.dataset.mcAuthor = m.author
        const text = document.createElement('span')
        text.className = 'mc-note-msg-text'
        text.textContent = m.text
        msg.appendChild(text)
        return msg
      })
      messages[messages.length - 1]?.appendChild(resolveBtn)
      thread.replaceChildren(...messages)
      thread.scrollTop = thread.scrollHeight
      replyInput.value = ''
      focusLater(replyInput)
    },
    hide() {
      el.hidden = true
      clearDrag()
    },
    isOpen: () => !el.hidden,
    size,
    place,
  }
}
