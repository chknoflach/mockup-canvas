import { computePageLayout, findSpatialNeighbor, } from './layout.js';
import { createStateStore, inspectMockupElement, nextNoteLetter } from './notes.js';
import { buildDeepLink, parseDeepLink, readStoredScale, resolveTarget, writeStoredScale, } from './url.js';
import { clampScale, computeFillMockup, computeFitMockup, computeFitViewport, computeNavigateToMockup, computePanToTarget, interpolateViewport, panBy, zoomAtPoint, } from './viewport.js';
const RECENTER_ICON_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2.5 5.5V3.5a1 1 0 0 1 1-1h2" />
  <path d="M10.5 2.5h2a1 1 0 0 1 1 1v2" />
  <path d="M13.5 10.5v2a1 1 0 0 1-1 1h-2" />
  <path d="M5.5 13.5h-2a1 1 0 0 1-1-1v-2" />
  <circle cx="8" cy="8" r="1.5" />
</svg>`;
const NOTE_ICON_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M3.5 2.5h9a1 1 0 0 1 1 1v7L10 13.5H3.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z" />
  <path d="M10 13.5V10h3.5" />
  <path d="M5.5 6h5M5.5 8.5h3" />
</svg>`;
const ENTER_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M13 3.5v4a2 2 0 0 1-2 2H3.5" />
  <path d="M6.5 6.5 3.5 9.5l3 3" />
</svg>`;
const CHEVRON_ICON_SVG = `<svg class="mc-dropdown-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M3 4.5 6 7.5 9 4.5" />
</svg>`;
const PREV_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M10 3.5 5.5 8 10 12.5" />
</svg>`;
const NEXT_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M6 3.5 10.5 8 6 12.5" />
</svg>`;
const CHANGES_MODE_ICON_SVG = `<svg class="mc-changed-mode-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M8 2.5v3M8 10.5v3M2.5 8h3M10.5 8h3" />
  <circle cx="8" cy="8" r="2" />
</svg>`;
const ANIMATION_MS = 220;
const DEFAULT_STATE_ENDPOINT = '/__mockup-canvas/state';
const STATE_POLL_MS = 3000;
/** Dot grid pitch in px; must match `.mc-grid` background-size and its negative inset in styles.css. */
const GRID_PITCH = 24;
export function mountMockupCanvas(container, config) {
    // Internal copy, updated in place by setPages() so every closure sees the current list.
    const pages = [...config.pages];
    const storageKey = config.storageKey ?? 'mockup-canvas:scale';
    const stateEndpoint = config.stateEndpoint === undefined ? DEFAULT_STATE_ENDPOINT : config.stateEndpoint;
    const store = createStateStore(stateEndpoint);
    const shell = document.createElement('div');
    shell.className = 'mc-shell';
    if (config.theme && config.theme !== 'auto') {
        shell.dataset.mcTheme = config.theme;
    }
    const root = document.createElement('div');
    root.className = 'mc-root';
    const grid = document.createElement('div');
    grid.className = 'mc-grid';
    grid.setAttribute('aria-hidden', 'true');
    root.appendChild(grid);
    const world = document.createElement('div');
    world.className = 'mc-world';
    root.appendChild(world);
    // Desktop left scrolling side-panel
    const sidebar = document.createElement('aside');
    sidebar.className = 'mc-sidebar';
    sidebar.setAttribute('aria-label', 'Canvas pages');
    const sidebarList = document.createElement('nav');
    sidebarList.className = 'mc-sidebar-list';
    sidebar.appendChild(sidebarList);
    // Responsive top-left floating dropdown
    const dropdown = document.createElement('div');
    dropdown.className = 'mc-dropdown';
    dropdown.dataset.mcInteractive = 'true';
    const dropdownTrigger = document.createElement('button');
    dropdownTrigger.type = 'button';
    dropdownTrigger.className = 'mc-dropdown-trigger';
    dropdownTrigger.setAttribute('aria-haspopup', 'listbox');
    dropdownTrigger.setAttribute('aria-expanded', 'false');
    const dropdownLabel = document.createElement('span');
    dropdownLabel.className = 'mc-dropdown-label';
    dropdownTrigger.appendChild(dropdownLabel);
    dropdownTrigger.insertAdjacentHTML('beforeend', CHEVRON_ICON_SVG);
    const dropdownMenu = document.createElement('div');
    dropdownMenu.className = 'mc-dropdown-menu';
    dropdownMenu.setAttribute('role', 'listbox');
    dropdownMenu.setAttribute('aria-label', 'Canvas pages');
    dropdownMenu.hidden = true;
    dropdown.append(dropdownTrigger, dropdownMenu);
    let highlightedPageIndex = 0;
    function syncPageHighlight(open) {
        pages.forEach((page, idx) => {
            const entries = pageButtons.get(page.id);
            if (!entries)
                return;
            for (const { btn } of entries) {
                if (open && idx === highlightedPageIndex) {
                    btn.dataset.mcHighlighted = 'true';
                    if (typeof btn.scrollIntoView === 'function') {
                        btn.scrollIntoView({ block: 'nearest' });
                    }
                }
                else {
                    delete btn.dataset.mcHighlighted;
                }
            }
        });
    }
    function setDropdownOpen(open) {
        if (open && pages.length > 0) {
            const activeIdx = activePage ? pages.findIndex((p) => p.id === activePage.id) : 0;
            highlightedPageIndex = activeIdx >= 0 ? activeIdx : 0;
        }
        dropdownMenu.hidden = !open;
        dropdownTrigger.setAttribute('aria-expanded', String(open));
        sidebar.dataset.mcPageNav = open ? 'true' : 'false';
        syncPageHighlight(open);
    }
    function movePageHighlight(delta) {
        if (pages.length === 0)
            return;
        highlightedPageIndex = (highlightedPageIndex + delta + pages.length) % pages.length;
        syncPageHighlight(true);
    }
    function confirmPageHighlight() {
        const target = pages[highlightedPageIndex];
        setDropdownOpen(false);
        if (target) {
            goTo({ pageId: target.id, animate: false });
        }
    }
    dropdownTrigger.addEventListener('click', (e) => {
        e.stopPropagation();
        setDropdownOpen(dropdownMenu.hidden);
    });
    const pageButtons = new Map();
    function renderPageButtons() {
        pageButtons.clear();
        sidebarList.replaceChildren();
        dropdownMenu.replaceChildren();
        sidebar.hidden = pages.length === 0;
        dropdown.hidden = pages.length === 0;
        pages.forEach((page, pageIdx) => {
            const createPageButton = (source) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'mc-page-item';
                btn.dataset.mcPageId = page.id;
                btn.dataset.mcPageSource = source;
                if (source === 'dropdown') {
                    btn.setAttribute('role', 'option');
                }
                const label = document.createElement('span');
                label.className = 'mc-page-item-label';
                label.textContent = page.title;
                const dot = document.createElement('span');
                dot.className = 'mc-page-changed-dot';
                dot.setAttribute('aria-hidden', 'true');
                dot.hidden = true;
                btn.append(label, dot);
                btn.addEventListener('pointerenter', () => {
                    if (!dropdownMenu.hidden) {
                        highlightedPageIndex = pageIdx;
                        syncPageHighlight(true);
                    }
                });
                btn.addEventListener('click', () => {
                    setDropdownOpen(false);
                    goTo({ pageId: page.id, animate: false });
                });
                return { btn, dot };
            };
            const sideItem = createPageButton('sidebar');
            const dropItem = createPageButton('dropdown');
            sidebarList.appendChild(sideItem.btn);
            dropdownMenu.appendChild(dropItem.btn);
            pageButtons.set(page.id, [sideItem, dropItem]);
        });
        if (!dropdownMenu.hidden) {
            highlightedPageIndex = Math.min(highlightedPageIndex, Math.max(0, pages.length - 1));
            syncPageHighlight(true);
        }
    }
    renderPageButtons();
    shell.appendChild(sidebar);
    root.appendChild(dropdown);
    // Top-right meta controls: changed-screens 3-segment stepper + Note/Recenter pair
    const controls = document.createElement('div');
    controls.className = 'mc-controls';
    controls.dataset.mcInteractive = 'true';
    // 4-segment changed-screens control: Mode toggle (C) | Previous (←) | Dot list (↓) | Next (→)
    const changedGroup = document.createElement('div');
    changedGroup.className = 'mc-control-group mc-changed-group';
    changedGroup.hidden = true;
    const changesModeBtn = document.createElement('button');
    changesModeBtn.type = 'button';
    changesModeBtn.className = 'mc-seg-btn mc-seg-icon mc-changes-toggle';
    changesModeBtn.setAttribute('aria-label', 'Changes mode (C)');
    changesModeBtn.setAttribute('aria-pressed', 'false');
    changesModeBtn.title = 'Changes mode (C)';
    changesModeBtn.innerHTML = CHANGES_MODE_ICON_SVG;
    const prevChangedBtn = document.createElement('button');
    prevChangedBtn.type = 'button';
    prevChangedBtn.className = 'mc-seg-btn mc-seg-icon mc-changed-prev';
    prevChangedBtn.setAttribute('aria-label', 'Previous changed screen (←)');
    prevChangedBtn.title = 'Previous changed screen (←)';
    prevChangedBtn.innerHTML = PREV_ICON_SVG;
    const listChangedBtn = document.createElement('button');
    listChangedBtn.type = 'button';
    listChangedBtn.className = 'mc-seg-btn mc-seg-icon mc-changed-list-btn';
    listChangedBtn.setAttribute('aria-haspopup', 'listbox');
    listChangedBtn.setAttribute('aria-expanded', 'false');
    listChangedBtn.setAttribute('aria-label', 'Changed screens (↓)');
    listChangedBtn.title = 'Changed screens (↓)';
    const changedDot = document.createElement('span');
    changedDot.className = 'mc-changed-dot';
    changedDot.setAttribute('aria-hidden', 'true');
    listChangedBtn.append(changedDot);
    const nextChangedBtn = document.createElement('button');
    nextChangedBtn.type = 'button';
    nextChangedBtn.className = 'mc-seg-btn mc-seg-icon mc-changed-next';
    nextChangedBtn.setAttribute('aria-label', 'Next changed screen (→)');
    nextChangedBtn.title = 'Next changed screen (→)';
    nextChangedBtn.innerHTML = NEXT_ICON_SVG;
    const changedMenu = document.createElement('div');
    changedMenu.className = 'mc-changed-menu';
    changedMenu.setAttribute('role', 'listbox');
    changedMenu.setAttribute('aria-label', 'Changed screens');
    changedMenu.hidden = true;
    changedGroup.append(changesModeBtn, prevChangedBtn, listChangedBtn, nextChangedBtn, changedMenu);
    // Utility icon pair: Note mode + Recenter
    const toolsGroup = document.createElement('div');
    toolsGroup.className = 'mc-control-group';
    const noteModeBtn = document.createElement('button');
    noteModeBtn.type = 'button';
    noteModeBtn.className = 'mc-seg-btn mc-seg-icon mc-note-toggle';
    noteModeBtn.setAttribute('aria-label', 'Note mode (N)');
    noteModeBtn.setAttribute('aria-pressed', 'false');
    noteModeBtn.title = 'Note mode (N)';
    noteModeBtn.innerHTML = NOTE_ICON_SVG;
    noteModeBtn.addEventListener('click', () => setNoteMode(!noteMode));
    const recenterBtn = document.createElement('button');
    recenterBtn.type = 'button';
    recenterBtn.className = 'mc-seg-btn mc-seg-icon mc-recenter';
    recenterBtn.setAttribute('aria-label', 'Recenter');
    recenterBtn.title = 'Recenter';
    recenterBtn.innerHTML = RECENTER_ICON_SVG;
    recenterBtn.addEventListener('click', () => recenter(true));
    toolsGroup.append(noteModeBtn, recenterBtn);
    controls.append(changedGroup, toolsGroup);
    root.appendChild(controls);
    // Floating screen-space note input (just the input + bottom-right enter icon)
    const popoverEl = document.createElement('div');
    popoverEl.className = 'mc-note-popover';
    popoverEl.dataset.mcInteractive = 'true';
    popoverEl.hidden = true;
    const popoverTextarea = document.createElement('textarea');
    popoverTextarea.className = 'mc-note-input';
    popoverTextarea.placeholder = 'Note (optional)…';
    popoverTextarea.rows = 3;
    const popoverDeleteBtn = document.createElement('button');
    popoverDeleteBtn.type = 'button';
    popoverDeleteBtn.className = 'mc-note-delete';
    popoverDeleteBtn.setAttribute('aria-label', 'Remove note');
    popoverDeleteBtn.title = 'Remove note';
    popoverDeleteBtn.textContent = '×';
    const popoverSubmitBtn = document.createElement('button');
    popoverSubmitBtn.type = 'button';
    popoverSubmitBtn.className = 'mc-note-submit';
    popoverSubmitBtn.setAttribute('aria-label', 'Save note');
    popoverSubmitBtn.title = 'Save note (Enter)';
    popoverSubmitBtn.innerHTML = ENTER_ICON_SVG;
    popoverEl.append(popoverTextarea, popoverDeleteBtn, popoverSubmitBtn);
    root.appendChild(popoverEl);
    shell.appendChild(root);
    container.replaceChildren(shell);
    // Internal state
    let activePage = null;
    let activeLayout = null;
    let viewport = { tx: 0, ty: 0, scale: 1 };
    const pageViewports = new Map();
    const mockupModes = new Map();
    const mockupElements = new Map();
    let animRaf = null;
    let viewportRaf = null;
    let lastStoredScale = readStoredScale(storageKey);
    let shiftTapCandidate = false;
    let shiftDownAt = 0;
    let noteMode = false;
    let changesMode = false;
    let notes = [];
    let dynamicChangedMockups = new Set();
    let focusedMockupId = null;
    let focusedChangedId = null;
    let highlightedChangedIndex = 0;
    let activePopover = null;
    let hoveredMockupId = null;
    let dragState = null;
    let pendingMutations = 0;
    let stateGeneration = 0;
    let reloadCounter = 0;
    let destroyed = false;
    function getSize() {
        const rect = root.getBoundingClientRect();
        return {
            width: rect.width || window.innerWidth || 1280,
            height: rect.height || window.innerHeight || 800,
        };
    }
    /** Adopt a persisted state snapshot and re-render pins + changed markers if it differs. */
    function applyPersistedState(state) {
        const prevKey = JSON.stringify({ notes, changed: Array.from(dynamicChangedMockups) });
        const nextKey = JSON.stringify({ notes: state.notes, changed: state.changedMockups });
        if (prevKey === nextKey)
            return;
        notes = state.notes;
        dynamicChangedMockups = new Set(state.changedMockups);
        renderChangedStates();
        renderNotePins();
    }
    /**
     * Apply `updater` optimistically to the local state, then run it against the latest persisted
     * state (store.mutate) so concurrent agent/tab edits survive; reconcile once all writes settle.
     */
    function commitState(updater) {
        applyPersistedState(updater({ notes: [...notes], changedMockups: Array.from(dynamicChangedMockups) }));
        pendingMutations += 1;
        stateGeneration += 1;
        const settle = (saved) => {
            pendingMutations -= 1;
            if (saved && pendingMutations === 0 && !destroyed) {
                applyPersistedState(saved);
            }
        };
        store.mutate(updater).then(settle, () => settle(null));
    }
    function positionPopover() {
        if (!activePopover || !activeLayout)
            return;
        const pos = activeLayout.byId.get(activePopover.mockupId);
        if (!pos)
            return;
        const { width, height } = getSize();
        const pinScreenX = viewport.tx + (pos.frameRect.x + activePopover.x) * viewport.scale;
        const pinScreenY = viewport.ty + (pos.frameRect.y + activePopover.y) * viewport.scale;
        const popW = 280;
        const popH = 140;
        let left = pinScreenX + 18;
        if (left + popW > width - 16) {
            left = Math.max(16, pinScreenX - popW - 18);
        }
        const top = Math.max(60, Math.min(height - popH - 16, pinScreenY - 20));
        popoverEl.style.left = `${Math.round(left)}px`;
        popoverEl.style.top = `${Math.round(top)}px`;
    }
    /** Write the current viewport to the DOM: world transform, grid offset, popover position. */
    function flushViewport() {
        viewportRaf = null;
        world.style.transform = `translate3d(${viewport.tx}px, ${viewport.ty}px, 0) scale(${viewport.scale})`;
        // Grid spans GRID_PITCH past every edge, so an integer [0, GRID_PITCH) shift never exposes a gap or softens dots.
        const gx = Math.round(((viewport.tx % GRID_PITCH) + GRID_PITCH) % GRID_PITCH) % GRID_PITCH;
        const gy = Math.round(((viewport.ty % GRID_PITCH) + GRID_PITCH) % GRID_PITCH) % GRID_PITCH;
        grid.style.transform = `translate3d(${gx}px, ${gy}px, 0)`;
        if (activePopover) {
            positionPopover();
        }
    }
    /**
     * Update viewport state now (getViewport() sees it immediately); the DOM follows in one
     * animation frame per burst of input, or synchronously when `sync` is set or rAF is missing.
     */
    function applyViewport(next, sync = false) {
        viewport = { tx: next.tx, ty: next.ty, scale: clampScale(next.scale) };
        if (activePage) {
            pageViewports.set(activePage.id, viewport);
        }
        if (viewport.scale !== lastStoredScale) {
            writeStoredScale(viewport.scale, storageKey);
            lastStoredScale = viewport.scale;
        }
        if (sync || typeof requestAnimationFrame !== 'function') {
            cancelViewportFlush();
            flushViewport();
        }
        else if (viewportRaf === null) {
            viewportRaf = requestAnimationFrame(flushViewport);
        }
    }
    function cancelViewportFlush() {
        if (viewportRaf !== null) {
            cancelAnimationFrame(viewportRaf);
            viewportRaf = null;
        }
    }
    function cancelAnimation() {
        if (animRaf !== null) {
            cancelAnimationFrame(animRaf);
            animRaf = null;
        }
    }
    function prefersReducedMotion() {
        return (typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
    function animateTo(target, animate) {
        cancelAnimation();
        // Programmatic moves flush synchronously: jumps land with the page they belong to, and
        // animation steps already run inside a frame. Only continuous input is rAF-batched.
        if (!animate || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
            applyViewport(target, true);
            return;
        }
        const start = { ...viewport };
        const startTime = performance.now();
        const step = (now) => {
            const elapsed = now - startTime;
            const progress = Math.min(1, elapsed / ANIMATION_MS);
            applyViewport(interpolateViewport(start, target, progress), true);
            if (progress < 1) {
                animRaf = requestAnimationFrame(step);
            }
            else {
                animRaf = null;
            }
        };
        animRaf = requestAnimationFrame(step);
    }
    function syncUrl(pageId, mockupId) {
        if (typeof window === 'undefined' || !window.history?.replaceState)
            return;
        try {
            const nextUrl = buildDeepLink({
                pageId,
                mockupId: mockupId ?? undefined,
                baseUrl: window.location.href,
            });
            if (nextUrl !== window.location.href) {
                window.history.replaceState(null, '', nextUrl);
            }
        }
        catch {
            // Ignore in opaque origins (e.g. srcdoc or file://).
        }
    }
    function clearHoverOutline() {
        if (hoveredMockupId) {
            const prev = mockupElements.get(hoveredMockupId);
            if (prev)
                prev.hoverOutline.hidden = true;
            hoveredMockupId = null;
        }
    }
    function closePopover() {
        activePopover = null;
        popoverEl.hidden = true;
        renderNotePins();
    }
    function openPopover(pop, initialText) {
        activePopover = pop;
        popoverTextarea.value = initialText;
        popoverDeleteBtn.hidden = pop.isNew;
        popoverEl.hidden = false;
        renderNotePins();
        positionPopover();
        popoverTextarea.focus({ preventScroll: true });
        popoverTextarea.setSelectionRange(initialText.length, initialText.length);
        queueMicrotask(() => {
            if (activePopover === pop && !popoverEl.hidden) {
                popoverTextarea.focus({ preventScroll: true });
            }
        });
    }
    function submitPopover() {
        if (!activePopover)
            return;
        const text = popoverTextarea.value.trim();
        const editedId = activePopover.noteId;
        if (activePopover.isNew) {
            const created = {
                id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                letter: activePopover.letter,
                pageId: activePopover.pageId,
                mockupId: activePopover.mockupId,
                mockupTitle: activePopover.mockupTitle,
                x: activePopover.x,
                y: activePopover.y,
                text,
                element: activePopover.element,
                status: 'open',
                createdAt: new Date().toISOString(),
            };
            commitState((state) => {
                if (state.notes.some((n) => n.id === created.id))
                    return state;
                const openOnPage = state.notes.filter((n) => n.pageId === created.pageId && n.status === 'open');
                const letter = openOnPage.some((n) => n.letter === created.letter)
                    ? nextNoteLetter(openOnPage)
                    : created.letter;
                return { ...state, notes: [...state.notes, { ...created, letter }] };
            });
        }
        else if (editedId) {
            commitState((state) => ({
                ...state,
                notes: state.notes.map((n) => (n.id === editedId ? { ...n, text } : n)),
            }));
        }
        closePopover();
    }
    function deleteActiveNote() {
        if (!activePopover?.noteId) {
            closePopover();
            return;
        }
        const deletedId = activePopover.noteId;
        commitState((state) => ({ ...state, notes: state.notes.filter((n) => n.id !== deletedId) }));
        closePopover();
    }
    popoverSubmitBtn.addEventListener('click', submitPopover);
    popoverDeleteBtn.addEventListener('click', deleteActiveNote);
    popoverTextarea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            submitPopover();
        }
        else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closePopover();
        }
    });
    function setNoteMode(enabled) {
        noteMode = enabled;
        root.dataset.mcNoteMode = enabled ? 'true' : 'false';
        noteModeBtn.setAttribute('aria-pressed', String(enabled));
        if (!enabled) {
            clearHoverOutline();
        }
    }
    /** Changed markers accept bare mockup IDs ("A.1") and page-scoped keys ("checkout:A.1"). */
    function isDynamicallyChanged(pageId, mockupId) {
        return dynamicChangedMockups.has(mockupId) || dynamicChangedMockups.has(`${pageId}:${mockupId}`);
    }
    function pageHasChanges(page) {
        return page.groups.some((group) => group.items.some((item) => Boolean(item.changed) || isDynamicallyChanged(page.id, item.id)));
    }
    function getChangedScreens() {
        if (!activePage)
            return [];
        const out = [];
        for (const group of activePage.groups) {
            for (const item of group.items) {
                if (item.changed || isDynamicallyChanged(activePage.id, item.id)) {
                    out.push({
                        pageId: activePage.id,
                        pageTitle: activePage.title,
                        mockupId: item.id,
                        mockupTitle: item.title,
                    });
                }
            }
        }
        return out;
    }
    function syncChangedHighlight() {
        const rows = Array.from(changedMenu.querySelectorAll('.mc-changed-row'));
        rows.forEach((row, idx) => {
            if (idx === highlightedChangedIndex) {
                row.dataset.mcHighlighted = 'true';
                if (typeof row.scrollIntoView === 'function') {
                    row.scrollIntoView({ block: 'nearest' });
                }
            }
            else {
                delete row.dataset.mcHighlighted;
            }
        });
    }
    function setChangedMenuOpen(open) {
        const list = getChangedScreens();
        if (open && list.length > 0) {
            const activeIdx = focusedChangedId
                ? list.findIndex((entry) => entry.mockupId === focusedChangedId)
                : -1;
            highlightedChangedIndex = activeIdx >= 0 ? activeIdx : 0;
        }
        changedMenu.hidden = !open;
        listChangedBtn.setAttribute('aria-expanded', String(open));
        if (open) {
            syncChangedHighlight();
        }
    }
    function moveChangedHighlight(delta) {
        const list = getChangedScreens();
        if (list.length === 0)
            return;
        highlightedChangedIndex = (highlightedChangedIndex + delta + list.length) % list.length;
        syncChangedHighlight();
    }
    function confirmChangedHighlight() {
        const list = getChangedScreens();
        const target = list[highlightedChangedIndex];
        if (!target) {
            setChangedMenuOpen(false);
            return;
        }
        setChangedMenuOpen(false);
        focusedChangedId = target.mockupId;
        goTo({ pageId: target.pageId, mockupId: target.mockupId, animate: true, zoom: 'smart' });
        renderChangedControls();
    }
    function setChangesMode(enabled) {
        const hasChanges = getChangedScreens().length > 0;
        changesMode = enabled && hasChanges;
        root.dataset.mcChangesMode = changesMode ? 'true' : 'false';
        changesModeBtn.setAttribute('aria-pressed', String(changesMode));
        if (!changesMode) {
            setChangedMenuOpen(false);
        }
    }
    function renderPageChangeDots() {
        for (const page of pages) {
            const hasChanges = pageHasChanges(page);
            const entries = pageButtons.get(page.id);
            if (!entries)
                continue;
            for (const { dot } of entries) {
                dot.hidden = !hasChanges;
            }
        }
    }
    function renderChangedControls() {
        renderPageChangeDots();
        const list = getChangedScreens();
        if (list.length === 0) {
            changedGroup.hidden = true;
            setChangesMode(false);
            focusedChangedId = null;
            return;
        }
        changedGroup.hidden = false;
        changedMenu.replaceChildren();
        list.forEach((entry, idx) => {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'mc-changed-row';
            row.setAttribute('role', 'option');
            row.dataset.mcChangedTarget = entry.mockupId;
            if (entry.mockupId === focusedChangedId) {
                row.setAttribute('aria-current', 'true');
                row.setAttribute('aria-selected', 'true');
            }
            else {
                row.setAttribute('aria-selected', 'false');
            }
            if (!changedMenu.hidden && idx === highlightedChangedIndex) {
                row.dataset.mcHighlighted = 'true';
            }
            const main = document.createElement('span');
            main.className = 'mc-changed-row-main';
            const idPill = document.createElement('span');
            idPill.className = 'mc-changed-row-id';
            idPill.textContent = entry.mockupId;
            const title = document.createElement('span');
            title.className = 'mc-changed-row-title';
            title.textContent = entry.mockupTitle;
            main.append(idPill, title);
            row.appendChild(main);
            row.addEventListener('pointerenter', () => {
                highlightedChangedIndex = idx;
                syncChangedHighlight();
            });
            row.addEventListener('click', () => {
                highlightedChangedIndex = idx;
                confirmChangedHighlight();
            });
            changedMenu.appendChild(row);
        });
    }
    function stepChanged(delta) {
        const list = getChangedScreens();
        if (list.length === 0)
            return;
        if (!changesMode) {
            setChangesMode(true);
        }
        const currentIndex = focusedChangedId
            ? list.findIndex((entry) => entry.mockupId === focusedChangedId)
            : -1;
        const nextIndex = currentIndex === -1
            ? delta > 0
                ? 0
                : list.length - 1
            : (currentIndex + delta + list.length) % list.length;
        const target = list[nextIndex];
        setChangedMenuOpen(false);
        focusedChangedId = target.mockupId;
        goTo({ pageId: target.pageId, mockupId: target.mockupId, animate: true, zoom: 'smart' });
        renderChangedControls();
    }
    function resolveCurrentMockupId() {
        if (!activeLayout)
            return null;
        if (focusedMockupId && activeLayout.byId.has(focusedMockupId))
            return focusedMockupId;
        const { width, height } = getSize();
        const worldCenterX = (width / 2 - viewport.tx) / viewport.scale;
        const worldCenterY = (height / 2 - viewport.ty) / viewport.scale;
        let bestId = null;
        let bestDist = Number.POSITIVE_INFINITY;
        for (const pos of activeLayout.byId.values()) {
            const r = pos.rect;
            if (worldCenterX >= r.x &&
                worldCenterX <= r.x + r.width &&
                worldCenterY >= r.y &&
                worldCenterY <= r.y + r.height) {
                return pos.item.id;
            }
            const cx = r.x + r.width / 2;
            const cy = r.y + r.height / 2;
            const dist = Math.hypot(cx - worldCenterX, cy - worldCenterY);
            if (dist < bestDist) {
                bestDist = dist;
                bestId = pos.item.id;
            }
        }
        return bestId;
    }
    function toggleShiftFitFill() {
        if (!activePage || !activeLayout)
            return;
        const targetId = resolveCurrentMockupId();
        if (!targetId)
            return;
        const pos = activeLayout.byId.get(targetId);
        if (!pos)
            return;
        focusedMockupId = targetId;
        const { width, height } = getSize();
        const fit = computeFitMockup(pos.rect, width, height);
        const fill = computeFillMockup(pos.rect, width, height);
        const atFit = Math.abs(viewport.scale - fit.scale) < 0.04 &&
            Math.abs(viewport.tx - fit.tx) < 24 &&
            Math.abs(viewport.ty - fit.ty) < 24;
        animateTo(atFit ? fill : fit, true);
        syncUrl(activePage.id, targetId);
    }
    function navigateSpatial(direction) {
        if (!activePage || !activeLayout)
            return;
        let originId = focusedMockupId;
        if (!originId) {
            // If user panned manually onto a specific mockup, move spatially from that one.
            const { width, height } = getSize();
            const worldCenterX = (width / 2 - viewport.tx) / viewport.scale;
            const worldCenterY = (height / 2 - viewport.ty) / viewport.scale;
            for (const pos of activeLayout.byId.values()) {
                const r = pos.rect;
                if (worldCenterX >= r.x &&
                    worldCenterX <= r.x + r.width &&
                    worldCenterY >= r.y &&
                    worldCenterY <= r.y + r.height) {
                    originId = pos.item.id;
                    break;
                }
            }
        }
        const target = findSpatialNeighbor(activeLayout, originId, direction);
        if (!target)
            return;
        goTo({ pageId: activePage.id, mockupId: target.item.id, animate: true, zoom: 'smart' });
    }
    changesModeBtn.addEventListener('click', () => setChangesMode(!changesMode));
    prevChangedBtn.addEventListener('click', () => stepChanged(-1));
    nextChangedBtn.addEventListener('click', () => stepChanged(1));
    listChangedBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextOpen = changedMenu.hidden;
        if (nextOpen && !changesMode) {
            setChangesMode(true);
        }
        setChangedMenuOpen(nextOpen);
    });
    function renderChangedStates() {
        for (const [id, entry] of mockupElements) {
            const changed = entry.configChanged || (activePage !== null && isDynamicallyChanged(activePage.id, id));
            if (changed) {
                entry.idLink.dataset.mcChanged = 'true';
                entry.idLink.title = 'Changed in last turn';
                entry.idLink.setAttribute('aria-label', `${id} (changed in last turn)`);
            }
            else {
                delete entry.idLink.dataset.mcChanged;
                entry.idLink.removeAttribute('title');
                entry.idLink.removeAttribute('aria-label');
            }
        }
        renderChangedControls();
    }
    function renderNotePins() {
        if (!activePage)
            return;
        const openOnPage = notes.filter((n) => n.pageId === activePage.id && n.status === 'open');
        for (const [mockupId, entry] of mockupElements) {
            entry.pinsLayer.replaceChildren();
            const mockupNotes = openOnPage.filter((n) => n.mockupId === mockupId);
            for (const note of mockupNotes) {
                const pin = document.createElement('button');
                pin.type = 'button';
                pin.className = 'mc-note-pin';
                pin.dataset.mcInteractive = 'true';
                pin.dataset.mcNoteId = note.id;
                pin.dataset.mcNoteLetter = note.letter;
                pin.textContent = note.letter;
                pin.title = note.text ? `${note.letter}: ${note.text}` : `${note.letter}: ${note.element.selector}`;
                pin.style.left = `${note.x}px`;
                pin.style.top = `${note.y}px`;
                pin.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openPopover({
                        noteId: note.id,
                        isNew: false,
                        pageId: note.pageId,
                        mockupId: note.mockupId,
                        mockupTitle: note.mockupTitle,
                        letter: note.letter,
                        x: note.x,
                        y: note.y,
                        element: note.element,
                    }, note.text);
                });
                entry.pinsLayer.appendChild(pin);
            }
            // Show draft pin immediately while the user is typing a new note
            if (activePopover?.isNew && activePopover.mockupId === mockupId) {
                const draftPin = document.createElement('span');
                draftPin.className = 'mc-note-pin';
                draftPin.dataset.mcNoteDraft = 'true';
                draftPin.textContent = activePopover.letter;
                draftPin.style.left = `${activePopover.x}px`;
                draftPin.style.top = `${activePopover.y}px`;
                entry.pinsLayer.appendChild(draftPin);
            }
        }
    }
    function setMockupMode(mockupId, mode) {
        mockupModes.set(mockupId, mode);
        const entry = mockupElements.get(mockupId);
        if (!entry)
            return;
        entry.el.dataset.mcMode = mode;
        entry.staticBtn.setAttribute('aria-pressed', String(mode === 'static'));
        entry.activeBtn.setAttribute('aria-pressed', String(mode === 'active'));
        if (entry.iframe) {
            entry.iframe.tabIndex = mode === 'active' ? 0 : -1;
        }
        if (entry.contentHost) {
            if (mode === 'static') {
                entry.contentHost.setAttribute('inert', '');
            }
            else {
                entry.contentHost.removeAttribute('inert');
            }
        }
    }
    function runCleanup(entry) {
        try {
            entry.cleanup?.();
        }
        catch {
            // Keep teardown resilient.
        }
    }
    /** Remove one mockup's card and run only its own cleanup. */
    function removeMockup(id, entry) {
        if (hoveredMockupId === id)
            clearHoverOutline();
        runCleanup(entry);
        entry.el.remove();
        mockupElements.delete(id);
    }
    function teardownPage() {
        clearHoverOutline();
        closePopover();
        for (const entry of mockupElements.values())
            runCleanup(entry);
        mockupElements.clear();
        world.replaceChildren();
    }
    function syncActivePageButtons() {
        dropdownLabel.textContent = activePage?.title ?? '';
        for (const [id, entries] of pageButtons) {
            for (const { btn } of entries) {
                if (id === activePage?.id) {
                    btn.setAttribute('aria-current', 'page');
                    if (btn.getAttribute('role') === 'option') {
                        btn.setAttribute('aria-selected', 'true');
                    }
                }
                else {
                    btn.removeAttribute('aria-current');
                    if (btn.getAttribute('role') === 'option') {
                        btn.setAttribute('aria-selected', 'false');
                    }
                }
            }
        }
    }
    /** Build one mockup card (header, toggle, frame, content). Position, size and src come from updateMockupCard. */
    function createMockupCard(pageId, item) {
        const mode = mockupModes.get(item.id) ?? 'static';
        const card = document.createElement('section');
        card.className = 'mc-mockup';
        card.dataset.mcMockupId = item.id;
        card.dataset.mcMode = mode;
        // Unified header
        const header = document.createElement('header');
        header.className = 'mc-mockup-header';
        const meta = document.createElement('div');
        meta.className = 'mc-mockup-meta';
        const idLink = document.createElement('a');
        idLink.className = 'mc-mockup-id';
        idLink.textContent = item.id;
        idLink.dataset.mcInteractive = 'true';
        idLink.addEventListener('click', (e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
                return;
            e.preventDefault();
            goTo({ pageId, mockupId: item.id, animate: true });
        });
        const titleSpan = document.createElement('span');
        titleSpan.className = 'mc-mockup-title';
        meta.append(idLink, titleSpan);
        // Right-aligned static / active toggle (defaults to static)
        const toggle = document.createElement('div');
        toggle.className = 'mc-toggle';
        toggle.setAttribute('role', 'group');
        toggle.setAttribute('aria-label', `${item.id} interaction mode`);
        toggle.dataset.mcInteractive = 'true';
        const staticBtn = document.createElement('button');
        staticBtn.type = 'button';
        staticBtn.className = 'mc-toggle-btn';
        staticBtn.dataset.mcValue = 'static';
        staticBtn.textContent = 'Static';
        staticBtn.setAttribute('aria-pressed', String(mode === 'static'));
        staticBtn.addEventListener('click', () => setMockupMode(item.id, 'static'));
        const activeBtn = document.createElement('button');
        activeBtn.type = 'button';
        activeBtn.className = 'mc-toggle-btn';
        activeBtn.dataset.mcValue = 'active';
        activeBtn.textContent = 'Active';
        activeBtn.setAttribute('aria-pressed', String(mode === 'active'));
        activeBtn.addEventListener('click', () => setMockupMode(item.id, 'active'));
        toggle.append(staticBtn, activeBtn);
        header.append(meta, toggle);
        // Frame + static shield + note overlays
        const frame = document.createElement('div');
        frame.className = 'mc-frame';
        frame.dataset.mcFrameMockupId = item.id;
        let iframe;
        let contentHost;
        let cleanup;
        if (item.render) {
            contentHost = document.createElement('div');
            contentHost.className = 'mc-frame-content';
            if (mode === 'static')
                contentHost.setAttribute('inert', '');
            const result = item.render(contentHost);
            if (typeof result === 'function')
                cleanup = result;
            frame.appendChild(contentHost);
        }
        else if (item.src) {
            iframe = document.createElement('iframe');
            iframe.className = 'mc-frame-content';
            // Off-screen boards load only once panned near; must be set before src (in updateMockupCard).
            iframe.setAttribute('loading', 'lazy');
            iframe.tabIndex = mode === 'active' ? 0 : -1;
            frame.appendChild(iframe);
        }
        const shield = document.createElement('div');
        shield.className = 'mc-static-shield';
        shield.setAttribute('aria-hidden', 'true');
        frame.appendChild(shield);
        const hoverOutline = document.createElement('div');
        hoverOutline.className = 'mc-hover-outline';
        hoverOutline.hidden = true;
        frame.appendChild(hoverOutline);
        const pinsLayer = document.createElement('div');
        pinsLayer.className = 'mc-note-pins';
        frame.appendChild(pinsLayer);
        card.append(header, frame);
        return {
            el: card,
            idLink,
            titleSpan,
            frame,
            hoverOutline,
            pinsLayer,
            staticBtn,
            activeBtn,
            iframe,
            contentHost,
            renderFn: item.render,
            cleanup,
            configChanged: Boolean(item.changed),
            title: item.title,
        };
    }
    /** Apply an item's position, size, title and src to its card; an iframe reloads only when src changed. */
    function updateMockupCard(pageId, entry, pos) {
        const { item, rect } = pos;
        entry.el.style.left = `${rect.x}px`;
        entry.el.style.top = `${rect.y}px`;
        entry.el.style.width = `${rect.width}px`;
        entry.frame.style.width = `${item.width}px`;
        entry.frame.style.height = `${item.height}px`;
        entry.titleSpan.textContent = item.title;
        entry.title = item.title;
        entry.configChanged = Boolean(item.changed);
        entry.idLink.href = buildDeepLink({ pageId, mockupId: item.id });
        if (entry.iframe) {
            entry.iframe.width = String(item.width);
            entry.iframe.height = String(item.height);
            entry.iframe.title = `${item.id} ${item.title}`;
            // Compare against what is mounted, not the previous page object (callers may mutate it in place).
            if (item.src && item.src !== entry.baseSrc) {
                entry.iframe.src = item.src;
                entry.baseSrc = item.src;
            }
        }
    }
    /** A mounted card can take the item in place only if its content is of the same kind. */
    function canReuse(entry, item) {
        if (item.render || entry.renderFn)
            return entry.renderFn === item.render;
        return Boolean(entry.iframe) === Boolean(item.src);
    }
    /**
     * Bring the world DOM in line with `page`, reusing mounted cards by mockup ID: existing iframes
     * keep their document (no reload unless src changed), only added/replaced cards are created and
     * only removed ones are torn down. Never touches the viewport.
     */
    function reconcilePage(page) {
        activePage = page;
        const layout = computePageLayout(page);
        activeLayout = layout;
        syncActivePageButtons();
        for (const child of Array.from(world.children)) {
            if (child.classList.contains('mc-group-header'))
                child.remove();
        }
        const headings = layout.groups.map((posGroup) => {
            const heading = document.createElement('h2');
            heading.className = 'mc-group-header';
            heading.textContent = posGroup.group.title;
            heading.style.left = `${posGroup.headerPos.x}px`;
            heading.style.top = `${posGroup.headerPos.y}px`;
            return heading;
        });
        world.prepend(...headings);
        for (const [id, entry] of Array.from(mockupElements)) {
            const pos = layout.byId.get(id);
            if (!pos || !canReuse(entry, pos.item))
                removeMockup(id, entry);
        }
        // Existing cards stay where they are in the DOM: moving an iframe node would reload it.
        const fragment = document.createDocumentFragment();
        for (const pos of layout.byId.values()) {
            let entry = mockupElements.get(pos.item.id);
            if (!entry) {
                entry = createMockupCard(page.id, pos.item);
                mockupElements.set(pos.item.id, entry);
                fragment.appendChild(entry.el);
            }
            updateMockupCard(page.id, entry, pos);
        }
        world.appendChild(fragment);
        if (focusedMockupId && !layout.byId.has(focusedMockupId))
            focusedMockupId = null;
        if (activePopover) {
            if (layout.byId.has(activePopover.mockupId))
                positionPopover();
            else
                closePopover();
        }
        renderChangedStates();
        renderNotePins();
        return layout;
    }
    function renderPage(page) {
        teardownPage();
        return reconcilePage(page);
    }
    function recenter(animate = true) {
        if (!activeLayout)
            return;
        const { width, height } = getSize();
        const target = computeFitViewport(activeLayout.bounds, width, height);
        animateTo(target, animate);
        focusedMockupId = null;
        focusedChangedId = null;
        renderChangedControls();
        if (activePage) {
            syncUrl(activePage.id, null);
        }
    }
    function goTo(options) {
        const resolved = resolveTarget(pages, { pageId: options.pageId ?? null, mockupId: options.mockupId ?? null }, activePage?.id ?? config.initialPageId);
        if (!resolved.page)
            return;
        // Capture the current mockup's top-edge position on screen before switching so navigation
        // keeps the top edge steady instead of vertically jumping between screens of different heights.
        let anchorTopY;
        if (activeLayout && focusedMockupId) {
            const prev = activeLayout.byId.get(focusedMockupId);
            if (prev) {
                anchorTopY = viewport.ty + prev.rect.y * viewport.scale;
            }
        }
        const pageChanged = activePage?.id !== resolved.page.id;
        if (pageChanged) {
            focusedMockupId = null;
            focusedChangedId = null;
            setChangedMenuOpen(false);
            renderPage(resolved.page);
        }
        const { width, height } = getSize();
        if (resolved.mockupId && activeLayout) {
            const targetItem = activeLayout.byId.get(resolved.mockupId);
            if (targetItem) {
                focusedMockupId = resolved.mockupId;
                const mode = options.zoom ?? 'pan';
                const targetViewport = mode === 'smart'
                    ? computeNavigateToMockup(targetItem.rect, viewport.scale, width, height, undefined, anchorTopY)
                    : mode === 'fill'
                        ? computeFillMockup(targetItem.rect, width, height, undefined, anchorTopY)
                        : mode === 'fit'
                            ? computeFitMockup(targetItem.rect, width, height)
                            : computePanToTarget(targetItem.rect, viewport.scale, width, height, anchorTopY);
                animateTo(targetViewport, options.animate ?? !pageChanged);
                syncUrl(resolved.page.id, resolved.mockupId);
                return;
            }
        }
        const saved = pageViewports.get(resolved.page.id);
        if (saved) {
            animateTo(saved, options.animate ?? false);
        }
        else {
            animateTo(computeFitViewport(activeLayout?.bounds ?? null, width, height), false);
        }
        syncUrl(resolved.page.id, null);
    }
    function findMockupEntryFromTarget(target) {
        if (!(target instanceof Element))
            return null;
        const frame = target.closest('[data-mc-frame-mockup-id]');
        const mockupId = frame?.dataset.mcFrameMockupId;
        if (!mockupId)
            return null;
        const entry = mockupElements.get(mockupId);
        return entry ? [mockupId, entry] : null;
    }
    // Pointer handling (pan in normal mode; element highlight + click-to-note in note mode)
    function isInteractiveTarget(target) {
        if (!(target instanceof Element))
            return false;
        if (target.closest('[data-mc-interactive="true"]'))
            return true;
        if (!noteMode) {
            const activeFrame = target.closest('.mc-mockup[data-mc-mode="active"] .mc-frame');
            if (activeFrame)
                return true;
        }
        return false;
    }
    const onPointerDown = (e) => {
        shiftTapCandidate = false;
        if (e.button !== 0 && e.button !== 1)
            return;
        if (e.button === 0 && isInteractiveTarget(e.target))
            return;
        // In note mode, left-click on a mockup places a note pin instead of dragging the canvas
        if (noteMode && e.button === 0 && activePage) {
            const hit = findMockupEntryFromTarget(e.target);
            if (hit) {
                e.preventDefault();
                e.stopPropagation();
                const [mockupId, entry] = hit;
                const inspected = inspectMockupElement({
                    frameEl: entry.frame,
                    iframe: entry.iframe,
                    contentHost: entry.contentHost,
                    clientX: e.clientX,
                    clientY: e.clientY,
                    scale: viewport.scale,
                });
                const frameRect = entry.frame.getBoundingClientRect();
                const localX = inspected?.localX ?? Math.round((e.clientX - frameRect.left) / viewport.scale);
                const localY = inspected?.localY ?? Math.round((e.clientY - frameRect.top) / viewport.scale);
                const element = inspected?.element ?? {
                    tag: 'frame',
                    selector: `[data-mc-mockup-id="${mockupId}"]`,
                    rect: { x: Math.max(0, localX - 16), y: Math.max(0, localY - 16), width: 32, height: 32 },
                };
                const openOnPage = notes.filter((n) => n.pageId === activePage.id && n.status === 'open');
                const letter = nextNoteLetter(openOnPage);
                clearHoverOutline();
                openPopover({
                    noteId: null,
                    isNew: true,
                    pageId: activePage.id,
                    mockupId,
                    mockupTitle: entry.title,
                    letter,
                    x: localX,
                    y: localY,
                    element,
                }, '');
                return;
            }
        }
        cancelAnimation();
        dragState = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
        root.dataset.mcDragging = 'true';
        if (typeof root.setPointerCapture === 'function') {
            try {
                root.setPointerCapture(e.pointerId);
            }
            catch {
                // Synthetic events in tests may not have an active pointer.
            }
        }
    };
    const onPointerMove = (e) => {
        if (dragState && e.pointerId === dragState.pointerId) {
            const dx = e.clientX - dragState.lastX;
            const dy = e.clientY - dragState.lastY;
            dragState.lastX = e.clientX;
            dragState.lastY = e.clientY;
            applyViewport(panBy(viewport, dx, dy));
            return;
        }
        if (!noteMode || !popoverEl.hidden) {
            clearHoverOutline();
            return;
        }
        const hit = findMockupEntryFromTarget(e.target);
        if (!hit) {
            clearHoverOutline();
            return;
        }
        const [mockupId, entry] = hit;
        const inspected = inspectMockupElement({
            frameEl: entry.frame,
            iframe: entry.iframe,
            contentHost: entry.contentHost,
            clientX: e.clientX,
            clientY: e.clientY,
            scale: viewport.scale,
        });
        if (!inspected) {
            clearHoverOutline();
            return;
        }
        if (hoveredMockupId && hoveredMockupId !== mockupId) {
            clearHoverOutline();
        }
        hoveredMockupId = mockupId;
        const { rect } = inspected.element;
        entry.hoverOutline.style.left = `${rect.x}px`;
        entry.hoverOutline.style.top = `${rect.y}px`;
        entry.hoverOutline.style.width = `${rect.width}px`;
        entry.hoverOutline.style.height = `${rect.height}px`;
        entry.hoverOutline.hidden = false;
    };
    const endDrag = (e) => {
        if (!dragState || e.pointerId !== dragState.pointerId)
            return;
        dragState = null;
        delete root.dataset.mcDragging;
        if (typeof root.releasePointerCapture === 'function') {
            try {
                root.releasePointerCapture(e.pointerId);
            }
            catch {
                // Ignore if capture was already released.
            }
        }
    };
    // Trackpad pan (two-finger scroll) + pinch/Cmd/Ctrl zoom toward cursor
    const onWheel = (e) => {
        if (e.target instanceof Element && e.target.closest('[data-mc-interactive="true"]')) {
            return;
        }
        if (!noteMode && !e.ctrlKey && !e.metaKey && e.target instanceof Element) {
            const activeFrame = e.target.closest('.mc-mockup[data-mc-mode="active"] .mc-frame');
            if (activeFrame)
                return;
        }
        e.preventDefault();
        cancelAnimation();
        const deltaFactor = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
        const dx = e.deltaX * deltaFactor;
        const dy = e.deltaY * deltaFactor;
        if (e.ctrlKey || e.metaKey) {
            const rect = root.getBoundingClientRect();
            const anchorX = e.clientX - rect.left;
            const anchorY = e.clientY - rect.top;
            const clampedDy = Math.max(-120, Math.min(120, dy));
            const zoomFactor = Math.exp(-clampedDy * 0.008);
            applyViewport(zoomAtPoint(viewport, viewport.scale * zoomFactor, anchorX, anchorY));
        }
        else {
            applyViewport(panBy(viewport, -dx, -dy));
        }
    };
    const isTypingTarget = (target) => {
        if (!(target instanceof HTMLElement))
            return false;
        const tag = target.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };
    const onKeyDown = (e) => {
        if (e.key === 'Shift') {
            if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)) {
                shiftTapCandidate = true;
                shiftDownAt = performance.now();
            }
            return;
        }
        shiftTapCandidate = false;
        if (e.key === 'Escape') {
            if (!popoverEl.hidden) {
                closePopover();
                return;
            }
            if (!changedMenu.hidden) {
                setChangedMenuOpen(false);
                return;
            }
            if (!dropdownMenu.hidden) {
                setDropdownOpen(false);
                return;
            }
            if (noteMode) {
                setNoteMode(false);
                return;
            }
            if (changesMode) {
                setChangesMode(false);
                return;
            }
        }
        if (isTypingTarget(e.target))
            return;
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
            if (e.code === 'Space' && !e.repeat && pages.length > 0) {
                e.preventDefault();
                setChangedMenuOpen(false);
                setDropdownOpen(dropdownMenu.hidden);
                return;
            }
            if (!dropdownMenu.hidden) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    movePageHighlight(1);
                    return;
                }
                if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                    e.preventDefault();
                    movePageHighlight(-1);
                    return;
                }
                if (e.key === 'Enter') {
                    e.preventDefault();
                    confirmPageHighlight();
                    return;
                }
            }
            if (!changedMenu.hidden) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    moveChangedHighlight(1);
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    moveChangedHighlight(-1);
                    return;
                }
                if (e.key === 'Enter') {
                    e.preventDefault();
                    confirmChangedHighlight();
                    return;
                }
            }
            if ((e.key === 'c' || e.key === 'C') && !e.repeat && !changedGroup.hidden) {
                e.preventDefault();
                setChangesMode(!changesMode);
                return;
            }
            if ((e.key === 'n' || e.key === 'N') && !e.repeat) {
                e.preventDefault();
                setNoteMode(!noteMode);
                return;
            }
            // Physical keys directly left of Right Shift across keyboard layouts:
            // Period (left) = zoom out, Slash (right) = zoom in.
            if (e.code === 'Period' || e.code === 'Slash') {
                e.preventDefault();
                cancelAnimation();
                const { width, height } = getSize();
                const factor = e.code === 'Slash' ? 1.25 : 1 / 1.25;
                applyViewport(zoomAtPoint(viewport, viewport.scale * factor, width / 2, height / 2));
                return;
            }
            if (changesMode && !changedGroup.hidden) {
                if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    stepChanged(-1);
                    return;
                }
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    stepChanged(1);
                    return;
                }
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setChangedMenuOpen(true);
                    return;
                }
            }
            else {
                if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    navigateSpatial('left');
                    return;
                }
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    navigateSpatial('right');
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    navigateSpatial('up');
                    return;
                }
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    navigateSpatial('down');
                    return;
                }
            }
        }
    };
    const onKeyUp = (e) => {
        if (e.key === 'Shift') {
            if (shiftTapCandidate &&
                !isTypingTarget(e.target) &&
                performance.now() - shiftDownAt < 400) {
                toggleShiftFitFill();
            }
            shiftTapCandidate = false;
        }
    };
    const onDocumentPointerDown = (e) => {
        if (!dropdownMenu.hidden && e.target instanceof Node && !dropdown.contains(e.target)) {
            setDropdownOpen(false);
        }
        if (!changedMenu.hidden && e.target instanceof Node && !changedGroup.contains(e.target)) {
            setChangedMenuOpen(false);
        }
        if (!popoverEl.hidden &&
            e.target instanceof Node &&
            !popoverEl.contains(e.target) &&
            !(e.target instanceof Element && e.target.closest('.mc-note-pin'))) {
            closePopover();
        }
    };
    // Safari trackpad pinch support
    let gestureStartScale = 1;
    const onGestureStart = (e) => {
        e.preventDefault();
        cancelAnimation();
        gestureStartScale = viewport.scale;
    };
    const onGestureChange = (e) => {
        e.preventDefault();
        const ge = e;
        if (typeof ge.scale !== 'number')
            return;
        const rect = root.getBoundingClientRect();
        const anchorX = (ge.clientX ?? rect.width / 2) - rect.left;
        const anchorY = (ge.clientY ?? rect.height / 2) - rect.top;
        applyViewport(zoomAtPoint(viewport, gestureStartScale * ge.scale, anchorX, anchorY));
    };
    const onUrlChange = () => {
        const target = parseDeepLink(window.location.search, window.location.hash);
        if (target.pageId || target.mockupId) {
            goTo({
                pageId: target.pageId ?? undefined,
                mockupId: target.mockupId ?? undefined,
                animate: true,
            });
        }
    };
    // Sync persisted notes + changedMockups from disk/localStorage so agent updates appear live
    async function syncPersistedState() {
        if (activePopover || pendingMutations > 0)
            return;
        const generation = stateGeneration;
        const loaded = await store.load();
        // A local write started meanwhile: this snapshot may predate it, so wait for the next poll.
        if (destroyed || activePopover || pendingMutations > 0 || generation !== stateGeneration)
            return;
        applyPersistedState(loaded);
    }
    const onWindowFocus = () => {
        void syncPersistedState();
    };
    const pollInterval = stateEndpoint && typeof window !== 'undefined'
        ? window.setInterval(() => {
            if (document.visibilityState === 'visible') {
                void syncPersistedState();
            }
        }, STATE_POLL_MS)
        : null;
    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerup', endDrag);
    root.addEventListener('pointercancel', endDrag);
    root.addEventListener('pointerleave', clearHoverOutline);
    root.addEventListener('wheel', onWheel, { passive: false });
    root.addEventListener('gesturestart', onGestureStart, { passive: false });
    root.addEventListener('gesturechange', onGestureChange, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('popstate', onUrlChange);
    window.addEventListener('hashchange', onUrlChange);
    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('pointerdown', onDocumentPointerDown);
    /** First render of a page (on mount, or once pages arrive): honor the URL deep link, else fit. */
    function mountInitialPage() {
        const initialTarget = parseDeepLink(window.location.search, window.location.hash);
        const initialResolved = resolveTarget(pages, initialTarget, config.initialPageId);
        if (!initialResolved.page)
            return;
        const layout = renderPage(initialResolved.page);
        const { width, height } = getSize();
        const item = initialResolved.mockupId ? layout.byId.get(initialResolved.mockupId) : undefined;
        if (item) {
            const preservedScale = readStoredScale(storageKey) ?? 1;
            applyViewport(computePanToTarget(item.rect, preservedScale, width, height), true);
            syncUrl(initialResolved.page.id, initialResolved.mockupId);
        }
        else {
            applyViewport(computeFitViewport(layout.bounds, width, height), true);
            syncUrl(initialResolved.page.id, null);
        }
    }
    function setPages(nextPages) {
        const prevPage = activePage;
        pages.splice(0, pages.length, ...nextPages);
        if (pages.length === 0)
            setDropdownOpen(false);
        renderPageButtons();
        const nextActive = prevPage ? pages.find((p) => p.id === prevPage.id) : undefined;
        if (prevPage && nextActive) {
            // Same page still present: patch it in place; viewport, modes and open popover stay put.
            reconcilePage(nextActive);
        }
        else if (prevPage) {
            // Active page was removed: fall back to another page, or tear down when none are left.
            teardownPage();
            activePage = null;
            activeLayout = null;
            focusedMockupId = null;
            focusedChangedId = null;
            setChangedMenuOpen(false);
            syncActivePageButtons();
            if (pages.length > 0) {
                goTo({ pageId: config.initialPageId, animate: false });
            }
        }
        else {
            mountInitialPage();
        }
        renderChangedStates();
    }
    /** Cache-busting reload URL: sets `_mc_r=<counter>`, keeping the existing query and hash. */
    function withReloadToken(src, token) {
        try {
            const url = new URL(src, document.baseURI || window.location.href);
            url.searchParams.set('_mc_r', String(token));
            return url.toString();
        }
        catch {
            return src;
        }
    }
    function reloadMockups(mockupIds) {
        if (mockupIds && mockupIds.length === 0)
            return;
        const only = mockupIds ? new Set(mockupIds) : null;
        reloadCounter += 1;
        for (const [id, entry] of mockupElements) {
            if (!entry.iframe || (only && !only.has(id)))
                continue;
            entry.iframe.src = withReloadToken(entry.iframe.getAttribute('src') ?? '', reloadCounter);
        }
    }
    mountInitialPage();
    void syncPersistedState();
    return {
        goTo,
        recenter,
        setMockupMode,
        setNoteMode,
        isNoteMode: () => noteMode,
        setChangesMode,
        isChangesMode: () => changesMode,
        setChangedMockups(mockupIds) {
            const changedMockups = [...mockupIds];
            commitState((state) => ({ ...state, changedMockups }));
        },
        setPages,
        reloadMockups,
        getNotes: () => [...notes],
        getViewport: () => ({ ...viewport }),
        getActivePageId: () => activePage?.id ?? null,
        destroy() {
            destroyed = true;
            cancelAnimation();
            cancelViewportFlush();
            teardownPage();
            if (pollInterval !== null) {
                window.clearInterval(pollInterval);
            }
            root.removeEventListener('pointerdown', onPointerDown);
            root.removeEventListener('pointermove', onPointerMove);
            root.removeEventListener('pointerup', endDrag);
            root.removeEventListener('pointercancel', endDrag);
            root.removeEventListener('pointerleave', clearHoverOutline);
            root.removeEventListener('wheel', onWheel);
            root.removeEventListener('gesturestart', onGestureStart);
            root.removeEventListener('gesturechange', onGestureChange);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('popstate', onUrlChange);
            window.removeEventListener('hashchange', onUrlChange);
            window.removeEventListener('focus', onWindowFocus);
            document.removeEventListener('pointerdown', onDocumentPointerDown);
            shell.remove();
        },
    };
}
//# sourceMappingURL=canvas.js.map