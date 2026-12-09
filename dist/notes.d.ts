import type { CanvasNote, CanvasPersistedState, NoteElementInfo, Rect } from './types.js';
/** Notes that show a pin on the canvas and hold their letter: waiting on the agent or on the user. */
export declare function isVisibleNote(note: CanvasNote): boolean;
/** Convert a 0-based index to spreadsheet-style letters: 0 -> "A", 25 -> "Z", 26 -> "AA". */
export declare function indexToLetter(index: number): string;
/** Pick the next letter not used by a visible note among `notesOnPage` (starts at "A"). */
export declare function nextNoteLetter(notesOnPage: CanvasNote[]): string;
/** A pin centre in mockup-local CSS pixels. */
export interface PinPoint {
    x: number;
    y: number;
}
/** Whether the note keeps its recorded click point (both `x` and `y` are finite numbers). */
export declare function isPixelPinned(note: CanvasNote): note is CanvasNote & PinPoint;
/** The selector naming the element a note is about, or null for a screen-wide note. */
export declare function noteTargetSelector(note: CanvasNote): string | null;
/**
 * Place a selector-anchored pin in clear space beside its element: the first side (right, left,
 * top, bottom) with room inside the frame, near the element's start corner. Without an element
 * (no selector or no visible match) the pin sits in the frame's top-right corner. Pins already in
 * `taken` are stepped around along that side so no two stack on one spot.
 */
export declare function placeAnchoredPin(input: {
    anchor: Rect | null;
    frameWidth: number;
    frameHeight: number;
    taken: readonly PinPoint[];
}): PinPoint;
/** Build a compact, human- and agent-readable CSS selector path for an element. */
export declare function describeElementSelector(el: Element): string;
export interface InspectedTarget {
    element: NoteElementInfo;
    localX: number;
    localY: number;
}
/**
 * Inspect the deepest element inside a mockup frame at viewport coordinates (clientX, clientY).
 * Works for same-origin iframes and direct DOM renderers without mutating the mockup.
 */
export declare function inspectMockupElement(options: {
    frameEl: HTMLElement;
    iframe?: HTMLIFrameElement;
    contentHost?: HTMLElement;
    clientX: number;
    clientY: number;
    scale: number;
}): InspectedTarget | null;
/** Coerce any parsed JSON into a state snapshot (shared by the browser store and the dev server). */
export declare function normalizeState(raw: unknown): CanvasPersistedState;
export interface StateStore {
    /**
     * Read the latest state (server first, falling back to the local cache on transient failure).
     * Queued offline edits are flushed onto the fresh server state first, so a poll never wipes them.
     */
    load(): Promise<CanvasPersistedState>;
    /** Persist a full state snapshot; resolves with the state the server stored (or the input). */
    save(state: CanvasPersistedState): Promise<CanvasPersistedState>;
    /**
     * Serialized read-modify-write: applies `updater` locally at once, then replays it onto the latest
     * server state so concurrent writers (other tabs, agents editing the state file) are never
     * overwritten. While the server is unreachable the edit stays queued and is flushed by a later
     * `mutate()` or `load()`; stale local state is never PUT.
     */
    mutate(updater: (current: CanvasPersistedState) => CanvasPersistedState): Promise<CanvasPersistedState>;
    /**
     * Wait for every queued edit to reach the server. Resolves `true` once none is left pending,
     * `false` when an edit could not be stored (server unreachable, or remote sync turned off).
     */
    flush(): Promise<boolean>;
}
export declare function createStateStore(endpoint: string | false, storageKey?: string): StateStore;
//# sourceMappingURL=notes.d.ts.map