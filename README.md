# mockup-canvas

Zero-dependency, framework-agnostic multi-page infinite canvas for code-backed design mockups.

## Install

```bash
pnpm add -D github:chknoflach/mockup-canvas#v0.1.4
```

Prebuilt `dist/` assets are committed to the repo, so no install/build scripts are required under pnpm's `allowBuilds` policy.

## Usage

```ts
import { mountMockupCanvas } from 'mockup-canvas'
import 'mockup-canvas/styles.css'

mountMockupCanvas(document.getElementById('root')!, {
  pages: [
    {
      id: 'checkout',
      title: 'Checkout flow',
      groups: [
        {
          title: 'Order summary',
          items: [
            { id: 'A.1', title: 'Default', width: 900, height: 560, src: '?state=order-default' },
            { id: 'A.2', title: 'Mobile', width: 390, height: 640, src: '?state=order-mobile', changed: true },
          ],
        },
      ],
    },
  ],
})
```

### Persisting notes & changed-screen markers (dev server)

In Vite (`vite.config.ts`), add the built-in plugin so notes and turn-change markers persist to `.mockup-canvas/state.json` (gitignored):

```ts
import { mockupCanvasPlugin } from 'mockup-canvas/server'

export default defineConfig({
  plugins: [mockupCanvasPlugin()],
})
```

For non-Vite Node dev servers, mount `createMockupCanvasMiddleware()` from `mockup-canvas/server`.

Writes are read-modify-write against the latest server state, so notes an agent resolved or changed markers it set on disk are never overwritten by an open tab. A dev-server restart or a missed poll only pauses sync; the tab reconnects on its own.

### Note replies

Notes carry an optional `replies` thread (oldest first) for a back-and-forth with an agent:

```jsonc
{
  "status": "answered", // "open" = waiting for the agent, "answered" = waiting for the user, "resolved" = done
  "replies": [{ "author": "agent", "text": "Switched to the brand green", "createdAt": "2026-12-02T10:00:00.000Z" }]
}
```

An agent answers by appending an `agent` reply and setting `status: "answered"`; the pin turns orange. Clicking it shows the thread: `✓` resolves the note, a follow-up appends a `user` reply and sets the note back to `open`. Open and answered notes both keep their letter.

`changedMockups` takes bare mockup IDs (`"A.1"`, matches that ID on every page) or page-scoped keys (`"checkout:A.1"`) when several pages reuse the same mockup IDs.

### Empty cells

An item with `empty: true` keeps its place in its group's row (its `width`, one column) and draws nothing, so a row can skip a cell and still line up with the row above:

```ts
{ empty: true, width: 375 }
```

### Screen docs

```ts
{
  id: 'A.1', title: 'Default', width: 900, height: 560, src: '?state=order-default',
  docs: [
    { text: 'Entry point after the offer email.' },
    { text: 'Continues to the card form.', target: '[data-submit]' },
  ],
}
```

Docs start hidden and show in a panel attached to the frame's left edge (plain text, max 160 characters per entry). Hovering an entry with a `target` CSS selector outlines the matching element(s) in that mockup. A small docs icon right after the mockup ID marks every mockup that has docs and opens or closes just that mockup's panel. `D` (or the top-right docs icon, shown only on pages with docs) hides all panels when any is open, otherwise shows them all, and resets the per-mockup choices; nothing on the canvas moves. `setPages()` updates docs in place without reloading iframes.

### Live updates

```ts
const canvas = mountMockupCanvas(root, { pages: [] })

// Replace pages at any time; the active page, viewport, and unchanged cards stay put.
// Additions, removals, moves, resizes, and retitles reconcile in place; only iframes whose
// `src` changed (e.g. a `?v=<hash>` token) reload.
canvas.setPages(nextPages)

// Reload iframes on the active page (all, or by mockup ID) with a cache-busting `_mc_r` param.
canvas.reloadMockups(['A.2'])
```

## Shortcuts

- **Pan / Zoom:** drag canvas, two-finger trackpad scroll, pinch / `Cmd` or `Ctrl` + scroll, or physical keys left of right Shift (`Period` = zoom out, `Slash` = zoom in)
- **Navigate mockups:** `←` `→` `↑` `↓` (preserves zoom when target fits; shrinks to fill-width if overflowing; steady top-edge rail)
- **Fit / Fill width:** tap `Shift` to toggle fit ↔ fill-width on the current mockup
- **Pages:** `Space` toggles page selector (`↑`/`↓` + `Enter`, `Esc` or `Space` to close)
- **Changes mode:** `c` (or top-right toggle) — `←`/`→` step changed screens on the active page, `↓` opens the changed list (`↑`/`↓` + `Enter`, `Esc` to close)
- **Docs:** `d` (or top-right docs icon) shows or hides the attached screen docs; the docs icon next to a mockup ID toggles just that mockup
- **Note mode:** `n` (or top-right note icon) — hover outlines the deepest element, click drops `(A)` + focused note input (`Enter` submits, `Shift+Enter` newline, `Esc` closes input then exits note mode). The popover opens beside the targeted element without covering it; drag it anywhere outside its inputs to move it until it closes
- **Deep-link:** `?page=<pageId>&mockup=<id>` (or `?mockup=<id>`) opens the page and pans only without changing zoom

## Development

```bash
pnpm install
pnpm dev     # local QA playground at http://127.0.0.1:4173
pnpm check   # typecheck + unit/DOM tests + build
```
