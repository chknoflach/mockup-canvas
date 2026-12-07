export type MockupMode = 'static' | 'active';
export interface MockupItem {
    /** Short unique reference ID shown in the mockup header and used in deep links (e.g. "A.1"). */
    id: string;
    /** 1–2 word title shown next to the ID in the unified mockup header. */
    title: string;
    /** Frame width in CSS pixels (e.g. 390 for mobile, 1280 for desktop). */
    width: number;
    /** Frame height in CSS pixels. */
    height: number;
    /** URL loaded inside an isolated iframe (e.g. "?state=checkout-default"). */
    src?: string;
    /** Optional direct DOM renderer instead of an iframe; may return a cleanup function. */
    render?: (host: HTMLElement) => void | (() => void);
    /** Marks this mockup's number pill as having changes from the last agent turn. */
    changed?: boolean;
    /** Short documentation entries shown in a panel attached to the frame's left edge. */
    docs?: MockupDocEntry[];
    /**
     * An empty cell: it keeps its place in the group's row (its `width` and one column) and nothing
     * is drawn, so the mockups after it line up with the row above. Only `width` is used.
     */
    empty?: boolean;
}
export interface MockupDocEntry {
    /** One plain-text note about the screen (no markup; capped at MAX_DOC_ENTRY_CHARS). */
    text: string;
    /** Optional CSS selector inside the mockup; hovering the entry highlights the matching element(s). */
    target?: string;
}
export interface MockupGroup {
    /** Optional stable ID for the group. */
    id?: string;
    /** Big-type group header describing what this group is about. */
    title: string;
    /** Optional column cap before wrapping mockups to the next row (defaults to a single row). */
    columns?: number;
    /** Mockups belonging to this group. */
    items: MockupItem[];
}
export interface CanvasPage {
    /** URL-safe page slug (e.g. "checkout", "passkeys"). */
    id: string;
    /** Page label shown in the multi-page switcher. */
    title: string;
    /** Logical groups of mockups on this infinite canvas page. */
    groups: MockupGroup[];
}
export interface NoteElementInfo {
    /** Lowercase HTML tag name (e.g. "button", "input", "div"). */
    tag: string;
    /** Compact CSS selector path inside the mockup document. */
    selector: string;
    /** Trimmed visible text content (if any, capped for readability). */
    text?: string;
    /** Accessible name (aria-label, placeholder, title, or associated label). */
    ariaLabel?: string;
    /** Element bounding box in mockup-local CSS pixels. */
    rect: Rect;
}
/**
 * `open`: waiting for the agent. `answered`: the agent replied and waits for the user.
 * `resolved`: done (hidden from the canvas).
 */
export type NoteStatus = 'open' | 'answered' | 'resolved';
export type NoteReplyAuthor = 'agent' | 'user';
export interface NoteReply {
    author: NoteReplyAuthor;
    text: string;
    createdAt: string;
}
export interface CanvasNote {
    /** Stable unique ID for this note record. */
    id: string;
    /** Short letter label displayed on the mockup ("A", "B", ...). */
    letter: string;
    pageId: string;
    mockupId: string;
    mockupTitle: string;
    /** Click position in mockup-local CSS pixels. */
    x: number;
    y: number;
    /** Optional text entered by the user. */
    text: string;
    /** Exact element targeted by the note cursor tip. */
    element: NoteElementInfo;
    status: NoteStatus;
    createdAt: string;
    resolvedAt?: string;
    /** Thread following the initial note text, oldest first (agent answers and user follow-ups). */
    replies?: NoteReply[];
}
export interface CanvasPersistedState {
    notes: CanvasNote[];
    /**
     * Mockups marked as changed from the last agent turn: bare IDs ("A.1", any page) or
     * page-scoped keys ("checkout:A.1") when the same mockup ID exists on several pages.
     */
    changedMockups: string[];
}
export interface MockupCanvasConfig {
    /** Pages on this project's canvas (one page per thread). */
    pages: CanvasPage[];
    /** Initial page ID if the URL does not specify one. Defaults to the first page. */
    initialPageId?: string;
    /** Color theme override. Defaults to following OS prefers-color-scheme. */
    theme?: 'auto' | 'light' | 'dark';
    /** Storage key for preserving zoom across reloads/deep-links in the same browser session. */
    storageKey?: string;
    /** Dev-server endpoint for persisting notes and turn-change state. Defaults to "/__mockup-canvas/state". */
    stateEndpoint?: string | false;
}
export interface Viewport {
    tx: number;
    ty: number;
    scale: number;
}
export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}
export interface MockupCanvasHandle {
    /** Switch to a page by ID; optionally navigate to a mockup ID (default pan-only, 'smart', 'fit', or 'fill'). */
    goTo(options: {
        pageId?: string;
        mockupId?: string;
        animate?: boolean;
        zoom?: 'pan' | 'smart' | 'fit' | 'fill';
    }): void;
    /** Zoom and center the view so all mockups on the current page fit cleanly in view. */
    recenter(animate?: boolean): void;
    /** Set a specific mockup's static/active mode. */
    setMockupMode(mockupId: string, mode: MockupMode): void;
    /** Toggle or explicitly set note annotation mode. */
    setNoteMode(enabled: boolean): void;
    /** Read whether note mode is currently active. */
    isNoteMode(): boolean;
    /** Toggle or explicitly set changes navigation mode. */
    setChangesMode(enabled: boolean): void;
    /** Read whether changes mode is currently active. */
    isChangesMode(): boolean;
    /** Show or hide all attached per-screen docs panels, resetting per-mockup toggles (hidden by default; no reflow). */
    setDocsVisible(visible: boolean): void;
    /** Read the global docs default; a mockup's own docs toggle overrides it until the next global toggle. */
    isDocsVisible(): boolean;
    /** Mark which mockups have changes from the last turn (bare IDs or "pageId:mockupId"; merges with item.changed). */
    setChangedMockups(mockupIds: string[]): void;
    /**
     * Replace the canvas pages live. Keeps the active page and viewport; when only iframe `src`
     * or `changed` differ, patches in place so only the affected iframes reload.
     */
    setPages(pages: CanvasPage[]): void;
    /**
     * Reload iframes on the active page with a cache-busting param: all when called without
     * arguments, only the given mockup IDs otherwise (an empty list reloads nothing).
     */
    reloadMockups(mockupIds?: string[]): void;
    /** Read all current notes (open, answered and resolved). */
    getNotes(): CanvasNote[];
    /** Read the current viewport transform. */
    getViewport(): Viewport;
    /** Read the active page ID. */
    getActivePageId(): string | null;
    /** Unmount listeners, DOM, and any custom renderers. */
    destroy(): void;
}
//# sourceMappingURL=types.d.ts.map