import type { CanvasNote, Rect } from './types.js';
/**
 * Floating note popover: the bare note input or the reply thread, its temporary drag gesture,
 * and the pure placement geometry. The canvas owns note state and decides where it sits.
 */
export interface PopoverSize {
    width: number;
    height: number;
}
export interface PopoverPoint {
    left: number;
    top: number;
}
/**
 * Place the popover next to the targeted element without covering it or its pin: try the four
 * sides of the element, pushed past the pin when it sits outside the element (clamped into the
 * viewport), and take the one covering element and pin least, then the one closest to the pin. When every side still covers the element (it fills the view), also
 * try the four sides of the pin and take the one covering the pin least, then the closest.
 * All coordinates are root-local screen pixels.
 */
export declare function computePopoverPosition(input: {
    elementRect: Rect;
    pin: {
        x: number;
        y: number;
    };
    popover: PopoverSize;
    viewport: PopoverSize;
}): PopoverPoint;
/** Keep a dragged popover fully inside the viewport. */
export declare function clampDraggedPosition(pos: PopoverPoint, popover: PopoverSize, viewport: PopoverSize): PopoverPoint;
export interface NotePopoverCallbacks {
    /** Bare input submitted (`↵` / Enter). */
    onSave(text: string): void;
    /** Bare `×` pressed. */
    onDelete(): void;
    /** Thread `✓` pressed. */
    onResolve(): void;
    /** Non-empty follow-up submitted from the thread. */
    onReply(text: string): void;
    /** Escape pressed inside the popover. */
    onClose(): void;
    /** The user dragged the popover to `pos` (already clamped). */
    onDrag(pos: PopoverPoint): void;
    /** Current canvas viewport size in px. */
    getViewportSize(): PopoverSize;
}
export interface NotePopover {
    readonly el: HTMLElement;
    /** Show the bare note input with `text`; `removable` shows the `×`. */
    showBare(text: string, removable: boolean): void;
    /** Show the reply thread of a note that has replies. */
    showThread(note: CanvasNote): void;
    hide(): void;
    isOpen(): boolean;
    /** Rendered size, with a fallback when layout is unavailable. */
    size(): PopoverSize;
    place(pos: PopoverPoint): void;
}
export declare function createNotePopover(callbacks: NotePopoverCallbacks): NotePopover;
//# sourceMappingURL=note-popover.d.ts.map