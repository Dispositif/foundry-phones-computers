import { ApplicationV2, MODULE_ID, SOCKET } from "./constants.js";
import { allWalkies, getPhoneData, holders, isWalkie, modeOf, skinOf } from "./devices.js";
import { feature } from "./features.js";
import { senderHolds } from "./gm-actions.js";
import { deviceNotice, esc, playLocal } from "./util.js";
import { giveDialog, playerCanGive, playerGiveDialog } from "./dialogs.js";
import { t } from "./i18n.js";
import { dragByBody, placeOnce, rememberPlace } from "./window-pos.js";
/* -------------------------------------------- */
/*  Walkie-talkie: a channel instead of a       */
/*  number, push to talk, range of one scene    */
/* -------------------------------------------- */

/*
 * Stored on the device flag: channel (1 to CHANNELS) and mode ("on" / "off").
 * Nothing is stored about who talks: a transmission lives in the browsers, from the press of the
 * talk key to its release. The voice itself goes through the table (in person or the game's voice
 * chat); the radio gives the crackle, who is on the air, and who can hear it.
 *
 * Who hears a transmission: walkies switched on, on the same channel, whose carrier is on the
 * sender's scene. A walkie with no carrier (an NPC's, a world item) is the GM's radio: it reaches
 * and hears every scene. A scene cut by a jammer turns the transmission into noise.
 */
export const CHANNELS = 16;
// Channels are set aside for now: every walkie hears the others whatever its channel. The channel keys
// and screen stay, for play (the players pick a frequency); reception, GM button and notices ignore it.
export const USE_CHANNELS = false;
const SND = (k) => `modules/${MODULE_ID}/sounds/radio-${k}.ogg`;
// A key held longer than this is released by itself (a lost pointer, a closed tab).
const MAX_TX_MS = 60_000;
const BEEP_MS = 160;
const TOAST_MS = 3000;
// The crackle after the beep lasts at least this long, and as long as the key is held.
const MIN_AIR_MS = 2000;

export function channelOf(phone) {
  const c = Number(phone?.channel);
  return Number.isInteger(c) && c >= 1 && c <= CHANNELS ? c : 1;
}

/** Next channel up or down, wrapping around. */
export function stepChannel(channel, step) {
  return ((channel - 1 + step + CHANNELS) % CHANNELS) + 1;
}

/**
 * Does a receiver hear a transmission? Both described as { on, channel, scene }; scene null = the
 * GM's radio (everywhere). Returns "clear", "jammed" or null (nothing).
 */
export function reception(tx, rx, jammed = () => false, { channels = USE_CHANNELS } = {}) {
  if (!tx || !rx || !rx.on || (channels && tx.channel !== rx.channel)) return null;
  if (tx.scene && rx.scene && tx.scene !== rx.scene) return null;
  return jammed(tx.scene) || jammed(rx.scene) ? "jammed" : "clear";
}

function jammedScene(sceneId) {
  return !!sceneId && feature("jammer") && !!game.scenes.get(sceneId)?.getFlag(MODULE_ID, "jammed");
}

/** Walkies the current user can use: carried or given (player), or open in a window (GM). */
export function myWalkies() {
  if (game.user.isGM) return [...WalkieWindow.windows.values()].filter((w) => w.rendered).map((w) => w.entry).filter(Boolean);
  return allWalkies().filter((p) => holders(p).some((u) => u.id === game.user.id));
}

/** Scene a walkie is on: its carrier's (the current player's own), none for the GM's radios. */
function sceneOf(p) {
  if (!p.actor) return null;
  const users = holders(p);
  if (users.some((u) => u.id === game.user.id)) return game.user.viewedScene ?? canvas?.scene?.id ?? null;
  return users.find((u) => u.active)?.viewedScene ?? users[0]?.viewedScene ?? null;
}

/** Is this walkie's scene jammed? (radio direction finding gets nothing from it) */
export function radioJammed(p) {
  return jammedScene(sceneOf(p));
}

function radioState(p) {
  return { on: modeOf(p.phone) !== "off", channel: channelOf(p.phone), scene: sceneOf(p) };
}

/** Name heard on the air: the carrier's, otherwise the device's. */
function callSign(p) {
  return p.actor?.name ?? p.phone.label ?? t("Model.walkie");
}

/* -------------------------------------------- */
/*  On the air                                  */
/* -------------------------------------------- */

const sending = new Map(); // my item uuid -> { channel, scene, timer }
const hearing = new Map(); // sender item uuid -> { name, channel, jammed, sound, rx: Set of my item uuids }
const monitors = new Map(); // my item uuid -> hiss sound (MON held open, this browser only)

const hush = (sound) => Promise.resolve(sound).then((s) => s?.stop?.());

/*
 * What the whole table hears, in every browser: a beep, then a crackle (noise when jammed) looping
 * for as long as the key is held, two seconds at least. Keyed by the sending walkie.
 */
const onAir = new Map(); // sender item uuid -> { sound, start, timer }

function airStart(uuid, sceneId, userId = game.user.id) {
  airStop(uuid, { now: true });
  const jam = jammedScene(sceneId);
  const entry = { start: Date.now(), sound: null, timer: null, userId };
  onAir.set(uuid, entry);
  Hooks.callAll("sptWalkieAir");
  playLocal(SND("beep"), { gain: 0.6 });
  entry.timer = setTimeout(() => {
    if (onAir.get(uuid) === entry) entry.sound = Promise.resolve(playLocal(SND(jam ? "jam" : "crackle"), { loop: true, gain: 0.5 })).catch(() => null);
  }, BEEP_MS);
}

function airStop(uuid, { now = false } = {}) {
  const entry = onAir.get(uuid);
  if (!entry) return;
  const stop = () => {
    if (onAir.get(uuid) !== entry) return;
    onAir.delete(uuid);
    clearTimeout(entry.timer);
    hush(entry.sound);
    Hooks.callAll("sptWalkieAir");
  };
  const left = BEEP_MS + MIN_AIR_MS - (Date.now() - entry.start);
  if (now || left <= 0) stop();
  else setTimeout(stop, left);
}

/* -------------------------------------------- */
/*  GM voice: talks on a channel from the panel */
/* -------------------------------------------- */

const gmKey = (channel) => (USE_CHANNELS ? `gm-voice-${channel}` : "gm-voice");

/**
 * Channels the GM can talk on: those of walkies switched on, carried by connected player characters.
 * [{ channel, label "03", names }] sorted by channel.
 */
export function gmRadioChannels() {
  const out = new Map();
  for (const p of allWalkies()) {
    if (!p.actor?.hasPlayerOwner || modeOf(p.phone) === "off") continue;
    if (!holders(p).some((u) => u.active)) continue;
    const ch = USE_CHANNELS ? channelOf(p.phone) : 1;
    if (!out.has(ch)) out.set(ch, { channel: ch, label: String(ch).padStart(2, "0"), names: [] });
    out.get(ch).names.push(p.actor.name);
  }
  return [...out.values()].sort((a, b) => a.channel - b.channel).map((c) => ({ ...c, names: c.names.join(", ") }));
}

/** GM: is a player talking on a walkie right now? (the GM's radio button lights up) */
export function playersOnAir() {
  return [...onAir.values()].some((a) => a.userId !== game.user.id && !game.users.get(a.userId)?.isGM);
}

/** GM: talk on a channel as an unnamed voice, from every scene. */
export function startGmTalk(channel) {
  const uuid = gmKey(channel);
  if (!game.user.isGM || sending.has(uuid)) return;
  const timer = setTimeout(() => stopTalk(uuid), MAX_TX_MS);
  sending.set(uuid, { channel, scene: null, timer });
  airStart(uuid, null);
  game.socket.emit(SOCKET, { type: "walkie", action: "start", uuid, channel, scene: null, gm: true, name: t("Walkie.GmVoice"), userId: game.user.id });
  rerenderWalkies();
}

export const stopGmTalk = (channel) => stopTalk(gmKey(channel));

/** Talk key pressed on one of my walkies. */
export function startTalk(uuid) {
  const item = fromUuidSync(uuid);
  const phone = getPhoneData(item);
  if (!isWalkie(phone) || modeOf(phone) === "off" || sending.has(uuid)) return;
  const p = { item, phone, actor: item.parent instanceof Actor ? item.parent : null };
  const st = radioState(p);
  const timer = setTimeout(() => stopTalk(uuid), MAX_TX_MS);
  sending.set(uuid, { channel: st.channel, scene: st.scene, timer });
  // The whole table hears the press: a beep and two seconds of crackle (noise when jammed).
  airStart(uuid, st.scene);
  game.socket.emit(SOCKET, { type: "walkie", action: "start", uuid, channel: st.channel, scene: st.scene, name: callSign(p), userId: game.user.id });
  rerenderWalkies();
}

/** Talk key released. */
export function stopTalk(uuid) {
  const tx = sending.get(uuid);
  if (!tx) return;
  clearTimeout(tx.timer);
  sending.delete(uuid);
  airStop(uuid);
  playLocal(SND("close"), { gain: 0.25 });
  game.socket.emit(SOCKET, { type: "walkie", action: "stop", uuid, userId: game.user.id });
  rerenderWalkies();
}

/** Releases every key this browser holds (scene change, window closed). */
export function stopAllTalk() {
  for (const uuid of [...sending.keys()]) stopTalk(uuid);
}

/** Someone else's transmission starts or stops. */
export function onWalkie(data) {
  if (data.action === "stop") {
    airStop(data.uuid);
    endToast(data.uuid);
    return endHearing(data.uuid);
  }
  if (data.action !== "start" || sending.has(data.uuid)) return;
  endHearing(data.uuid, { quiet: true });
  // Everyone at the table hears the press and sees who talks, whatever their radio picks up.
  airStart(data.uuid, data.scene, data.userId);
  talkToast(data);
  const tx = { on: true, channel: data.channel, scene: data.scene ?? null };
  const rx = new Set();
  let jammed = true;
  for (const p of myWalkies()) {
    if (p.item.uuid === data.uuid) continue;
    const r = reception(tx, radioState(p), jammedScene);
    if (!r) continue;
    rx.add(p.item.uuid);
    if (r === "clear") jammed = false;
  }
  if (!rx.size) return;
  // The radios that pick it up hiss discreetly for as long as the key is held.
  hearing.set(data.uuid, { name: data.name ?? "", channel: data.channel, jammed, rx, userId: data.userId });
  rerenderWalkies();
}

function endHearing(uuid, { quiet = false } = {}) {
  const h = hearing.get(uuid);
  if (!h) return;
  hearing.delete(uuid);
  // Released: a very discreet click, only on the radios that heard it.
  if (!quiet && !h.jammed) playLocal(SND("close"), { gain: 0.25 });
  rerenderWalkies();
}

/**
 * Notice for the table (GM included): "Alice talks on her walkie-talkie (channel 03)". It stays while
 * the key is held, and a few seconds at least.
 */
function talkToast(data) {
  let host = document.getElementById("spt-walkie-toasts");
  if (!host) {
    host = document.createElement("div");
    host.id = "spt-walkie-toasts";
    document.body.append(host);
  }
  host.querySelector(`[data-uuid="${CSS.escape(data.uuid)}"]`)?.remove();
  const div = document.createElement("div");
  div.className = "spt-walkie-toast";
  div.dataset.uuid = data.uuid;
  const channel = String(data.channel).padStart(2, "0");
  const key = (data.gm ? "Walkie.GmSpeaks" : "Walkie.Speaks") + (USE_CHANNELS ? "Channel" : "");
  div.innerHTML = `<i class="fas fa-walkie-talkie"></i> ${t(key, { name: esc(data.name ?? ""), channel })}`;
  div.dataset.start = String(Date.now());
  host.append(div);
  // A lost release: gone with the sender's own time limit.
  setTimeout(() => div.remove(), MAX_TX_MS + TOAST_MS);
}

/** Key released: the notice fades out, once shown long enough. */
function endToast(uuid) {
  const div = document.querySelector(`#spt-walkie-toasts [data-uuid="${CSS.escape(uuid)}"]`);
  if (!div) return;
  const left = Math.max(0, TOAST_MS - (Date.now() - Number(div.dataset.start)));
  setTimeout(() => {
    div.classList.add("leaving");
    setTimeout(() => div.remove(), 400);
  }, left);
}

/** A player left: what they were sending stops. */
function onUserGone(user, changes) {
  if (changes?.active !== false) return;
  for (const [uuid, a] of onAir) if (a.userId === user.id) {
    airStop(uuid, { now: true });
    endToast(uuid);
  }
  for (const [uuid, h] of hearing) if (h.userId === user.id) endHearing(uuid);
}

/** What one of my walkies is doing: "tx", "rx", "jam" or "" (with the name heard). */
export function airOf(uuid) {
  if (sending.has(uuid)) return { state: "tx" };
  for (const h of hearing.values()) if (h.rx.has(uuid)) return { state: h.jammed ? "jam" : "rx", name: h.name };
  return { state: "" };
}

function toggleMonitor(uuid, on) {
  const cur = monitors.get(uuid);
  if (!on) {
    monitors.delete(uuid);
    Promise.resolve(cur).then((s) => s?.stop?.());
    return;
  }
  if (!cur) monitors.set(uuid, playLocal(SND("hiss"), { loop: true, gain: 0.25 }));
}

/* -------------------------------------------- */
/*  Settings: channel and power                 */
/* -------------------------------------------- */

/** Changes the channel or the power. The holder writes it; otherwise the GM does on their behalf. */
export function setWalkie(item, patch) {
  const clean = {};
  if (patch.channel !== undefined) clean.channel = channelOf({ channel: patch.channel });
  if (patch.mode === "on" || patch.mode === "off") clean.mode = patch.mode;
  if (!Object.keys(clean).length) return;
  if (clean.mode === "off" || clean.channel !== undefined) stopTalk(item.uuid);
  if (item.isOwner) return item.update(flagPatch(clean));
  if (game.users.activeGM) game.socket.emit(SOCKET, { type: "walkieSet", itemUuid: item.uuid, patch: clean, userId: game.user.id });
}

/** GM: a player who does not own the item changes its channel or power. */
export function onWalkieSet({ itemUuid, patch, userId }) {
  const item = fromUuidSync(itemUuid);
  if (!isWalkie(getPhoneData(item)) || !senderHolds(item, userId)) return;
  const clean = {};
  if (patch?.channel !== undefined) clean.channel = channelOf({ channel: patch.channel });
  if (patch?.mode === "on" || patch?.mode === "off") clean.mode = patch.mode;
  if (Object.keys(clean).length) return item.update(flagPatch(clean));
}

function flagPatch(patch) {
  return Object.fromEntries(Object.entries(patch).map(([k, v]) => [`flags.${MODULE_ID}.phone.${k}`, v]));
}

/* -------------------------------------------- */
/*  Window: speaker, channel screen, keys       */
/* -------------------------------------------- */

export class WalkieWindow extends ApplicationV2 {
  static windows = new Map(); // item uuid -> window

  static DEFAULT_OPTIONS = {
    classes: ["spt-player-phone", "spt-walkie-window", "spt-framed"],
    window: { title: "Walkie-talkie", icon: "fas fa-walkie-talkie", resizable: false },
    position: { width: 180, height: "auto" },
    actions: {
      chUp: function () {
        this._channel(1);
      },
      chDown: function () {
        this._channel(-1);
      },
      monitor: function () {
        if (!this.on) return;
        toggleMonitor(this.uuid, !monitors.has(this.uuid));
        this.render();
      },
      give: function () {
        const item = this.item;
        if (!item) return;
        if (game.user.isGM) return giveDialog(item);
        if (!playerCanGive(item)) return;
        if (!game.users.activeGM) return deviceNotice(t("Net.GmAbsent"), { warn: true });
        playerGiveDialog(item).then((given) => given && this.close({ force: true }));
      },
      power: function () {
        const item = this.item;
        if (!item) return;
        const off = !this.on;
        if (!off) toggleMonitor(this.uuid, false);
        setWalkie(item, { mode: off ? "on" : "off" });
      }
    }
  };

  constructor(uuid, options = {}) {
    super({ ...options, id: `spt-walkie-${uuid.replace(/[^\w-]/g, "-")}` });
    this.uuid = uuid;
  }

  get item() {
    return fromUuidSync(this.uuid);
  }

  /** ⋯ menu: "Give…", as on the other carried devices. */
  _getHeaderControls() {
    const controls = super._getHeaderControls();
    controls.push({
      icon: "fas fa-hand-holding-hand",
      label: t("Give.Menu"),
      action: "give",
      visible: function () {
        const item = this.item;
        return !!item && (game.user.isGM || playerCanGive(item));
      }
    });
    return controls;
  }

  /** The device as the module's lists hold it ({ item, phone, actor }). */
  get entry() {
    const item = this.item;
    const phone = getPhoneData(item);
    return phone ? { item, phone, actor: item.parent instanceof Actor ? item.parent : null } : null;
  }

  get on() {
    return modeOf(getPhoneData(this.item)) !== "off";
  }

  get title() {
    return getPhoneData(this.item)?.label ?? t("Model.walkie");
  }

  _channel(step) {
    const item = this.item;
    if (!item || !this.on) return;
    setWalkie(item, { channel: stepChannel(channelOf(getPhoneData(item)), step) });
  }

  async _renderHTML() {
    const phone = getPhoneData(this.item);
    if (!phone) return `<div class="spt-walkie"></div>`;
    const on = this.on;
    const air = on ? airOf(this.uuid) : { state: "" };
    const mon = on && monitors.has(this.uuid);
    const ch = String(channelOf(phone)).padStart(2, "0");
    const status = { tx: t("Walkie.Tx"), rx: t("Walkie.Rx"), jam: t("Walkie.Jammed") }[air.state] ?? (mon ? t("Walkie.Monitor") : "");
    const who = air.state === "rx" && air.name ? `<span class="spt-walkie-who">${esc(air.name)}</span>` : "";
    const bars = `<span class="spt-walkie-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`;
    const lcd = `<small>${t("Walkie.Channel")}</small><b>${ch}</b>${bars}<em>${status}</em>${who}`;
    // A walkie nobody plays (an NPC's, a world item) is the GM's radio: every scene.
    const gm = game.user.isGM && this.entry && !sceneOf(this.entry) ? `<p class="spt-walkie-gm">${t("Walkie.GmHint")}</p>` : "";
    return `<div class="spt-walkie ${on ? "on" : "off"} ${air.state}">
        <div class="spt-walkie-grille" aria-hidden="true"></div>
        <div class="spt-walkie-lcd" aria-live="polite">
          ${on ? lcd : ""}
        </div>
        <div class="spt-walkie-keys">
          <button type="button" data-action="chDown" ${on ? "" : "disabled"} title="${t("Walkie.ChDown")}">CH−</button>
          <button type="button" data-action="monitor" class="${mon ? "active" : ""}" ${on ? "" : "disabled"} title="${t("Walkie.MonitorHint")}">MON</button>
          <button type="button" data-action="chUp" ${on ? "" : "disabled"} title="${t("Walkie.ChUp")}">CH+</button>
        </div>
        <button type="button" class="spt-walkie-talk" data-spt-ptt ${on ? "" : "disabled"} title="${t("Walkie.TalkHint")}">${t("Walkie.Talk")}</button>
        <div class="spt-walkie-base" aria-hidden="true"></div>
        ${gm}
      </div>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const el = this.element;
    if (!el.querySelector(".spt-walkie-antenna")) {
      el.querySelector(".window-content")?.insertAdjacentHTML(
        "beforebegin",
        `<span class="spt-frame-deco spt-walkie-antenna"></span><button type="button" class="spt-frame-deco spt-walkie-knob" data-action="power"></button><button type="button" class="spt-frame-deco spt-walkie-side" data-spt-ptt></button>`
      );
      this._bindTalk(el);
      // On/air light, in the title bar.
      el.querySelector(".window-header")?.insertAdjacentHTML("afterbegin", `<span class="spt-walkie-led" aria-hidden="true"></span>`);
    }
    // Player: no close button in the bar, the floating button closes the radio (the GM keeps it).
    el.classList.toggle("spt-walkie-player", !game.user.isGM);
    // The whole radio moves the window, except its keys and buttons.
    el.classList.add("spt-body-drag");
    dragByBody(this, { screen: true });
    const knob = el.querySelector(".spt-walkie-knob");
    if (knob) knob.title = this.on ? t("PowerOff") : t("PowerOn");
    const side = el.querySelector(".spt-walkie-side");
    if (side) side.title = t("Walkie.TalkHint");
    const phone = getPhoneData(this.item);
    const skin = phone ? skinOf(phone) : "walkie";
    el.classList.toggle("spt-walkie-military", skin === "military");
    const air = this.on ? airOf(this.uuid).state : "";
    el.classList.toggle("spt-walkie-on", this.on);
    for (const k of ["tx", "rx", "jam"]) el.classList.toggle(`spt-walkie-${k}`, air === k);
    placeOnce(this);
  }

  /** The talk keys (side button and front bar): held down to talk, released to listen. */
  _bindTalk(el) {
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || !ev.target.closest("[data-spt-ptt]") || !this.on) return;
      ev.preventDefault();
      startTalk(this.uuid);
      const up = () => {
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        stopTalk(this.uuid);
      };
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    });
  }

  _preClose(options) {
    rememberPlace(this);
    return super._preClose?.(options);
  }

  _onClose(options) {
    super._onClose?.(options);
    stopTalk(this.uuid);
    toggleMonitor(this.uuid, false);
    WalkieWindow.windows.delete(this.uuid);
  }
}

/** Opens (or brings forward) a walkie's window. */
export function openWalkie(uuid) {
  if (!uuid || !isWalkie(getPhoneData(fromUuidSync(uuid)))) return null;
  let w = WalkieWindow.windows.get(uuid);
  if (!w) {
    w = new WalkieWindow(uuid);
    WalkieWindow.windows.set(uuid, w);
  }
  w.render({ force: true });
  if (w.rendered) w.bringToFront?.();
  return w;
}

export function rerenderWalkies() {
  for (const w of WalkieWindow.windows.values()) if (w.rendered) w.render();
  Hooks.callAll("sptWalkieAir");
}

/** Talk key of the keyboard (Space by default): the walkie window in front, if one is open. */
function frontWalkie() {
  const open = [...WalkieWindow.windows.values()].filter((w) => w.rendered && !w.minimized && w.on);
  if (!open.length) return null;
  const z = (w) => Number(getComputedStyle(w.element).zIndex) || 0;
  return open.sort((a, b) => z(b) - z(a))[0];
}

let keyTalk = null;

export function registerWalkie() {
  game.keybindings.register(MODULE_ID, "walkieTalk", {
    name: "SPT.Walkie.Keybinding",
    hint: "SPT.Walkie.KeybindingHint",
    editable: [{ key: "Space" }],
    onDown: () => {
      const w = frontWalkie();
      if (!w) return false;
      if (!keyTalk) {
        keyTalk = w.uuid;
        startTalk(w.uuid);
      }
      return true;
    },
    onUp: () => {
      if (!keyTalk) return false;
      stopTalk(keyTalk);
      keyTalk = null;
      return true;
    },
    repeat: false,
    // Before Foundry's own Space (pause): only while a walkie window is open.
    precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY
  });
  Hooks.on("updateItem", (item, changes) => {
    if (changes?.flags?.[MODULE_ID]?.phone === undefined || !isWalkie(getPhoneData(item))) return;
    if (modeOf(getPhoneData(item)) === "off") toggleMonitor(item.uuid, false);
    rerenderWalkies();
  });
  Hooks.on("deleteItem", (item) => {
    stopTalk(item.uuid);
    WalkieWindow.windows.get(item.uuid)?.close();
  });
  // Another scene: out of range of the one left.
  Hooks.on("canvasReady", () => {
    stopAllTalk();
    rerenderWalkies();
  });
  Hooks.on("updateUser", onUserGone);
}
