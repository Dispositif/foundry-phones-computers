import { MODULE_ID } from "./constants.js";

/**
 * Where each device window was last left, in this browser: its left edge and its bottom edge,
 * so a window that changes height (the wrist comm putting its display away) keeps its base in place.
 */
const storeKey = () => `${MODULE_ID}.devicePos.${game.world?.id}.${game.user?.id}`;

function loadAll() {
  try {
    return JSON.parse(localStorage.getItem(storeKey()) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/** Remembers a device window's place (pos: left, top, height in pixels). */
export function saveDevicePos(uuid, pos) {
  if (!uuid || ![pos?.left, pos?.top, pos?.height].every(Number.isFinite)) return;
  try {
    const all = loadAll();
    all[uuid] = { left: Math.round(pos.left), bottom: Math.round(pos.top + pos.height), width: Math.round(pos.width), height: Math.round(pos.height) };
    localStorage.setItem(storeKey(), JSON.stringify(all));
  } catch {}
}

/** Left and top for a device window of this height, where it was left (kept on screen), or null. */
export function devicePos(uuid, height) {
  const p = loadAll()[uuid];
  if (!p || !Number.isFinite(height)) return null;
  const top = Math.max(0, Math.min(p.bottom - height, window.innerHeight - height));
  const left = Math.max(0, Math.min(p.left, window.innerWidth - 80));
  return { left, top };
}

/** Size a resizable device window was left at (Neural HUD), or null. */
export function deviceSize(uuid) {
  const p = loadAll()[uuid];
  return Number.isFinite(p?.width) && Number.isFinite(p?.height) ? { width: p.width, height: p.height } : null;
}

/** Pager and jammer windows: back where they were on first render, remembered when closed. */
export function placeOnce(app) {
  if (app._sptPlaced) return;
  app._sptPlaced = true;
  const pos = devicePos(app.uuid, app.element?.offsetHeight);
  if (pos) app.setPosition(pos);
}

export function rememberPlace(app) {
  const el = app.element;
  if (el) saveDevicePos(app.uuid, { left: app.position.left, top: app.position.top, height: el.offsetHeight });
}

/**
 * Lets a device window be moved by dragging its body, not only its title bar: a press on the shell
 * (or anywhere but the controls) drags it. Buttons, keys, fields and links keep their own clicks;
 * with `screen: false`, the screen (.window-content) does not drag either.
 * Bound once per window element; active while the element has the class "spt-body-drag".
 */
export function dragByBody(app, { screen = false } = {}) {
  const el = app.element;
  if (!el || el.dataset.sptBodyDrag) return;
  el.dataset.sptBodyDrag = "1";
  const skip = ["button", "a", "input", "textarea", "select", "label", "[data-action]", "[data-spt-key]", "[data-spt-digit]", ".window-header", ".controls-dropdown", ...(screen ? [] : [".window-content"])].join(", ");
  el.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !el.classList.contains("spt-body-drag") || ev.target.closest(skip)) return;
    ev.preventDefault();
    const start = { x: ev.clientX, y: ev.clientY, left: app.position.left, top: app.position.top };
    const move = (e) => app.setPosition({ left: start.left + e.clientX - start.x, top: start.top + e.clientY - start.y });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  });
}

/**
 * A window drawn at a fixed width and zoomed to its own (the Morse radio, the radio base): the width a
 * player left it at (by device, in this browser), its first size, and the zoom of its content (cssVar).
 * First width: the screen's width share (or what its height allows) times scale, at least least x width.
 */
export class ZoomedWidth {
  constructor({ key, width, height, share, scale = 1, least, minZoom, cssVar }) {
    Object.assign(this, { key, width, height, share, scale, least, minZoom, cssVar });
  }

  storeKey() {
    return `${MODULE_ID}.${this.key}.${game.world?.id}.${game.user?.id}`;
  }

  saved(uuid) {
    try {
      const w = JSON.parse(localStorage.getItem(this.storeKey()) ?? "{}")?.[uuid];
      return Number.isFinite(w) ? w : null;
    } catch {
      return null;
    }
  }

  save(uuid, width) {
    if (!Number.isFinite(width)) return;
    try {
      const all = JSON.parse(localStorage.getItem(this.storeKey()) ?? "{}") ?? {};
      all[uuid] = Math.round(width);
      localStorage.setItem(this.storeKey(), JSON.stringify(all));
    } catch {}
  }

  firstWidth() {
    const byHeight = ((window.innerHeight - 90) / this.height) * this.width;
    return Math.round(Math.max(this.width * this.least, Math.min(window.innerWidth * this.share, byHeight) * this.scale));
  }

  zoom(app, width) {
    const z = Math.max(this.minZoom, Math.min(2.5, width / this.width));
    app.element?.style.setProperty(this.cssVar, z.toFixed(3));
  }

  /** First render: the width it was left at, else the first width, in the middle of the screen. */
  place(app, { remember = true } = {}) {
    if (app._sptPlaced) return;
    const saved = remember ? this.saved(app.uuid) : null;
    app._sizing = true;
    app.setPosition({ width: saved ?? this.firstWidth() });
    if (!saved) {
      // New size: centred (a place remembered for a smaller window would not fit).
      const { width } = app.position;
      app.setPosition({ left: Math.max(0, (window.innerWidth - width) / 2), top: Math.max(0, (window.innerHeight - app.element.offsetHeight) / 2) });
      app._sptPlaced = true;
    }
    app._sizing = false;
  }

  /** In setPosition: a new width zooms the content, the height follows, a player's resize is remembered. */
  position(app, position, { remember = true } = {}) {
    if (!position.width) return position;
    this.zoom(app, position.width);
    if (remember && app.rendered && !app._sizing) this.save(app.uuid, position.width);
    return { ...position, height: "auto" };
  }
}
