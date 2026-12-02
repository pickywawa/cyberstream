import { focus_target } from '../rust/generated/cyberstream';
import { isLowEnd } from '@/core/perfTier';
/**
 * Lightweight spatial navigation for remotes / keyboards (D-pad).
 *  - focusable elements: [data-f]  (buttons, links, inputs, cards)
 *  - rows:   [data-row]   left/right stays inside the row first, rows remember their last focus
 *  - scope:  [data-scope] the last mounted scope traps focus (modals, player overlay)
 *  - long press on OK: elements with [data-lp] receive a `longpress` CustomEvent
 *  - explicit links: [data-nav-up|down|left|right="selector"] go to that element in that direction;
 *    [data-nav-skip] is left out of Up / Down (reached from the side only)
 *  - tab rows: [data-row][data-tabs]  entering one focuses its current tab (`.active`), and a tab
 *    reached with left/right is opened by itself after a short pause (no OK needed);
 *    [data-noauto] items (toggles) still need OK
 */
type Dir = 'up' | 'down' | 'left' | 'right';

const KEY_DIR: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
let backHandler: () => boolean = () => false;
let keyInterceptor: ((e: KeyboardEvent) => boolean) | null = null;
let smooth = true;

export function setBackHandler(fn: () => boolean) {
  backHandler = fn;
}
/** player etc. can take over raw keys (return true = handled) */
export function setKeyInterceptor(fn: ((e: KeyboardEvent) => boolean) | null) {
  keyInterceptor = fn;
}
export function setSmoothScroll(v: boolean) {
  smooth = v && !isLowEnd();
}

function visible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.closest('[inert]')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export function currentScope(): HTMLElement {
  const scopes = document.querySelectorAll<HTMLElement>('[data-scope]');
  for (let i = scopes.length - 1; i >= 0; i--) if (visible(scopes[i])) return scopes[i];
  return document.body;
}

function focusables(root: Element): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-f]')).filter(visible);
}

/** a film / series page (stack page) keeps the main tabs and the update strip reachable above it */
const OPEN_ABOVE = '.topnav [data-f], .update-banner [data-f]';
const isStackScope = (scope: Element) => scope.classList.contains('stack-page');
function inScope(scope: Element, el: Element): boolean {
  return scope.contains(el) || (isStackScope(scope) && !!el.closest('.topnav, .update-banner'));
}
function scopeItems(scope: Element): HTMLElement[] {
  const list = Array.from(scope.querySelectorAll<HTMLElement>('[data-f]'));
  if (isStackScope(scope)) list.push(...document.querySelectorAll<HTMLElement>(OPEN_ABOVE));
  return list;
}

export function focusEl(el: HTMLElement | null | undefined, scroll = true) {
  if (!el) return;
  const prev = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement.getBoundingClientRect() : null;
  el.focus({ preventScroll: true });
  if (!scroll) return;
  // the featured banner sits at the top of its page: show it whole (back up from the rows below)
  if (el.closest('.hero, .detail-hero')) {
    const box = scrollParent(el);
    if (box) return box.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  }
  // Home's category bar: Home itself puts it under the top bar (toBar); only the strip scrolls sideways
  // (scrollIntoView would move the page to honour its scroll-padding, then toBar back: a jolt on each move)
  const strip = el.closest<HTMLElement>('.home-cats');
  if (strip) {
    const s = strip.getBoundingClientRect(), r = el.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(strip).paddingLeft) || 0;
    const dx = r.left < s.left + pad ? r.left - s.left - pad : r.right > s.right - pad ? r.right - s.right + pad : 0;
    if (dx) strip.scrollBy({ left: dx, behavior: smooth ? 'smooth' : 'auto' });
    return;
  }
  // Home's shelves: the focused card's row is centred vertically on screen (better view of the row),
  // except when that would scroll against the move: going down to a card still in the upper half of
  // the screen (or up to one in the lower half), the page stays put unless the card is cut off
  let block: ScrollLogicalPosition = el.closest('.home-shelves') ? 'center' : 'nearest';
  if (block === 'center' && prev) {
    const r = el.getBoundingClientRect();
    const off = r.top + r.height / 2 - window.innerHeight / 2;
    if ((r.top > prev.bottom - 1 && off < 0) || (r.bottom < prev.top + 1 && off > 0)) block = 'nearest';
  }
  el.scrollIntoView({ block, inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
}
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

export function focusFirst(root: Element = currentScope()) {
  const auto = root.querySelector<HTMLElement>('[data-autofocus]');
  if (auto && visible(auto)) return focusEl(auto);
  const list = focusables(root);
  if (list.length) focusEl(list[0]);
}

/** current tab of a tab row */
function currentTab(row: Element): HTMLElement | null {
  const el = row.querySelector<HTMLElement>('[data-f].active:not([data-noauto])');
  return el && visible(el) ? el : null;
}

let autoTimer: number | null = null;
/** a tab focused with the remote opens after a short pause (passing over tabs doesn't load each) */
function autoSelect(el: HTMLElement) {
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = null;
  if (!el.closest('[data-tabs]') || el.hasAttribute('data-noauto') || el.classList.contains('active')) return;
  autoTimer = window.setTimeout(() => {
    autoTimer = null;
    if (document.activeElement === el && el.isConnected) el.click();
  }, 350);
}

function best(from: HTMLElement, cands: HTMLElement[], dir: Dir): HTMLElement | null {
  const a = from.getBoundingClientRect();
  const rects = new Float64Array(cands.length * 4);
  cands.forEach((el, i) => {
    if (el === from || el.hasAttribute('disabled') || el.closest('[inert]')) return;
    const {left,top,right,bottom} = el.getBoundingClientRect();
    rects.set([left,top,right,bottom], i*4);
  });
  const idx = focus_target(new Float64Array([a.left,a.top,a.right,a.bottom]), rects, dir);
  return cands[idx] || null;
}

/** the first item of the next shelf with something selectable (its cards before its "All" link) */
function neighbourShelf(row: Element, dir: 'up' | 'down'): HTMLElement | null {
  const shelf = row.closest('.home-shelves > *, .replay-shelves > *');
  if (!shelf) return null;
  const step = (el: Element) => (dir === 'up' ? el.previousElementSibling : el.nextElementSibling);
  for (let s = step(shelf); s; s = step(s)) {
    for (const sel of ['[data-row] [data-f]', '[data-f]']) {
      for (const el of s.querySelectorAll<HTMLElement>(sel)) if (visible(el)) return el;
    }
  }
  return null;
}

export function move(dir: Dir): boolean {
  const scope = currentScope();
  const active = document.activeElement as HTMLElement | null;
  if (!active || !inScope(scope, active) || !active.hasAttribute('data-f')) {
    focusFirst(scope);
    return true;
  }
  // Up from any main tab: straight to the update strip's install button (whatever the tab's
  // position). Without a strip, stay put (it used to jump to content scrolled out of view above).
  if (dir === 'up' && active.closest('.topnav')) {
    const strip = Array.from(document.querySelectorAll<HTMLElement>('.update-banner [data-f]')).filter(visible);
    if (strip.length) focusEl(strip.find((e) => e.classList.contains('primary')) || strip[0], false);
    return true;
  }
  // and Down from that strip back to the current tab
  if (dir === 'down' && active.closest('.update-banner')) {
    const tabs = document.querySelector('.topnav [data-tabs]');
    const tab = tabs && currentTab(tabs);
    if (tab) {
      focusEl(tab, false);
      return true;
    }
  }
  const link = active.getAttribute(`data-nav-${dir}`);
  const linked = link ? document.querySelector<HTMLElement>(link) : null;
  if (linked && visible(linked)) {
    focusEl(linked, !linked.closest('.topnav'));
    return true;
  }
  const row = active.closest('[data-row]');
  // low-end device, Home's / Contenus' shelves: Up / Down only looks at the shelf above / below (measuring
  // the hundreds of cards of the page on every press is what makes a weak TV lag)
  if (row && (dir === 'up' || dir === 'down') && isLowEnd()) {
    const t = neighbourShelf(row, dir);
    if (t) {
      focusEl(t);
      return true;
    }
  }
  // 1. horizontal moves stay inside the row
  if (row && (dir === 'left' || dir === 'right')) {
    const inRow = Array.from(row.querySelectorAll<HTMLElement>('[data-f]'));
    const t = best(active, inRow, dir);
    if (t) {
      focusEl(t);
      autoSelect(t);
      return true;
    }
    if (row.hasAttribute('data-row-lock')) return true;
  }
  const vertical = dir === 'up' || dir === 'down';
  const all = scopeItems(scope).filter((e) => !vertical || !e.hasAttribute('data-nav-skip'));
  const others = row && vertical ? all.filter((e) => !row.contains(e)) : all;
  // the floating Back button (always shown, top left) is reached from the page's header only:
  // lower down, Up goes to the row above (it used to grab the focus as soon as the page was scrolled)
  const nearBack = !!active.closest('.hero, .detail-hero, .page-header');
  const pick = (list: HTMLElement[]) =>
    (nearBack ? null : best(active, list.filter((e) => !e.classList.contains('back-btn')), dir)) || best(active, list, dir);
  // from the page, its own content comes before the fixed top bar: Up from a row goes to the one
  // above (the banner, a page's first buttons) even when that one is scrolled out of view, past the bar
  const fromPage = !active.closest('.topnav, .update-banner');
  let target = (fromPage ? pick(others.filter((e) => !e.closest('.topnav, .update-banner'))) : null) || pick(others);
  // a tab row lying between here and the target is never skipped (the closest wins).
  // The fixed top bar is left out: a target scrolled out of view above (the banner, a page's
  // first buttons) would otherwise put it "between" and Up would land on Home.
  if (target && (dir === 'up' || dir === 'down')) {
    const a = active.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    let gap = Infinity;
    for (const r of scope.querySelectorAll<HTMLElement>('[data-row][data-tabs]')) {
      if (r === row || r.contains(target) || !visible(r) || r.closest('.topnav')) continue;
      const rr = r.getBoundingClientRect();
      const between = dir === 'up' ? rr.bottom <= a.top + 4 && rr.top >= t.bottom - 4 : rr.top >= a.bottom - 4 && rr.bottom <= t.top + 4;
      const d = dir === 'up' ? a.top - rr.bottom : rr.top - a.bottom;
      const el = between && d < gap ? currentTab(r) || best(active, focusables(r), dir) : null;
      if (el) (gap = d), (target = el);
    }
  }
  // 2. entering a row from above / below: a tab row gives its current tab, a section (rail, button
  //    row) its first item, not the one nearest in the column (the player's bars keep the nearest)
  if (target) {
    const trow = target.closest('[data-row]');
    const cur = trow && trow !== row && trow.hasAttribute('data-tabs') ? currentTab(trow) : null;
    if (cur) target = cur;
    else if (trow && trow !== row && (dir === 'up' || dir === 'down') && !trow.closest('.player, .topnav')) {
      const first = focusables(trow).find((e) => !e.hasAttribute('disabled'));
      if (first) target = first;
    }
  }
  if (target) {
    focusEl(target);
    return true;
  }
  return false;
}

const isTextInput = (el: Element | null) =>
  !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes((el as HTMLInputElement).type)));

let lpTimer: number | null = null;
let lpFired = false;
let lastLp = 0;
/** fire a longpress once (touch long-press triggers both our timer and `contextmenu`) */
function fireLp(el: HTMLElement) {
  if (Date.now() - lastLp < 800) return;
  lastLp = Date.now();
  lpFired = true;
  el.dispatchEvent(new CustomEvent('longpress', { bubbles: true }));
}

function onKeyDown(e: KeyboardEvent) {
  if (keyInterceptor && keyInterceptor(e)) {
    e.preventDefault();
    return;
  }
  const active = document.activeElement as HTMLElement | null;
  const dir = KEY_DIR[e.key];
  if (dir) {
    if (isTextInput(active) && (dir === 'left' || dir === 'right')) {
      const inp = active as HTMLInputElement;
      const atEdge = dir === 'left' ? inp.selectionStart === 0 : inp.selectionEnd === inp.value.length;
      if (!atEdge) return;
    }
    if (move(dir)) e.preventDefault();
    return;
  }
  if (e.key === 'Enter' && active?.hasAttribute('data-lp')) {
    e.preventDefault();
    if (e.repeat) return;
    lpFired = false;
    lpTimer = window.setTimeout(() => {
      lpTimer = null;
      fireLp(active);
    }, 600);
    return;
  }
  if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack' || (e.key === 'Backspace' && !isTextInput(active))) {
    if (backHandler()) e.preventDefault();
  }
}

function onKeyUp(e: KeyboardEvent) {
  if (e.key !== 'Enter') return;
  const active = document.activeElement as HTMLElement | null;
  if (!active?.hasAttribute('data-lp')) return;
  if (lpTimer) {
    clearTimeout(lpTimer);
    lpTimer = null;
    if (!lpFired) active.click();
  }
}

/** pointer long-press for touch/mouse */
function onPointerDown(e: PointerEvent) {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-lp]');
  if (!el) return;
  lpFired = false;
  const sx = e.clientX;
  const sy = e.clientY;
  const timer = window.setTimeout(() => {
    fireLp(el);
    navigator.vibrate?.(20);
  }, 550);
  const cancel = (ev: PointerEvent) => {
    if (ev.type === 'pointermove' && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 10) return;
    clearTimeout(timer);
    window.removeEventListener('pointerup', cancel);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('pointermove', cancel);
  };
  window.addEventListener('pointerup', cancel);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('pointermove', cancel);
}

function onClickCapture(e: MouseEvent) {
  if (lpFired) {
    lpFired = false;
    if ((e.target as HTMLElement).closest('[data-lp]')) {
      e.stopPropagation();
      e.preventDefault();
    }
  }
}

function onContextMenu(e: MouseEvent) {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-lp]');
  if (!el) return;
  e.preventDefault();
  fireLp(el);
}

export function installSpatialNav() {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('click', onClickCapture, true);
  window.addEventListener('contextmenu', onContextMenu);
}
