> **For the AI: how to use this file**
> Read at the start of any work in `mockup-canvas`. Follows `~/dev/AGENTS.md` and `~/dev/agent-resources/rules/design.md`.

# mockup-canvas

Zero-dependency, framework-agnostic multi-page infinite canvas for code-backed design mockups.

## Architecture

Each concern lives in one module under `src/`:
- `viewport.ts` — pure pan/zoom math, zoom-at-point, recenter fit, pan-only deep-link positioning.
- `layout.ts` — deterministic group + mockup positioning and page bounds.
- `url.ts` — deep-link parsing (`?page=&mockup=` and `#page/mockup`), URL building, session zoom persistence.
- `notes.ts` — note letters/visibility, selector-anchored pin placement, element inspection, state normalization and the read-modify-write state store.
- `docs.ts` — per-screen doc entry normalization (160-char cap) and target selector → mockup-local rects.
- `send.ts` — "Send to agent" action: send controller (state, epochs so stale responses are dropped), button view, host endpoint GET/POST.
- `note-popover.ts` — note popover view (bare input or reply thread), temporary drag, pure placement geometry.
- `canvas.ts` — DOM lifecycle, pointer/wheel/pinch handling, `static`/`active` overlay isolation, page switcher, recenter control.
- `styles.css` — minimal light/dark canvas chrome; **zero `blur(` anywhere**.

## Gates

Run `pnpm check` (`typecheck`, `test`, `build`). Run `pnpm dev` to launch the interactive QA playground.
