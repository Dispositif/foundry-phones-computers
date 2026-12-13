import { ApplicationV2, MODULE_ID, SOCKET } from "./constants.js";
import { allWalkies, getPhoneData, holders, isFixed, isWalkie, modeOf, skinOf } from "./devices.js";
import { editPhoneDialog } from "./dialogs.js";
import { feature } from "./features.js";
import { senderHolds } from "./gm-actions.js";
import { esc, playLocal } from "./util.js";
import { CarriedWindow } from "./carried-window.js";
import { t } from "./i18n.js";
import { placeOnce } from "./window-pos.js";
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

/** A CB base station: the names of its channels (the GM's list, comma separated, five at most). */
export function cbChannels(phone) {
  const list = String(phone?.lines || t("Walkie.ChannelsDefault")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
  return list.length ? list : ["19"];
}

/** The base station's channel: its name, "19 Truckers" (number and what it is used for). */
export function cbChannel(phone) {
  const list = cbChannels(phone);
  return list.includes(phone?.cb) ? phone.cb : list[0];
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

/** Scene a walkie is on: its carrier's (the current player's own), a base station's place, none for the GM's radios. */
function sceneOf(p) {
  if (isFixed(p.phone)) return p.phone.sceneId ?? null;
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
    const fixed = isFixed(p.phone);
    if ((!fixed && !p.actor?.hasPlayerOwner) || modeOf(p.phone) === "off") continue;
    if (!holders(p).some((u) => u.active)) continue;
    const ch = USE_CHANNELS ? channelOf(p.phone) : 1;
    if (!out.has(ch)) out.set(ch, { channel: ch, label: String(ch).padStart(2, "0"), names: [] });
    // A base station: its name and its place.
    out.get(ch).names.push(fixed ? `${p.phone.label} (${game.scenes.get(p.phone.sceneId)?.name ?? "?"})` : p.actor.name);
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
  // A base station: whoever stands at the microphone (their character), and the place.
  const fixed = isFixed(phone);
  const name = fixed ? game.user.character?.name ?? game.user.name : callSign(p);
  const place = fixed ? game.scenes.get(phone.sceneId)?.name ?? "" : undefined;
  game.socket.emit(SOCKET, { type: "walkie", action: "start", uuid, channel: st.channel, scene: st.scene, name, place, userId: game.user.id });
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
  const key = data.place !== undefined && !data.gm ? "Walkie.SpeaksBase" : (data.gm ? "Walkie.GmSpeaks" : "Walkie.Speaks") + (USE_CHANNELS ? "Channel" : "");
  div.innerHTML = `<i class="fas fa-walkie-talkie"></i> ${t(key, { name: esc(data.name ?? ""), channel, place: esc(data.place ?? "") })}`;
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
  if (patch.cb !== undefined && cbChannels(getPhoneData(item)).includes(patch.cb)) clean.cb = patch.cb;
  if (!Object.keys(clean).length) return;
  if (clean.mode === "off" || clean.channel !== undefined || clean.cb !== undefined) stopTalk(item.uuid);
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
  if (patch?.cb !== undefined && cbChannels(getPhoneData(item)).includes(patch.cb)) clean.cb = patch.cb;
  if (Object.keys(clean).length) return item.update(flagPatch(clean));
}

function flagPatch(patch) {
  return Object.fromEntries(Object.entries(patch).map(([k, v]) => [`flags.${MODULE_ID}.phone.${k}`, v]));
}

/* -------------------------------------------- */
/*  Window: speaker, channel screen, keys       */
/* -------------------------------------------- */

export class WalkieWindow extends CarriedWindow(ApplicationV2) {
  static windows = new Map(); // item uuid -> window
  static PLAYER_CLASS = "spt-walkie-player";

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
      cbNext: function () {
        this._cb?.(1);
      },
      editDevice: function () {
        if (game.user.isGM && this.item) editPhoneDialog(this.item);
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
    super._onRender(context, options);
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

  _onClose(options) {
    super._onClose?.(options);
    stopTalk(this.uuid);
    toggleMonitor(this.uuid, false);
  }
}

/* -------------------------------------------- */
/*  CB base station: a walkie installed on a    */
/*  desk, its microphone held to talk           */
/* -------------------------------------------- */

/** Width the base station is drawn at; a wider (or narrower) window zooms it. */
const BASE_WIDTH = 860;
const BASE_HEIGHT = 430;
const baseSizeKey = () => `${MODULE_ID}.baseWidth.${game.world?.id}.${game.user?.id}`;

function baseSaved(uuid) {
  try {
    const w = JSON.parse(localStorage.getItem(baseSizeKey()) ?? "{}")?.[uuid];
    return Number.isFinite(w) ? w : null;
  } catch {
    return null;
  }
}

function baseSave(uuid, width) {
  try {
    const all = JSON.parse(localStorage.getItem(baseSizeKey()) ?? "{}");
    all[uuid] = Math.round(width);
    localStorage.setItem(baseSizeKey(), JSON.stringify(all));
  } catch {}
}

/** First shown: big, about 70% of the screen's width, within its height. */
function baseFirstWidth() {
  const byHeight = ((window.innerHeight - 90) / BASE_HEIGHT) * BASE_WIDTH;
  return Math.round(Math.max(BASE_WIDTH * 0.6, Math.min(window.innerWidth * 0.7, byHeight)));
}

const baseKnob = (label, cls, { angle = 0, action = "", title = "" } = {}) => {
  const attrs = action ? `data-action="${action}" role="button" tabindex="0" title="${esc(title)}" aria-label="${esc(title)}"` : `aria-hidden="true"`;
  return `<div class="spt-cb-knob ${cls}"><span ${attrs} style="--rot:${angle}deg"></span><small>${label}</small></div>`;
};

/**
 * A CB base station (1980s): the walkie-talkie's code in a desk set. Brushed faceplate and wooden
 * sides, the signal meter, the channel in red LEDs, CHANNEL / VOLUME / SQUELCH, TX and RX lamps, and the
 * desk microphone with its bar held to talk. Installed in a place: everyone there uses it.
 */
export class BaseStationWindow extends WalkieWindow {
  static PLAYER_CLASS = "spt-walkie-player";

  _initializeApplicationOptions(options) {
    const out = super._initializeApplicationOptions(options);
    out.classes = [...out.classes.filter((c) => c !== "spt-framed"), "spt-base-window"];
    out.window = { ...out.window, resizable: true, icon: "fas fa-tower-broadcast" };
    out.position = { ...out.position, width: BASE_WIDTH, height: "auto" };
    return out;
  }

  /** Installed in a place: nothing to give. */
  _getHeaderControls() {
    return super._getHeaderControls().filter((c) => c.action !== "give");
  }

  /** CHANNEL knob: the next channel (or the previous one, right click). */
  _cb(step) {
    const item = this.item;
    const phone = getPhoneData(item);
    if (!phone || !this.on) return;
    const list = cbChannels(phone);
    const i = list.indexOf(cbChannel(phone));
    setWalkie(item, { cb: list[(i + step + list.length) % list.length] });
  }

  async _renderHTML() {
    const phone = getPhoneData(this.item);
    if (!phone) return `<div class="spt-cb"></div>`;
    const on = this.on;
    const air = on ? airOf(this.uuid) : { state: "" };
    const list = cbChannels(phone);
    const cb = cbChannel(phone);
    const [num, ...rest] = cb.split(/\s+/);
    const digits = /^\d{1,2}$/.test(num) ? num.padStart(2, "0") : "--";
    const name = /^\d{1,2}$/.test(num) ? rest.join(" ") : cb;
    const status = { tx: t("Walkie.Tx"), rx: t("Walkie.Rx"), jam: t("Walkie.Jammed") }[air.state] ?? "";
    const who = air.state === "rx" && air.name ? ` · ${esc(air.name)}` : "";
    const ticks = Array.from({ length: 9 }, (_, i) => `<i style="--a:${-48 + i * 12}deg"></i>`).join("");
    return `<div class="spt-cb ${on ? "on" : "off"} ${air.state}">
        <div class="spt-cb-set">
          <div class="spt-cb-face">
            <div class="spt-cb-brand">${esc(phone.label ?? "")}</div>
            <div class="spt-cb-row">
              <div class="spt-cb-meter" aria-hidden="true"><div class="spt-cb-scale">${ticks}<b>1</b><b>3</b><b>5</b><b>7</b><b>9</b><b>+20</b></div><div class="spt-cb-needle"></div><small>${t("Walkie.Signal")}</small></div>
              <div class="spt-cb-display">
                <div class="spt-cb-lcd" aria-live="polite">${on ? `<b>${digits}</b><span><em>${t("Walkie.ChannelKnob")}</em>${esc(name)}</span>` : ""}</div>
                <div class="spt-cb-status">${on ? `${status}${who}` : ""}</div>
              </div>
              <div class="spt-cb-knobs">
                ${baseKnob(t("Walkie.Volume"), "vol", { angle: 30 })}
                ${baseKnob(t("Walkie.Squelch"), "sq", { angle: -20 })}
                ${baseKnob(t("Walkie.ChannelKnob"), "ch", { angle: -60 + list.indexOf(cb) * 30, action: on ? "cbNext" : "", title: `${t("Walkie.ChannelHint")} (${cb})` })}
              </div>
            </div>
            <div class="spt-cb-row low">
              <button type="button" class="spt-cb-power ${on ? "active" : ""}" data-action="power" title="${on ? t("PowerOff") : t("PowerOn")}">PWR</button>
              <span class="spt-cb-btn">AM</span><span class="spt-cb-btn active">FM</span>
              <span class="spt-cb-lamp rx" title="RX"></span><small>RX</small>
              <span class="spt-cb-lamp tx" title="TX"></span><small>TX</small>
              <div class="spt-cb-grille" aria-hidden="true"></div>
            </div>
          </div>
        </div>
        <div class="spt-cb-mic">
          <div class="spt-cb-mic-head" aria-hidden="true"></div>
          <div class="spt-cb-mic-stem" aria-hidden="true"></div>
          <div class="spt-cb-mic-foot"><button type="button" class="spt-cb-ptt" data-spt-ptt ${on ? "" : "disabled"} title="${t("Walkie.Microphone")}">PTT</button></div>
        </div>
      </div>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
    const ch = content.querySelector("[data-action=cbNext]");
    ch?.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      this._cb(-1);
    });
    ch?.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        this._cb(1);
      }
    });
  }

  _onRender(context, options) {
    // The carried-window part (drag by the body, place kept), not the handheld's frame.
    Object.getPrototypeOf(WalkieWindow.prototype)._onRender.call(this, context, options);
    const el = this.element;
    if (!el.dataset.sptBound) {
      el.dataset.sptBound = "1";
      this._bindTalk(el);
      el.querySelector(".window-header")?.insertAdjacentHTML("afterbegin", `<span class="spt-walkie-led" aria-hidden="true"></span>`);
      if (game.user.isGM) {
        const label = t("EditDevice");
        el.querySelector('.window-header [data-action="close"]')?.insertAdjacentHTML("beforebegin", `<button type="button" class="header-control icon fa-solid fa-gear spt-cb-edit" data-action="editDevice" data-tooltip="${esc(label)}" aria-label="${esc(label)}"></button>`);
      }
    }
    const air = this.on ? airOf(this.uuid).state : "";
    el.classList.toggle("spt-walkie-on", this.on);
    for (const k of ["tx", "rx", "jam"]) el.classList.toggle(`spt-walkie-${k}`, air === k);
    el.classList.toggle(this.constructor.PLAYER_CLASS, !game.user.isGM);
    // First shown: the width it was left at, else big and in the middle of the screen.
    if (!this._sptPlaced) {
      const saved = baseSaved(this.uuid);
      this._sizing = true;
      this.setPosition({ width: saved ?? baseFirstWidth() });
      if (!saved) {
        const { width } = this.position;
        this.setPosition({ left: Math.max(0, (window.innerWidth - width) / 2), top: Math.max(0, (window.innerHeight - el.offsetHeight) / 2) });
        this._sptPlaced = true;
      }
      this._sizing = false;
    }
    this._zoom(this.position.width);
    placeOnce(this);
  }

  /** The window's width zooms its content; its height follows. */
  setPosition(position = {}) {
    if (position.width) {
      this._zoom(position.width);
      position = { ...position, height: "auto" };
      if (this.rendered && !this._sizing) baseSave(this.uuid, position.width);
    }
    return super.setPosition(position);
  }

  _zoom(width) {
    const z = Math.max(0.45, Math.min(2.5, width / BASE_WIDTH));
    this.element?.style.setProperty("--cb-zoom", z.toFixed(3));
  }
}

/** Opens (or brings forward) a walkie's window. */
export function openWalkie(uuid) {
  const phone = getPhoneData(fromUuidSync(uuid));
  if (!uuid || !isWalkie(phone)) return null;
  // A base station has its own window (a desk set); a look changed since: the other window goes.
  const Cls = skinOf(phone) === "base" ? BaseStationWindow : WalkieWindow;
  let w = WalkieWindow.windows.get(uuid);
  if (w && w.constructor !== Cls) {
    w.close();
    w = null;
  }
  if (!w) {
    w = new Cls(uuid);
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
