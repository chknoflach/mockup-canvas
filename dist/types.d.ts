export type MockupMode = 'static' | 'active';
export interface MockupItem {
    /** Short unique reference ID shown in the mockup header and used in deep links (e.g. "A.1"). */
    id: string;
    /** Names what the screen shows in 1–2 words, so the header reads as a label beside the ID (e.g. "Card error"). */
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
    /**
     * Explains the screen to a reviewer: what it is for and how it connects to the rest of the flow.
     * Shown in a panel attached to the frame's left edge.
     */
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
/**
 * A comment thread about one spot on a mockup, pinned where it applies so the user and an agent
 * can settle the question in place. A thread about the whole screen names no spot at all.
 */
export interface CanvasNote {
    /** Stable unique ID for this note record. */
    id: string;
    /** Short letter label displayed on the mockup ("A", "B", ...). */
    letter: string;
    pageId: string;
    mockupId: string;
    mockupTitle: string;
    /** Exact click point in mockup-local CSS pixels; when both are set the pin sits here. */
    x?: number;
    y?: number;
    /**
     * CSS selector inside the mockup for the element this thread is about (same convention as a doc
     * entry's `target`). The pin sits beside the first visible match and hovering it outlines the
     * element. Defaults to `element.selector`; when none is set or nothing matches, the pin sits in
     * the frame's top-right corner.
     */
    target?: string;
    /** The user's opening message; empty when an agent opens the thread with its first reply. */
    text: string;
    /** Element under the click, recorded for notes placed by hand. */
    element?: NoteElementInfo;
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
    /**
     * Host endpoint behind the "Send to agent" toolbar action (e.g. "/__gallery/send"). The canvas
     * reads `CanvasSendState` from `GET` on mount and as notes sync, and `POST`s `{}` on click.
     * Defaults to `false` (no action).
     */
    sendEndpoint?: string | false;
}
/** Whether open notes can be, are being, or were sent to the agent (from the host's send endpoint). */
export interface CanvasSendState {
    /** The host can deliver notes to an agent right now; the action is hidden otherwise. */
    available: boolean;
    /** Notes were sent and the agent has not finished with them yet. */
    sending: boolean;
    /** ISO time of the last send; open notes or user replies after it re-enable the action. */
    sentAt?: string | null;
    /** Why the last send failed; shown with a retry. */
    lastError?: string | null;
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
    /** Update the "Send to agent" action from host-pushed state (merged into the current state). */
    setSendState(state: Partial<CanvasSendState>): void;
    /** Re-read the send state from `sendEndpoint` (no-op without one). */
    refreshSendState(): Promise<void>;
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