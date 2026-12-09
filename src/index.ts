export { mountMockupCanvas } from './canvas.js'
export {
  docHighlightRect,
  MAX_DOC_ENTRY_CHARS,
  normalizeDocEntries,
  resolveDocTargetRects,
} from './docs.js'
export {
  computePageLayout,
  findSpatialNeighbor,
  MOCKUP_HEADER_HEIGHT,
  GROUP_HEADER_HEIGHT,
  type SpatialDirection,
} from './layout.js'
export { computePopoverPosition } from './note-popover.js'
export {
  describeElementSelector,
  indexToLetter,
  inspectMockupElement,
  isVisibleNote,
  nextNoteLetter,
} from './notes.js'
export { describeSendButton, hasNotesNewerThan } from './send.js'
export { buildDeepLink, parseDeepLink, resolveTarget } from './url.js'
export {
  clampScale,
  computeFillMockup,
  computeFitMockup,
  computeFitViewport,
  computeNavigateToMockup,
  computePanToTarget,
  panBy,
  zoomAtPoint,
  MIN_SCALE,
  MAX_SCALE,
} from './viewport.js'
export type {
  CanvasNote,
  CanvasPage,
  CanvasPersistedState,
  CanvasSendState,
  MockupCanvasConfig,
  MockupCanvasHandle,
  MockupDocEntry,
  MockupGroup,
  MockupItem,
  MockupMode,
  NoteElementInfo,
  NoteReply,
  NoteReplyAuthor,
  NoteStatus,
  Rect,
  Viewport,
} from './types.js'
