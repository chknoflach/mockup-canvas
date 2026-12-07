import type { MockupDocEntry, Rect } from './types.js';
/** Hard cap per doc entry: longer text is cut to this many characters, ending in "…". */
export declare const MAX_DOC_ENTRY_CHARS = 160;
/** Trim text and targets, drop empty entries, and cap each text at MAX_DOC_ENTRY_CHARS. */
export declare function normalizeDocEntries(entries: readonly MockupDocEntry[] | undefined): MockupDocEntry[];
/**
 * Mockup-local rects of every element matching `selector` inside a mockup (same-origin iframe
 * document or direct DOM renderer), using the same coordinate math as `inspectMockupElement`.
 * Rects are clipped to scrolling ancestors so items scrolled out of view yield empty rects.
 * Returns an empty list for invalid selectors, cross-origin or unloaded iframes, and no matches.
 */
export declare function resolveDocTargetRects(options: {
    selector: string;
    frameEl: HTMLElement;
    iframe?: HTMLIFrameElement;
    contentHost?: HTMLElement;
    scale: number;
}): Rect[];
/**
 * Pad an element rect for its highlight and clamp it to the frame; null when the element has no
 * size or lies fully outside the frame (e.g. hidden or scrolled away).
 */
export declare function docHighlightRect(rect: Rect, frameWidth: number, frameHeight: number): Rect | null;
//# sourceMappingURL=docs.d.ts.map