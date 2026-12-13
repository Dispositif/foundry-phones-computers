import { ApplicationV2, DialogV2, MODULE_ID, SOCKET } from "./constants.js";
import { allRadios, getLog, getPhoneData, holders, isFixed, isRadio, mutateLog, patchLog, skinOf } from "./devices.js";
import { senderHolds } from "./gm-actions.js";
import { CARD, LOOK_TONES, MAX_CHARS, MAX_PLAYER_WORDS, countWords, decode, encode, limitWords, fitUnit, normalize, playMorse, schedule } from "./morse.js";
import { deviceNotice, esc, isActiveGM, rerenderAll } from "./util.js";
import { CarriedWindow } from "./carried-window.js";
import { t } from "./i18n.js";
import { editPhoneDialog } from "./dialogs.js";
import { placeOnce } from "./window-pos.js";
/* -------------------------------------------- */
/*  Morse radio: HF set, paper pad, messages    */
/*  exchanged with the GM, heard by the table   */
/* -------------------------------------------- */

/*
 * Stored on the device flag: postit (written by the GM or the holder), freq (the channel the TUNING
 * knob is on, MHz), and the messages in the device log as { id, t, kind: "morse", dir, text, freq, ... }: dir "out" = sent from the radio to the GM (seen: false
 * until the GM reads it), dir "in" = sent by the GM (decoded: the clear text shows on the pad;
 * revealed: shown later by the GM). text is the telegram text actually keyed (normalized).
 * The clear text of an undecoded message is on the item: the dots and dashes say as much to anyone
 * who reads Morse, which is the game.
 *
 * A transmission lives in the browsers: everyone hears it (one "play" socket message, the code and
 * its speed), the windows open on that radio animate it (lamps, needle, the sheet).
 */

/** Pause between the end of the beeps and the clear text written by hand, then one letter every WRITE_MS. */
const WRITE_DELAY_MS = 500;
const WRITE_MS = 55;
const TICK_MS = 30;

/** Morse messages of a device, oldest first (the pad's pages). */
export function morseLog(phone) {
  return getLog(phone).filter((e) => e.kind === "morse").sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
}

/** The pad's pages: the messages, less the sheets a player tore off (the GM still has them in Messages). */
export function padLog(phone) {
  return morseLog(phone).filter((e) => !e.torn);
}

/** Messages sent from the radio that the GM has not read yet. */
export function unseenMorse(phone) {
  return morseLog(phone).filter((e) => e.dir === "out" && e.seen === false).length;
}

/** Radios the current player can use (carried, given, or installed where they are). */
export function myRadios() {
  if (game.user.isGM) return [];
  return allRadios().filter((p) => holders(p).some((u) => u.id === game.user.id));
}

/** Frequency read from the post-it (MHz, between 3 and 8), or null. */
export function postitFrequency(text) {
  for (const m of String(text ?? "").matchAll(/(\d+)[.,](\d+)/g)) {
    const f = Number(`${m[1]}.${m[2]}`);
    if (f >= 3 && f <= 8) return f;
  }
  return null;
}

/** The five channels of the TUNING knob (MHz); the post-it's frequency takes the place of the nearest one. */
const CHANNELS = [3.815, 4.63, 5.29, 6.42, 7.185];
export const POSTIT_MAX = 200;

export function radioChannels(postit) {
  const f = postitFrequency(postit);
  const list = [...CHANNELS];
  if (f !== null && !list.includes(f)) {
    const near = list.reduce((best, c, i) => (Math.abs(c - f) < Math.abs(list[best] - f) ? i : best), 0);
    list[near] = f;
  }
  return list.sort((a, b) => a - b);
}

/** The channel the radio is on: the one chosen with the knob, else the post-it's, else the default. */
export function radioFreq(phone) {
  const list = radioChannels(phone?.postit);
  const f = Number(phone?.freq);
  if (list.includes(f)) return f;
  return postitFrequency(phone?.postit) ?? 6.42;
}

/** Telegram style: the telegraph office and the ship's wireless send STOP for a full stop. */
const TELEGRAM_LOOKS = new Set(["telegraph", "ship"]);
function stopStyle(phone) {
  return TELEGRAM_LOOKS.has(skinOf(phone)) ? { stop: "telegram" } : {};
}

/** The wired telegraph: a line selector (the GM names the lines) instead of the tuning. */
export function isTelegraph(phone) {
  return skinOf(phone) === "telegraph";
}

/** The telegraph's lines: the GM's list (comma separated, five at most), else the default towns. */
export function telegraphLines(phone) {
  const list = String(phone?.lines || t("Radio.LinesDefault")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
  return list.length ? list : [t("Radio.LinesDefault").split(",")[0].trim()];
}

/** The line the telegraph is on. */
export function telegraphLine(phone) {
  const list = telegraphLines(phone);
  return list.includes(phone?.line) ? phone.line : list[0];
}

/** Where a message goes: the line of a telegraph, the frequency of a radio (stored with the message). */
function tuning(phone) {
  return isTelegraph(phone) ? { line: telegraphLine(phone) } : { freq: radioFreq(phone) };
}

/** The ship's dial reads wavelengths: "47 m" for 6.420 MHz. */
export function waveLabel(f) {
  return Number.isFinite(Number(f)) && Number(f) > 0 ? `${Math.round(300 / Number(f))} m` : "";
}

/** "6.420 MHz" */
export function freqLabel(f) {
  return Number.isFinite(Number(f)) ? `${Number(f).toFixed(3)} MHz` : "";
}

/* -------------------------------------------- */
/*  On the air                                  */
/* -------------------------------------------- */

/*
 * Transmissions in progress in this browser, by radio uuid: { entryId, dir, sched, t0, text, write,
 * replay, sound }. t0: when the first beep sounds (performance.now()). write: the clear text is
 * written on the pad after the beeps (a decoded message, or a reveal: no beeps then).
 */
const live = new Map();
let ticker = null;

/** Is this radio transmitting or receiving right now? */
export function onAir(uuid) {
  return live.has(uuid);
}

function startLive(uuid, { entryId, dir, code = "", unit, write = false, replay = false, text = "", sound = true }) {
  stopLive(uuid);
  const sched = schedule(code, unit ?? fitUnit(code));
  const entry = { entryId, dir, sched, t0: performance.now() + 30, text, write, replay, sound: null };
  const look = skinOf(getPhoneData(fromUuidSync(uuid)) ?? {});
  if (sound && sched.tones.length) entry.sound = playMorse(sched, { src: LOOK_TONES[look] ?? LOOK_TONES.suitcase });
  entry.end = entry.t0 + sched.total + (write ? WRITE_DELAY_MS + writeLength(uuid, entry) * WRITE_MS : 0) + 300;
  live.set(uuid, entry);
  // A message received: the holder's window opens on it (a replay neither opens nor moves anything).
  const p = radioEntry(uuid);
  if (dir === "in" && !replay && !game.user.isGM && p && holders(p).some((u) => u.id === game.user.id)) openRadio(uuid);
  // Every window on it turns to that message (one just opened too, before its first render).
  if (!replay) for (const w of [RadioWindow.windows.get(uuid), RadioWindow.viewers.get(uuid)]) if (w) w.page = entryId;
  rerenderRadio(uuid);
  if (!ticker) ticker = setInterval(tick, TICK_MS);
}

/** The windows open on a radio in this browser: its own, and a copy someone shows. */
function radioWindows(uuid) {
  return [RadioWindow.windows.get(uuid), RadioWindow.viewers.get(uuid)].filter((w) => w?.rendered);
}

function stopLive(uuid) {
  const entry = live.get(uuid);
  if (!entry) return;
  entry.sound?.stop();
  live.delete(uuid);
}

/** Letters to write by hand for this transmission (its text, or the entry's once it is stored). */
function writeLength(uuid, entry) {
  return (entry.text || findEntry(uuid, entry.entryId)?.text || "").length;
}

function tick() {
  const now = performance.now();
  for (const [uuid, entry] of live) {
    if (now >= entry.end) {
      live.delete(uuid);
      rerenderRadio(uuid);
      continue;
    }
    for (const w of radioWindows(uuid)) w._tick(entry, now);
  }
  if (!live.size) {
    clearInterval(ticker);
    ticker = null;
  }
}

function radioEntry(uuid) {
  const item = fromUuidSync(uuid);
  const phone = getPhoneData(item);
  return isRadio(phone) ? { item, phone, actor: item.parent instanceof Actor ? item.parent : null } : null;
}

function findEntry(uuid, id) {
  const p = radioEntry(uuid);
  return p ? morseLog(p.phone).find((e) => e.id === id) ?? null : null;
}

/** Sends the transmission to the whole table, and plays it here. */
function broadcast(uuid, data, { text = "" } = {}) {
  game.socket.emit(SOCKET, { type: "morse", action: "play", uuid, ...data, userId: game.user.id });
  startLive(uuid, { ...data, text });
}

/** GM: a player starts transmitting: a short notice with the clear text, right away (never in the chat). */
function notifyGm({ uuid, code, userId }) {
  if (!game.user.isGM) return;
  const phone = getPhoneData(fromUuidSync(uuid));
  if (!isRadio(phone)) return;
  const user = game.users.get(userId);
  let text = decode(code ?? "");
  if (text.length > 140) text = `${text.slice(0, 139)}…`;
  ui.notifications.info(`<i class="fas spt-ico-radio"></i> ${t("Radio.GmNotify", { radio: esc(phone.label ?? ""), who: esc(user?.character?.name ?? user?.name ?? "?"), text: esc(text) })}`);
}

/** Someone transmits (a player, or the GM): every browser hears it, the windows on that radio show it. */
export function onMorse(data) {
  if (data.action === "play") {
    if (data.dir === "out" && !data.replay) notifyGm(data);
    return startLive(data.uuid, data);
  }
  if (data.action === "reveal") return startLive(data.uuid, { entryId: data.entryId, dir: "in", write: true, sound: false });
  if (data.action === "tx" && isActiveGM()) return onPlayerTx(data);
  if (data.action === "set" && isActiveGM()) return onPlayerSet(data);
  if (data.action === "show") return onShow(data);
  if (data.action === "tear" && isActiveGM()) return onPlayerTear(data);
  if (data.action === "stop") {
    stopLive(data.uuid);
    return rerenderRadio(data.uuid);
  }
}

/* -------------------------------------------- */
/*  Player: writes on the pad, transmits        */
/* -------------------------------------------- */

/**
 * Transmits a message from this radio to the GM: the whole table hears it, the clear text goes to the
 * GM's Messages tab. Returns false when nothing was sent (empty, already on the air, no GM).
 */
export async function transmit(uuid, raw) {
  const p = radioEntry(uuid);
  if (!p) return false;
  if (live.has(uuid)) return deviceNotice(t("Radio.Busy"), { warn: true }), false;
  const text = normalize(limitWords(String(raw ?? "").slice(0, MAX_CHARS)).trim(), stopStyle(p.phone));
  if (!text) return deviceNotice(t("Radio.Empty"), { warn: true }), false;
  if (!game.users.activeGM) return deviceNotice(t("Net.GmAbsent"), { warn: true }), false;
  const entry = { id: foundry.utils.randomID(), t: Date.now(), kind: "morse", dir: "out", text, ...tuning(p.phone), seen: false };
  const code = encode(text);
  broadcast(uuid, { entryId: entry.id, dir: "out", code, unit: fitUnit(code) }, { text });
  // The holder writes the history; an installed station (a world item) is written by the GM.
  if (p.item.isOwner) await mutateLog(p.item, (log) => [entry, ...log]);
  else game.socket.emit(SOCKET, { type: "morse", action: "tx", itemUuid: uuid, entry, userId: game.user.id });
  return true;
}

/** Active GM: a player who does not own the radio transmitted from it. */
function onPlayerTx({ itemUuid, entry, userId }) {
  const item = fromUuidSync(itemUuid);
  if (!isRadio(getPhoneData(item)) || !senderHolds(item, userId)) return;
  const text = normalize(limitWords(String(entry?.text ?? "").slice(0, MAX_CHARS)).trim(), stopStyle(getPhoneData(item)));
  if (!text || typeof entry?.id !== "string") return;
  const at = tuning(getPhoneData(item));
  return mutateLog(item, (log) => (log.some((e) => e.id === entry.id) ? null : [{ id: entry.id, t: Date.now(), kind: "morse", dir: "out", text, ...at, seen: false }, ...log]));
}

/**
 * The holder changes the radio: its channel (TUNING) or its post-it. Written directly when they own
 * it, else by the active GM (an installed station is a world item).
 */
export function setRadio(uuid, patch) {
  const p = radioEntry(uuid);
  if (!p) return;
  const data = cleanRadioPatch(p.phone, patch);
  if (!data) return;
  if (p.item.isOwner) return p.item.update(radioUpdate(data));
  if (game.users.activeGM) game.socket.emit(SOCKET, { type: "morse", action: "set", itemUuid: uuid, patch: data, userId: game.user.id });
}

function cleanRadioPatch(phone, patch) {
  const data = {};
  if (patch?.freq !== undefined) {
    const f = Number(patch.freq);
    if (radioChannels(phone.postit).includes(f) && f !== phone.freq) data.freq = f;
  }
  if (patch?.line !== undefined && telegraphLines(phone).includes(patch.line) && patch.line !== phone.line) data.line = patch.line;
  if (patch?.postit !== undefined) {
    const text = String(patch.postit ?? "").slice(0, POSTIT_MAX);
    if (text !== (phone.postit ?? "")) data.postit = text;
  }
  return Object.keys(data).length ? data : null;
}

const radioUpdate = (data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [`flags.${MODULE_ID}.phone.${k}`, v]));

/** Active GM: a holder who does not own the radio tuned it or wrote on its post-it. */
function onPlayerSet({ itemUuid, patch, userId }) {
  const item = fromUuidSync(itemUuid);
  const phone = getPhoneData(item);
  if (!isRadio(phone) || !senderHolds(item, userId)) return;
  const data = cleanRadioPatch(phone, patch);
  if (data) return item.update(radioUpdate(data));
}

/* -------------------------------------------- */
/*  GM: transmits to a radio, replays, reveals  */
/* -------------------------------------------- */

/** GM: transmits a message to a radio. decoded: each letter shows on the pad under its code. */
export async function gmTransmit(uuid, raw, { decoded = true } = {}) {
  const p = radioEntry(uuid);
  if (!p || !game.user.isGM) return false;
  if (live.has(uuid)) return ui.notifications.warn(t("Radio.Busy")), false;
  const text = normalize(String(raw ?? "").slice(0, MAX_CHARS * 2), stopStyle(p.phone));
  if (!text) return ui.notifications.warn(t("Radio.Empty")), false;
  const entry = { id: foundry.utils.randomID(), t: Date.now(), kind: "morse", dir: "in", text, ...tuning(p.phone), decoded: !!decoded };
  // Stored first: the pads that animate it find the message.
  await mutateLog(p.item, (log) => [entry, ...log]);
  const code = encode(text);
  // Decoded: each letter shows under its code as the code ends (no writing afterwards).
  broadcast(uuid, { entryId: entry.id, dir: "in", code, unit: fitUnit(code) });
  return true;
}

/** GM: plays a message again for the whole table (the pads highlight it, nothing changes). */
export function replay(uuid, entryId) {
  const e = findEntry(uuid, entryId);
  if (!e || !game.user.isGM) return;
  const code = encode(e.text);
  broadcast(uuid, { entryId, dir: e.dir, code, unit: fitUnit(code), replay: true });
}

/** GM: an undecoded message is revealed: its clear text writes itself under the Morse (kept). */
export async function reveal(uuid, entryId) {
  const p = radioEntry(uuid);
  if (!p || !game.user.isGM) return;
  await patchLog(p.item, (e) => e.kind === "morse" && e.id === entryId, { revealed: true });
  game.socket.emit(SOCKET, { type: "morse", action: "reveal", uuid, entryId });
  startLive(uuid, { entryId, dir: "in", write: true, sound: false });
}

/** GM: deletes a message from the radio's history (after a confirmation); stops it if it is playing. */
export async function deleteMorse(uuid, entryId) {
  const p = radioEntry(uuid);
  if (!p || !game.user.isGM || !findEntry(uuid, entryId)) return false;
  const ok = await DialogV2.confirm({ classes: ["spt-dialog"], window: { title: t("Radio.Delete"), icon: "fas fa-trash" }, content: `<p>${t("Radio.DeleteConfirm")}</p>`, rejectClose: false });
  if (!ok) return false;
  if (live.get(uuid)?.entryId === entryId) {
    game.socket.emit(SOCKET, { type: "morse", action: "stop", uuid });
    stopLive(uuid);
  }
  await mutateLog(p.item, (log) => log.filter((e) => !(e.kind === "morse" && e.id === entryId)));
  return true;
}

/**
 * A player tears a sheet off the pad: the message leaves the radio's pages, the GM keeps it in Messages.
 * Written directly when they own the radio, else by the active GM.
 */
export async function tearMorse(uuid, entryId) {
  const p = radioEntry(uuid);
  if (!p || game.user.isGM || !findEntry(uuid, entryId)) return false;
  const ok = await DialogV2.confirm({ classes: ["spt-dialog"], window: { title: t("Radio.Tear"), icon: "fas fa-trash" }, content: `<p>${t("Radio.TearConfirm")}</p>`, rejectClose: false });
  if (!ok) return false;
  if (p.item.isOwner) await patchLog(p.item, (e) => e.kind === "morse" && e.id === entryId, { torn: true });
  else if (game.users.activeGM) game.socket.emit(SOCKET, { type: "morse", action: "tear", itemUuid: uuid, entryId, userId: game.user.id });
  else return deviceNotice(t("Net.GmAbsent"), { warn: true }), false;
  return true;
}

/** Active GM: a holder who does not own the radio tore a sheet off. */
function onPlayerTear({ itemUuid, entryId, userId }) {
  const item = fromUuidSync(itemUuid);
  if (!isRadio(getPhoneData(item)) || !senderHolds(item, userId) || typeof entryId !== "string") return;
  return patchLog(item, (e) => e.kind === "morse" && e.id === entryId, { torn: true });
}

/** GM: the radio's messages are read. */
export function markMorseSeen(item) {
  return patchLog(item, (e) => e.kind === "morse" && e.dir === "out" && e.seen === false, { seen: true });
}

/* -------------------------------------------- */
/*  Window: the set and the paper pad           */
/* -------------------------------------------- */

/** Width the window's content is drawn at; a wider (or narrower) window zooms it. */
const BASE_WIDTH = 900;
/** Content height at that width (the set and the pad), for the first size. */
const BASE_HEIGHT = 540;
/** First shown: a big window, about 80% of the screen's width, within its height. */
const FIRST_SHARE = 0.8;

/*
 * The width a player left the radio window at, by radio, in this browser. Its own key (v2): a size
 * remembered before the window opened this big does not hold the new default back.
 */
const sizeKey = () => `${MODULE_ID}.radioWidth.v2.${game.world?.id}.${game.user?.id}`;

function savedWidth(uuid) {
  try {
    const w = JSON.parse(localStorage.getItem(sizeKey()) ?? "{}")?.[uuid];
    return Number.isFinite(w) ? w : null;
  } catch {
    return null;
  }
}

function saveWidth(uuid, width) {
  if (!Number.isFinite(width)) return;
  try {
    const all = JSON.parse(localStorage.getItem(sizeKey()) ?? "{}") ?? {};
    all[uuid] = Math.round(width);
    localStorage.setItem(sizeKey(), JSON.stringify(all));
  } catch {}
}

function firstWidth() {
  const byWidth = window.innerWidth * FIRST_SHARE;
  const byHeight = ((window.innerHeight - 90) / BASE_HEIGHT) * BASE_WIDTH;
  return Math.round(Math.max(BASE_WIDTH * 0.6, Math.min(byWidth, byHeight)));
}

/** Writing sizes of a sheet (--rd-fs): full size, then smaller steps down to a readable minimum. */
const FIT_STEPS = [1, 0.9, 0.8, 0.72, 0.65];

/** The largest writing that fits the sheet (or the textarea); past the smallest, it scrolls. */
function fitText(el) {
  for (const f of FIT_STEPS) {
    el.style.setProperty("--rd-fs", f);
    if (el.scrollHeight <= el.clientHeight + 1) return;
  }
}

const knob = (label, cls, { angle = 0, title = "", action = "" } = {}) => {
  const attrs = action ? `role="button" tabindex="0" data-action="${action}" title="${esc(title)}" aria-label="${esc(title)}"` : `aria-hidden="true"`;
  return `<div class="spt-radio-knob ${cls}"><span ${attrs} style="--rot:${angle}deg"></span><small>${label}</small></div>`;
};

export class RadioWindow extends CarriedWindow(ApplicationV2) {
  static windows = new Map(); // item uuid -> window
  static viewers = new Map(); // item uuid -> copy shown by someone else

  static DEFAULT_OPTIONS = {
    classes: ["spt-radio-window"],
    window: { title: "Radio", icon: "fas spt-ico-radio", resizable: true },
    position: { width: BASE_WIDTH, height: "auto" },
    actions: {
      prevPage: function () {
        this._turn(-1);
      },
      nextPage: function () {
        this._turn(1);
      },
      transmit: function () {
        this._transmit();
      },
      tune: function () {
        this._tune(1);
      },
      editDevice: function () {
        if (game.user.isGM && this.item) editPhoneDialog(this.item);
      },
      showPlayers: function () {
        this._toggleShow();
      },
      deleteMessage: function () {
        this._delete();
      }
    }
  };

  constructor(uuid, { viewer = false, ...options } = {}) {
    super({ ...options, id: `spt-radio-${viewer ? "view-" : ""}${uuid.replace(/[^\w-]/g, "-")}` });
    this.uuid = uuid;
    // A copy someone shows: read only, its page follows theirs.
    this.viewer = viewer;
    this.from = "";
    this.showing = false;
    // Page shown: a message id, or null for the blank sheet at the end of the pad.
    this.page = null;
    this.draft = "";
    // The post-it being written (null when it is not being edited).
    this.postitDraft = null;
    this.decoded = true;
  }

  get title() {
    const label = getPhoneData(this.item)?.label ?? t("Model.radio");
    return this.viewer ? t("Radio.ShownBy", { from: this.from, name: label }) : label;
  }

  get gm() {
    return game.user.isGM && !this.viewer;
  }

  /**
   * The trash on a page of the history: the GM deletes the message; a player tears the sheet off (gone
   * from the pad, still in the GM's Messages). The pad shows the page before.
   */
  async _delete() {
    if (this.viewer || !this.page) return;
    const pages = this._pages();
    const i = pages.findIndex((e) => e.id === this.page);
    const id = this.page;
    const done = this.gm ? await deleteMorse(this.uuid, id) : await tearMorse(this.uuid, id);
    if (done) {
      if (this.page === id) this.page = pages[i - 1]?.id ?? pages[i + 1]?.id ?? null;
      this.render();
    }
  }

  /** The eye in the title bar: shows this window to the players, or stops. */
  _toggleShow() {
    if (this.viewer) return;
    this.showing = !this.showing;
    emitShow(this.uuid, this.showing, this.page);
    this._sentPage = this.page;
    this._eye();
  }

  _eye() {
    const eye = this.element?.querySelector(".spt-radio-show");
    if (!eye) return;
    const label = t(this.showing ? "Radio.StopShow" : "Radio.Show");
    eye.classList.toggle("fa-eye", !this.showing);
    eye.classList.toggle("fa-eye-slash", this.showing);
    eye.classList.toggle("active", this.showing);
    eye.dataset.tooltip = label;
    eye.setAttribute("aria-label", label);
  }

  _pages() {
    return padLog(getPhoneData(this.item));
  }

  _turn(step) {
    if (this.viewer) return;
    const pages = this._pages();
    let i = this.page ? pages.findIndex((e) => e.id === this.page) : pages.length;
    if (i < 0) i = pages.length;
    i = Math.max(0, Math.min(pages.length, i + step));
    this.page = i < pages.length ? pages[i].id : null;
    this.render();
  }

  /** GM: a gear in the title bar opens the device's settings (post-it, look, holder...). */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    if (this.viewer) return;
    const close = this.element.querySelector(".window-header [data-action=close]");
    // The eye: the holder or the GM shows the window to the players.
    close?.insertAdjacentHTML("beforebegin", `<button type="button" class="header-control icon fa-solid fa-eye spt-radio-show" data-action="showPlayers"></button>`);
    this._eye();
    if (!game.user.isGM) return;
    const label = t("EditDevice");
    const gear = `<button type="button" class="header-control icon fa-solid fa-gear spt-radio-edit" data-action="editDevice" data-tooltip="${esc(label)}" aria-label="${esc(label)}"></button>`;
    close?.insertAdjacentHTML("beforebegin", gear);
  }

  /** TUNING: the next channel (or the previous one, right click). */
  _tune(step) {
    if (this.viewer) return;
    const phone = getPhoneData(this.item);
    if (!phone) return;
    if (isTelegraph(phone)) {
      const lines = telegraphLines(phone);
      const i = lines.indexOf(telegraphLine(phone));
      return setRadio(this.uuid, { line: lines[(i + step + lines.length) % lines.length] });
    }
    const list = radioChannels(phone.postit);
    const i = list.indexOf(radioFreq(phone));
    setRadio(this.uuid, { freq: list[(i + step + list.length) % list.length] });
  }

  /** The window's width zooms its content; its height follows. */
  setPosition(position = {}) {
    if (position.width) {
      this._zoom(position.width);
      position = { ...position, height: "auto" };
      // Resized by the player (not the first size given here): remembered.
      if (this.rendered && !this._sizing && !this.viewer) saveWidth(this.uuid, position.width);
    }
    return super.setPosition(position);
  }

  _zoom(width) {
    const z = Math.max(0.5, Math.min(2.5, width / BASE_WIDTH));
    this.element?.style.setProperty("--rd-zoom", z.toFixed(3));
  }

  async _transmit() {
    if (this.viewer) return;
    const area = this.element?.querySelector("textarea[name=morse]");
    const raw = area?.value ?? this.draft;
    const ok = this.gm ? await gmTransmit(this.uuid, raw, { decoded: this.decoded }) : await transmit(this.uuid, raw);
    if (ok) this.draft = "";
  }

  async _renderHTML() {
    const phone = getPhoneData(this.item);
    if (!phone) return `<div class="spt-radio"></div>`;
    const air = live.get(this.uuid);
    if (isTelegraph(phone)) return this._telegraphHTML(phone, air);
    if (skinOf(phone) === "ship") return this._shipHTML(phone, air);
    const station = skinOf(phone) === "station";
    const freq = radioFreq(phone);
    const channels = radioChannels(phone.postit);
    const postit = this.postitDraft ?? phone.postit ?? t("Radio.PostitDefault");
    // Card in the lid: A to Z, then 0 to 9.
    const card = CARD.map((c) => `<span><b>${c.ch}</b><i>${c.code.replace(/-/g, "–").replace(/\./g, "·")}</i></span>`).join("");
    const scale = [3, 4, 5, 6, 7, 8].map((n) => `<span style="left:${((n - 3) / 5) * 100}%">${n}</span>`).join("");
    const meterTicks = Array.from({ length: 11 }, (_, i) => `<i style="--a:${-50 + i * 10}deg"></i>`).join("");
    return `<div class="spt-radio ${station ? "look-station" : "look-suitcase"} ${air ? `air-${air.dir}` : ""}">
        <div class="spt-radio-set">
          <div class="spt-radio-lid">
            <div class="spt-radio-card">${card}</div>
            <textarea class="spt-radio-postit" name="postit" maxlength="${POSTIT_MAX}" spellcheck="false" ${this.viewer ? "readonly" : `title="${t("Radio.PostitEdit")}"`}>${esc(postit)}</textarea>
          </div>
          <div class="spt-radio-face">
            <div class="spt-radio-top">
              <div class="spt-radio-meter" aria-hidden="true"><div class="spt-radio-meter-scale">${meterTicks}</div><div class="spt-radio-needle"></div><small>S</small></div>
              <div class="spt-radio-lamps">
                <span class="spt-radio-lamp tx" title="TX"></span><small>TX</small>
                <span class="spt-radio-lamp rx" title="RX"></span><small>RX</small>
              </div>
            </div>
            <div class="spt-radio-dial" aria-hidden="true">
              <div class="spt-radio-dial-scale">${scale}<b class="spt-radio-pointer" style="left:${((freq - 3) / 5) * 100}%"></b></div>
              <small>MHz</small>
            </div>
            <div class="spt-radio-controls">
              ${knob(t("Radio.Volume"), "vol", { angle: 40 })}
              ${knob(t("Radio.Tuning"), "tune", { angle: -70 + channels.indexOf(freq) * 35, action: this.viewer ? "" : "tune", title: `${t("Radio.TuneHint")} (${freqLabel(freq)})` })}
            </div>
          </div>
        </div>
        <div class="spt-radio-paper">${this._sheetHTML(phone, air, freq)}</div>
      </div>`;
  }

  /**
   * The wired telegraph: an oak counter with the tape register (the Morse prints on a paper tape as it
   * comes in), the sounder, the line galvanometer, the line selector and the key; a blue telegram form
   * instead of the pad, the clear text pasted on it in tape strips.
   */
  _telegraphHTML(phone, air) {
    const line = telegraphLine(phone);
    const lines = telegraphLines(phone);
    const postit = this.postitDraft ?? phone.postit ?? t("Radio.PostitDefault");
    // The tape: the message coming in (printed as it sounds), else the last one received.
    const last = air?.dir === "in" ? null : padLog(phone).find((e) => e.dir === "in");
    const mark = (c) => `<i class="${c === "-" ? "dash" : "dot"}">${c === "-" ? "–" : "·"}</i>`;
    const tape = air?.dir === "in" ? this._tapeOf(air)
      : last ? encode(last.text ?? "").split(" / ").map((w) => w.split(" ").map((g) => [...g].map(mark).join("")).join(" ")).join("  ") : "";
    return `<div class="spt-radio look-telegraph ${air ? `air-${air.dir}` : ""}">
        <div class="spt-radio-set">
          <div class="spt-tg-counter">
            <div class="spt-tg-register" aria-hidden="true">
              <span class="spt-tg-spool l"></span><span class="spt-tg-clock"></span><span class="spt-tg-spool r"></span>
              <div class="spt-tg-tape"><p>${tape}</p></div>
            </div>
            <div class="spt-tg-row">
              <div class="spt-tg-part"><div class="spt-tg-sounder" aria-hidden="true"><i class="base"></i><i class="coil a"></i><i class="coil b"></i><i class="arm"></i></div><small>${t("Radio.Sounder")}</small></div>
              <div class="spt-tg-part"><div class="spt-tg-gal" aria-hidden="true"><i></i><span>${t("Radio.LineWord")}</span></div><small>${t("Radio.Galvanometer")}</small></div>
              ${knob(t("Radio.Line"), "tune", { angle: -70 + lines.indexOf(line) * 35, action: this.viewer ? "" : "tune", title: `${t("Radio.LineHint")} (${esc(line)})` })}
              <div class="spt-tg-part"><div class="spt-tg-key" aria-hidden="true"><i class="base"></i><i class="lever"></i><i class="knob"></i></div><small>${t("Radio.Key")}</small></div>
            </div>
            <div class="spt-tg-plate">${esc(t("Radio.LinePlate", { line }))}</div>
            <textarea class="spt-radio-postit" name="postit" maxlength="${POSTIT_MAX}" spellcheck="false" ${this.viewer ? "readonly" : `title="${t("Radio.PostitEdit")}"`}>${esc(postit)}</textarea>
          </div>
        </div>
        <div class="spt-radio-paper"><span class="spt-tg-title">${t("Radio.Telegram")}</span>${this._sheetHTML(phone, air, null)}</div>
      </div>`;
  }

  /**
   * The ship's wireless room (1920s): a black panel rimmed with brass on a mahogany bulkhead (aerial
   * ammeter, tuning dial in metres, spark gap, switches), the key, headphones and a lamp on the desk;
   * a radiogram form instead of the pad.
   */
  _shipHTML(phone, air) {
    const freq = radioFreq(phone);
    const channels = radioChannels(phone.postit);
    const postit = this.postitDraft ?? phone.postit ?? t("Radio.PostitDefault");
    const bolts = ["l t", "r t", "l b", "r b"].map((c) => `<i class="spt-ship-bolt ${c}"></i>`).join("");
    return `<div class="spt-radio look-ship ${air ? `air-${air.dir}` : ""}">
        <div class="spt-radio-set">
          <div class="spt-ship-bulk">
            <div class="spt-ship-panel">
              ${bolts}
              <div class="spt-ship-plate">${esc(phone.label ?? "")}</div>
              <div class="spt-ship-row">
                <div class="spt-ship-part"><div class="spt-ship-meter" aria-hidden="true"><span>0 2 4 6 8</span><i></i></div><small>${t("Radio.Aerial")}</small></div>
                <div class="spt-ship-part">${knob(t("Radio.Tuning"), "tune", { angle: -70 + channels.indexOf(freq) * 35, action: this.viewer ? "" : "tune", title: `${t("Radio.TuneHint")} (${waveLabel(freq)})` })}<small class="spt-ship-wave">${waveLabel(freq)}</small></div>
                <div class="spt-ship-part"><div class="spt-ship-gap" aria-hidden="true"></div><small>${t("Radio.SparkGap")}</small></div>
              </div>
              <div class="spt-ship-switches" aria-hidden="true">
                <div class="spt-ship-part"><div class="spt-ship-sw tx"></div><small>${t("Radio.Send")}</small></div>
                <div class="spt-ship-part"><div class="spt-ship-sw rx"></div><small>${t("Radio.Receive")}</small></div>
              </div>
            </div>
            <div class="spt-ship-desk" aria-hidden="true">
              <span class="spt-ship-lamp"></span>
              <span class="spt-ship-key"><i class="base"></i><i class="lever"></i><i class="knob"></i></span>
              <span class="spt-ship-phones"></span>
            </div>
            <textarea class="spt-radio-postit" name="postit" maxlength="${POSTIT_MAX}" spellcheck="false" ${this.viewer ? "readonly" : `title="${t("Radio.PostitEdit")}"`}>${esc(postit)}</textarea>
          </div>
        </div>
        <div class="spt-radio-paper"><span class="spt-ship-title">${t("Radio.Radiogram")}<small>${t("Radio.ShipService")}</small></span>${this._sheetHTML(phone, air, freq)}</div>
      </div>`;
  }

  /** The tape of a message coming in: one mark per tone, printed as it sounds (see _tick). */
  _tapeOf(air) {
    const out = [];
    let g = -1;
    air.sched.tones.forEach((tn, i) => {
      if (tn.group !== g) {
        const gap = g < 0 ? "" : air.sched.groups.slice(g + 1, tn.group).some((x) => !x.code) ? "  " : " ";
        out.push(gap);
        g = tn.group;
      }
      out.push(`<i data-t="${i}" class="${tn.el === "-" ? "dash" : "dot"}">${tn.el === "-" ? "–" : "·"}</i>`);
    });
    return out.join("");
  }

  /** The sheet shown: a message of the history, or the blank page to write on. */
  _sheetHTML(phone, air, current) {
    const pages = padLog(phone);
    let i = this.page ? pages.findIndex((e) => e.id === this.page) : pages.length;
    // A message just transmitted, not stored yet: its page is the one being written.
    const pending = i < 0 && air?.entryId === this.page;
    if (i < 0 && !pending) {
      this.page = null;
      i = pages.length;
    }
    const total = pages.length + (pending ? 1 : 0) + 1;
    const index = pending ? pages.length : i;
    const entry = pending ? { id: air.entryId, dir: air.dir, text: air.text } : pages[i] ?? null;
    const nav = total > 1
      ? `<nav class="spt-radio-nav"><button type="button" data-action="prevPage" ${index > 0 ? "" : "disabled"} title="${t("Radio.Prev")}" aria-label="${t("Radio.Prev")}">‹</button><small>${index + 1}/${total}</small><button type="button" data-action="nextPage" ${index < total - 1 ? "" : "disabled"} title="${t("Radio.Next")}" aria-label="${t("Radio.Next")}">›</button></nav>`
      : "";
    const animated = air && air.entryId === entry?.id;
    // The frequency (the telegraph's line), in small at the top of the sheet: the message's, or the one the knob is on.
    const f = Number(entry?.freq ?? current);
    const line = isTelegraph(phone) ? entry?.line ?? telegraphLine(phone) : null;
    const shown = skinOf(phone) === "ship" ? waveLabel(f) : f.toFixed(3);
    const freq = line ? `<small class="spt-radio-freq">${esc(line)}</small>` : Number.isFinite(f) && current !== null ? `<small class="spt-radio-freq">${shown}</small>` : "";
    // A discreet trash on a page of the history (not on a copy, not while the message plays).
    const trashLabel = t(this.gm ? "Radio.Delete" : "Radio.Tear");
    const trash = !this.viewer && entry && !pending && !animated
      ? `<button type="button" class="spt-radio-del" data-action="deleteMessage" data-tooltip="${trashLabel}" aria-label="${trashLabel}"><i class="fas fa-trash"></i></button>`
      : "";
    if (!entry) return `${freq}${this.viewer ? `<div class="spt-radio-sheet blank"></div>` : this._blankHTML(!!air)}${nav}`;
    const groups = (text) => [...text].map((ch, g) => `<span data-g="${g}">${ch === " " ? " " : esc(ch)}</span>`).join("");
    if (entry.dir === "out") {
      return `${freq}${trash}<div class="spt-radio-sheet out ${animated ? "live" : ""}"><p class="spt-radio-hand">${groups(entry.text ?? "")}</p>${animated && !air.replay ? "" : `<span class="spt-radio-stamp">${t("Radio.Sent")}</span>`}</div>${nav}`;
    }
    // Received: one column per character, its Morse in pencil (one span per tone) and, when the message
    // is decoded (or revealed), the letter by hand under it. Words are kept together on a line.
    const text = entry.text ?? "";
    const sched = schedule(encode(text), 1);
    const clear = entry.decoded || entry.revealed || (animated && air.write);
    let k = 0;
    const words = [];
    let word = [];
    sched.groups.forEach((g, gi) => {
      if (!g.code) {
        words.push(`<span class="spt-radio-word">${word.join("")}</span><span class="spt-radio-sep" data-g="${gi}">/</span>`);
        word = [];
        return;
      }
      const code = [...g.code].map((el) => `<i data-t="${k++}">${el === "-" ? "–" : "·"}</i>`).join("");
      const letter = clear ? `<b class="spt-radio-ltr" data-w="${gi}">${esc(text[gi] ?? "")}</b>` : "";
      word.push(`<span class="spt-radio-ch" data-g="${gi}"><span class="spt-radio-grp">${code}</span>${letter}</span>`);
    });
    if (word.length) words.push(`<span class="spt-radio-word">${word.join("")}</span>`);
    return `${freq}${trash}<div class="spt-radio-sheet in ${animated ? "live" : ""} ${animated && !air.replay ? "receiving" : ""} ${animated && air.write ? "writing" : ""} ${clear ? "clear" : ""}"><p class="spt-radio-pencil">${words.join(" ")}</p></div>${nav}`;
  }

  /** The blank sheet: the player writes their message; the GM writes to this radio. */
  _blankHTML(busy) {
    const count = this.gm ? "" : `<small class="spt-radio-count" aria-live="polite"></small>`;
    const gmBox = this.gm
      ? `<label class="spt-radio-decoded" title="${t("Radio.DecodedHint")}"><input type="checkbox" name="decoded" ${this.decoded ? "checked" : ""}> ${t("Radio.Decoded")}</label><p class="spt-radio-gmhint">${t("Radio.GmHint")}</p>`
      : "";
    return `<div class="spt-radio-sheet blank">
        <textarea name="morse" maxlength="${this.gm ? MAX_CHARS * 2 : MAX_CHARS}" placeholder="${t("Radio.WritePlaceholder")}" spellcheck="false">${esc(this.draft)}</textarea>
        ${gmBox}${count}
        <button type="button" class="spt-radio-transmit" data-action="transmit" ${busy ? "disabled" : ""} data-tooltip="${busy ? t("Radio.Transmitting") : t("Radio.Transmit")}" aria-label="${busy ? t("Radio.Transmitting") : t("Radio.Transmit")}"><span class="spt-radio-keyimg" aria-hidden="true"></span></button>
      </div>`;
  }

  _replaceHTML(result, content) {
    // Same page as before: it keeps where it was scrolled to.
    const old = content.querySelector(".spt-radio-sheet");
    const keep = old && this._shownPage === this.page ? old.scrollTop : 0;
    const focused = document.activeElement?.closest?.(".spt-radio") && content.contains(document.activeElement) ? document.activeElement.name : null;
    content.innerHTML = result;
    this._shownPage = this.page;
    const sheet = content.querySelector(".spt-radio-sheet");
    if (sheet) {
      sheet.scrollTop = keep;
      this._autoTop = sheet.scrollTop;
      // Scrolled up by hand while a message plays: the sheet stops following it.
      sheet.addEventListener("scroll", () => {
        const air = live.get(this.uuid);
        if (air && sheet.scrollTop < (this._autoTop ?? 0) - 2) this._noFollow = air.entryId;
      });
    }
    const area = content.querySelector("textarea[name=morse]");
    area?.addEventListener("input", () => {
      // A player: 25 words at most.
      if (!this.gm && countWords(area.value) > MAX_PLAYER_WORDS) {
        const at = area.selectionStart;
        area.value = limitWords(area.value).replace(/\s+$/, " ");
        area.setSelectionRange(Math.min(at, area.value.length), Math.min(at, area.value.length));
      }
      this.draft = area.value;
      this._wordCount(content);
      fitText(area);
    });
    // The post-it: written by whoever holds the radio, saved when they leave it.
    const postit = content.querySelector("textarea[name=postit]");
    postit?.addEventListener("input", () => (this.postitDraft = postit.value));
    postit?.addEventListener("change", () => {
      setRadio(this.uuid, { postit: postit.value });
      this.postitDraft = null;
    });
    postit?.addEventListener("blur", () => (this.postitDraft = null));
    const again = focused && content.querySelector(`textarea[name=${focused}]`);
    if (again) {
      again.focus();
      again.setSelectionRange(again.value.length, again.value.length);
    }
    const tune = content.querySelector("[data-action=tune]");
    tune?.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      this._tune(-1);
    });
    tune?.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        this._tune(1);
      }
    });
    content.querySelector("[name=decoded]")?.addEventListener("change", (ev) => (this.decoded = ev.target.checked));
    this._wordCount(content);
  }

  /** Player: "18/25" in pencil, from 20 words on. */
  _wordCount(content) {
    const box = content.querySelector(".spt-radio-count");
    if (!box) return;
    const n = countWords(content.querySelector("textarea[name=morse]")?.value ?? "");
    box.textContent = n >= MAX_PLAYER_WORDS - 5 ? `${n}/${MAX_PLAYER_WORDS}` : "";
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const phone = getPhoneData(this.item);
    this.element.classList.toggle("spt-radio-station", !!phone && isFixed(phone));
    const air = live.get(this.uuid);
    if (air) this._tick(air, performance.now());
    // First shown: the size and the place it was left at, else big and in the middle of the screen.
    if (!this._sptPlaced) {
      const saved = this.viewer ? null : savedWidth(this.uuid);
      this._sizing = true;
      this.setPosition({ width: saved ?? firstWidth() });
      if (!saved) {
        // New size: in the middle of the screen (a place remembered for a smaller window would not fit).
        const { width } = this.position;
        const height = this.element.offsetHeight;
        this.setPosition({ left: Math.max(0, (window.innerWidth - width) / 2), top: Math.max(0, (window.innerHeight - height) / 2) });
        this._sptPlaced = true;
      }
      this._sizing = false;
    }
    this._zoom(this.position.width);
    placeOnce(this);
    // Shown to the players: their copies turn to the same page.
    if (this.showing && this._sentPage !== this.page) {
      this._sentPage = this.page;
      emitShow(this.uuid, true, this.page);
    }
    this.element.classList.toggle("spt-radio-viewer", this.viewer);
    // A fixed station has no eye: everyone in the scene can already use it.
    const fixed = !!phone && isFixed(phone);
    if (fixed && this.showing) this._toggleShow();
    const eye = this.element.querySelector(".spt-radio-show");
    if (eye) eye.hidden = fixed;
    // A long message: smaller writing, down to a readable size, then the sheet scrolls.
    const sheet = this.element.querySelector(".spt-radio-sheet:not(.blank)");
    if (sheet) fitText(sheet);
    const area = this.element.querySelector("textarea[name=morse]");
    if (area) fitText(area);
  }

  /** One animation step: lamps and needle follow the tones; the sheet follows the letters. */
  _tick(air, now) {
    const root = this.element?.querySelector(".spt-radio");
    if (!root) return;
    const e = now - air.t0;
    const tones = air.sched.tones;
    let tone = -1;
    let on = false;
    for (let i = 0; i < tones.length; i++) {
      if (tones[i].start > e) break;
      tone = i;
      on = e < tones[i].start + tones[i].dur;
    }
    root.classList.toggle("tone-on", on);
    root.classList.toggle("tx-on", on && air.dir === "out");
    root.classList.toggle("rx-on", air.dir === "in" && tones.length > 0 && e < air.sched.total);
    // The telegraph's tape: each mark printed as it sounds, the tape running to the left.
    const tape = root.querySelector(".spt-tg-tape");
    if (tape && air.dir === "in" && !air.replay) {
      for (const i of tape.querySelectorAll("[data-t]")) i.classList.toggle("todo", Number(i.dataset.t) > tone);
      const lastMark = tape.querySelector(`[data-t="${Math.max(0, tone)}"]`);
      if (lastMark) tape.scrollLeft = Math.max(0, lastMark.offsetLeft - tape.clientWidth + 30);
    }
    const sheet = root.querySelector(".spt-radio-sheet.live");
    if (!sheet) return;
    const groups = air.sched.groups;
    const cur = groups.findIndex((g) => g.start <= e && e < g.end + air.sched.unit);
    for (const span of sheet.querySelectorAll("[data-g]")) {
      const g = Number(span.dataset.g);
      span.classList.toggle("cur", g === cur);
      span.classList.toggle("done", e >= 0 && groups[g] && e >= groups[g].end + air.sched.unit && g !== cur);
    }
    // Received: each dot or dash pencilled as it sounds (a replay shows them all already).
    if (!air.replay && tones.length) {
      for (const i of sheet.querySelectorAll("[data-t]")) i.classList.toggle("todo", Number(i.dataset.t) > tone);
      for (const sep of sheet.querySelectorAll(".spt-radio-sep")) sep.classList.toggle("todo", !(groups[Number(sep.dataset.g)]?.start <= e));
    }
    this._follow(sheet, air);
    // Decoded, as it sounds: each letter shows under its code once the code is over.
    if (!air.write && !air.replay && tones.length) {
      for (const span of sheet.querySelectorAll("[data-w]")) span.classList.toggle("todo", !(e >= groups[Number(span.dataset.w)]?.end));
    }
    // Revealed: the letters, one after the other, under the codes.
    if (air.write) {
      const letters = Math.floor((e - air.sched.total - WRITE_DELAY_MS) / WRITE_MS);
      for (const span of sheet.querySelectorAll("[data-w]")) span.classList.toggle("todo", Number(span.dataset.w) >= letters);
    }
  }

  /** Keeps the character being played (or written) in sight, unless the reader scrolled up. */
  _follow(sheet, air) {
    if (this._noFollow === air.entryId || sheet.scrollHeight <= sheet.clientHeight) return;
    const target = air.write ? [...sheet.querySelectorAll("[data-w]:not(.todo)")].at(-1) : sheet.querySelector(".cur");
    if (!target) return;
    const box = sheet.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    const margin = 8;
    let top = sheet.scrollTop;
    if (r.bottom > box.bottom - margin) top += r.bottom - box.bottom + margin;
    else if (r.top < box.top + margin) top -= box.top + margin - r.top;
    if (Math.abs(top - sheet.scrollTop) < 1) return;
    sheet.scrollTop = top;
    this._autoTop = sheet.scrollTop;
  }

  _onClose(options) {
    if (this.showing) emitShow(this.uuid, false);
    this.showing = false;
    // CarriedWindow forgets the window by uuid: a copy must not take the radio's own window with it.
    const own = RadioWindow.windows.get(this.uuid);
    super._onClose?.(options);
    if (this.viewer) {
      RadioWindow.viewers.delete(this.uuid);
      if (own && own !== this) RadioWindow.windows.set(this.uuid, own);
    }
  }
}

/* -------------------------------------------- */
/*  Shown to the players: a read-only copy       */
/* -------------------------------------------- */

/**
 * The holder (or the GM) shows their radio window to every player: each gets a copy that follows it
 * (the page turned, the messages played, the post-it), until it is hidden again or closed.
 */
function emitShow(uuid, on, page = null) {
  game.socket.emit(SOCKET, { type: "morse", action: "show", uuid, on, page, from: game.user.character?.name ?? game.user.name, userId: game.user.id });
}

function onShow({ uuid, on, page, from, userId }) {
  if (game.user.isGM || userId === game.user.id) return;
  let w = RadioWindow.viewers.get(uuid);
  if (!on) return void w?.close();
  if (!isRadio(getPhoneData(fromUuidSync(uuid)))) return;
  if (!w) {
    w = new RadioWindow(uuid, { viewer: true });
    RadioWindow.viewers.set(uuid, w);
  }
  w.from = from;
  w.page = page ?? null;
  w.render({ force: true });
}

/** Opens (or brings forward) a radio's window. */
export function openRadio(uuid) {
  if (!uuid || !isRadio(getPhoneData(fromUuidSync(uuid)))) return null;
  let w = RadioWindow.windows.get(uuid);
  if (!w) {
    w = new RadioWindow(uuid);
    RadioWindow.windows.set(uuid, w);
  }
  w.render({ force: true });
  if (w.rendered) w.bringToFront?.();
  return w;
}

function rerenderRadio(uuid) {
  for (const w of radioWindows(uuid)) w.render();
  // The GM panel (Messages) and the floating buttons follow what is on the air.
  rerenderAll();
}

export function registerRadio() {
  Hooks.on("updateItem", (item, changes) => {
    if (changes?.flags?.[MODULE_ID]?.phone === undefined || !isRadio(getPhoneData(item))) return;
    for (const w of radioWindows(item.uuid)) w.render();
  });
  Hooks.on("deleteItem", (item) => {
    stopLive(item.uuid);
    RadioWindow.windows.get(item.uuid)?.close();
    RadioWindow.viewers.get(item.uuid)?.close();
  });
}
