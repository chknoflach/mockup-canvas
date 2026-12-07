/** Hard cap per doc entry: longer text is cut to this many characters, ending in "…". */
export const MAX_DOC_ENTRY_CHARS = 160;
/** Highlight padding around a targeted element, in mockup-local CSS pixels. */
const HIGHLIGHT_PAD = 2;
/** Trim text and targets, drop empty entries, and cap each text at MAX_DOC_ENTRY_CHARS. */
export function normalizeDocEntries(entries) {
    if (!Array.isArray(entries))
        return [];
    const out = [];
    for (const raw of entries) {
        if (!raw || typeof raw.text !== 'string')
            continue;
        const trimmed = raw.text.trim();
        if (!trimmed)
            continue;
        const text = trimmed.length > MAX_DOC_ENTRY_CHARS ? `${trimmed.slice(0, MAX_DOC_ENTRY_CHARS - 1)}…` : trimmed;
        const target = typeof raw.target === 'string' ? raw.target.trim() : '';
        out.push(target ? { text, target } : { text });
    }
    return out;
}
const CLIPPING_OVERFLOW = /^(auto|scroll|hidden|clip|overlay)$/;
/**
 * Viewport rect of the part of `el` its clipping ancestors (overflow auto/scroll/hidden/clip) leave visible,
 * up to and including `stop`; zero-sized when it is scrolled fully out of view.
 */
function visibleClientRect(el, stop) {
    const r = el.getBoundingClientRect();
    let left = r.left;
    let top = r.top;
    let right = r.left + r.width;
    let bottom = r.top + r.height;
    const view = el.ownerDocument.defaultView;
    for (let a = el.parentElement; a && view; a = a.parentElement) {
        const style = view.getComputedStyle(a);
        const clipX = CLIPPING_OVERFLOW.test(style.overflowX);
        const clipY = CLIPPING_OVERFLOW.test(style.overflowY);
        if (clipX || clipY) {
            const ar = a.getBoundingClientRect();
            if (clipX) {
                left = Math.max(left, ar.left);
                right = Math.min(right, ar.left + ar.width);
            }
            if (clipY) {
                top = Math.max(top, ar.top);
                bottom = Math.min(bottom, ar.top + ar.height);
            }
        }
        if (a === stop)
            break;
    }
    return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}
/**
 * Mockup-local rects of every element matching `selector` inside a mockup (same-origin iframe
 * document or direct DOM renderer), using the same coordinate math as `inspectMockupElement`.
 * Rects are clipped to scrolling ancestors so items scrolled out of view yield empty rects.
 * Returns an empty list for invalid selectors, cross-origin or unloaded iframes, and no matches.
 */
export function resolveDocTargetRects(options) {
    const { selector, frameEl, iframe, contentHost, scale } = options;
    try {
        if (iframe) {
            const doc = iframe.contentDocument;
            if (!doc?.documentElement)
                return [];
            const docRoot = doc.documentElement;
            return Array.from(doc.querySelectorAll(selector), (el) => {
                const r = visibleClientRect(el, docRoot);
                return {
                    x: Math.round(r.left),
                    y: Math.round(r.top),
                    width: Math.round(r.width),
                    height: Math.round(r.height),
                };
            });
        }
        if (contentHost && scale > 0) {
            const frameRect = frameEl.getBoundingClientRect();
            return Array.from(contentHost.querySelectorAll(selector), (el) => {
                const r = visibleClientRect(el, contentHost);
                return {
                    x: Math.round((r.left - frameRect.left) / scale),
                    y: Math.round((r.top - frameRect.top) / scale),
                    width: Math.round(r.width / scale),
                    height: Math.round(r.height / scale),
                };
            });
        }
    }
    catch {
        // Invalid selector or cross-origin document: nothing to highlight.
    }
    return [];
}
/**
 * Pad an element rect for its highlight and clamp it to the frame; null when the element has no
 * size or lies fully outside the frame (e.g. hidden or scrolled away).
 */
export function docHighlightRect(rect, frameWidth, frameHeight) {
    if (rect.width <= 0 || rect.height <= 0)
        return null;
    const left = Math.max(0, rect.x - HIGHLIGHT_PAD);
    const top = Math.max(0, rect.y - HIGHLIGHT_PAD);
    const right = Math.min(frameWidth, rect.x + rect.width + HIGHLIGHT_PAD);
    const bottom = Math.min(frameHeight, rect.y + rect.height + HIGHLIGHT_PAD);
    if (right <= left || bottom <= top)
        return null;
    return { x: left, y: top, width: right - left, height: bottom - top };
}
//# sourceMappingURL=docs.js.map