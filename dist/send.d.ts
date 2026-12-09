import type { CanvasNote, CanvasSendState } from './types.js';
export declare const INITIAL_SEND_STATE: CanvasSendState;
export interface SendButtonView {
    hidden: boolean;
    disabled: boolean;
    label: string;
    title: string;
    /** `ready`: clickable; `posting`: request in flight; `sent`: waiting for the agent. */
    mode: 'ready' | 'posting' | 'sent';
}
/** An open note (or a user reply on one) arrived strictly after `sentAt`; never without a `sentAt`. */
export declare function hasNotesNewerThan(openNotes: CanvasNote[], sentAt: string | null | undefined): boolean;
/** What the "Send to agent" toolbar button shows for the given notes and send state. */
export declare function describeSendButton(notes: CanvasNote[], state: CanvasSendState, posting: boolean): SendButtonView;
export interface SendController {
    /** The toolbar button for the given notes (always hidden without an endpoint). */
    view(notes: CanvasNote[]): SendButtonView;
    /** Merge host-pushed state. */
    set(next: Partial<CanvasSendState>): void;
    /** Re-read the state from the endpoint. */
    refresh(): Promise<void>;
    /** Store pending note edits, then POST; never POSTs when the notes could not be stored. */
    send(): Promise<void>;
    dispose(): void;
}
export declare const NOTES_NOT_SAVED_ERROR = "Could not save notes before sending";
/**
 * Owns the send state. Every `set`, `refresh` and `send` starts a new epoch, and an async response
 * is applied only while its epoch is still the latest, so a slow GET or POST never overwrites a
 * newer push or read.
 */
export declare function createSendController(options: {
    endpoint: string | null;
    /** Persist queued note edits; `false` when they did not reach the server. */
    flushNotes: () => Promise<boolean>;
    onChange: () => void;
}): SendController;
//# sourceMappingURL=send.d.ts.map