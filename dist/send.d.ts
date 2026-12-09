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
/** An open note (or a user reply on one) arrived after the last send, or nothing was sent yet. */
export declare function hasNotesNewerThan(openNotes: CanvasNote[], sentAt: string | null | undefined): boolean;
/** What the "Send to agent" toolbar button shows for the given notes and send state. */
export declare function describeSendButton(notes: CanvasNote[], state: CanvasSendState, posting: boolean): SendButtonView;
/** Read the send fields a host endpoint returned, keeping `current` for any it left out. */
export declare function mergeSendState(current: CanvasSendState, body: unknown): CanvasSendState;
/** GET the host's send state; an endpoint that does not exist turns the action off. */
export declare function fetchSendState(endpoint: string, current: CanvasSendState): Promise<CanvasSendState>;
/** POST a send request; a failure keeps the state and records why, so the user can retry. */
export declare function postSend(endpoint: string, current: CanvasSendState): Promise<CanvasSendState>;
//# sourceMappingURL=send.d.ts.map