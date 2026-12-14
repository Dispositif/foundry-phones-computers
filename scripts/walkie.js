import { ApplicationV2, DialogV2, MODULE_ID, SOCKET } from "./constants.js";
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

/**
 * A VHF base station: two bands, for show only (everyone in range hears everyone, the table talks on
 * its own voice chat). VHF: five named channels, each on a frequency; HF (shortwave): five frequencies.
 */
export const BASE_LOOKS = new Set(["base", "basemil"]);
export const VHF_FREQS = Object.freeze([155.16, 155.7, 155.475, 155.28, 162.55]);
export const HF_FREQS = Object.freeze([4.63, 6.63, 8.01, 11.175, 14.235]);

export function isBaseStation(phone) {
  return phone?.model === "radiobase";
}

/** The VHF channels' names: the GM's list (comma separated, five at most), else the defaults. */
export function cbChannels(phone) {
  const list = String(phone?.lines || t("Walkie.ChannelsDefault")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
  return list.length ? list : ["1"];
}

/** The VHF channel the base is on: its name. */
export function cbChannel(phone) {
  const list = cbChannels(phone);
  return list.includes(phone?.cb) ? phone.cb : list[0];
}

/** The band: "vhf" (default) or "hf". */
export function baseBand(phone) {
  return phone?.band === "hf" ? "hf" : "vhf";
}

/** The shortwave frequency the base is on (MHz). */
export function hfFreq(phone) {
  const f = Number(phone?.hf);
  return HF_FREQS.includes(f) ? f : HF_FREQS[0];
}

/** What the base is tuned to: { band, name, freq } ("Ops 1", 155.160 on VHF; "", 6.630 on HF). */
export function baseTuning(phone) {
  if (baseBand(phone) === "hf") return { band: "hf", name: "", freq: hfFreq(phone) };
  const list = cbChannels(phone);
  const name = cbChannel(phone);
  return { band: "vhf", name, freq: VHF_FREQS[list.indexOf(name)] ?? VHF_FREQS[0] };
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

/** What the notice says the radio is tuned to: a radio base's band, channel and frequency; a walkie's channel. */
export function tuneLabel(phone) {
  if (isBaseStation(phone)) {
    const tune = baseTuning(phone);
    return tune.band === "hf" ? `${t("Walkie.BandHf")} · ${tune.freq.toFixed(3)} MHz` : `VHF · ${tune.name} · ${tune.freq.toFixed(3)}`;
  }
  return USE_CHANNELS ? t("Walkie.ChannelShort", { channel: String(channelOf(phone)).padStart(2, "0") }) : "";
}

/** The GM's call: the channel the radio bases switch to, if one is chosen. */
function gmCallTune() {
  const o = gmCallOptions().find((x) => x.selected && x.value);
  return o ? o.label : "";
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

/* GM's call channel: when the GM talks, the VHF base stations that are on switch to it before the call
   (for show: the players see where the call comes from; who hears is unchanged). Remembered per world on
   the GM's browser. Values: "" (no change), "vhf:<i>" (each station's own i-th VHF channel), "hf:<i>"
   (a shortwave frequency), "ch:<name>" (a channel some stations were given, for those stations). */
const gmCallKey = () => `${MODULE_ID}.gmCallChannel.${game.world?.id}`;

export function gmCallChannel() {
  return globalThis.localStorage?.getItem(gmCallKey()) ?? "";
}

export function setGmCallChannel(v) {
  if (!v) localStorage.removeItem(gmCallKey());
  else localStorage.setItem(gmCallKey(), String(v));
}

/** The choices: no change, the default VHF channels, the shortwave frequencies, the stations' own names. */
export function gmCallOptions() {
  const defaults = cbChannels({});
  const opts = [{ value: "", label: t("Walkie.GmCallNone") }];
  defaults.forEach((n, i) => opts.push({ value: `vhf:${i}`, label: `VHF · ${n} · ${VHF_FREQS[i].toFixed(3)}` }));
  HF_FREQS.forEach((f, i) => opts.push({ value: `hf:${i}`, label: `${t("Walkie.BandHf")} · ${f.toFixed(3)} MHz` }));
  const own = new Set();
  for (const p of allWalkies()) if (isBaseStation(p.phone) && p.phone.lines) cbChannels(p.phone).forEach((n) => own.add(n));
  for (const n of own) if (!defaults.includes(n)) opts.push({ value: `ch:${n}`, label: `VHF · ${n}` });
  const cur = gmCallChannel();
  return opts.map((o) => ({ ...o, selected: o.value === cur }));
}

/** Is there a VHF base station in the world? (the GM's call channel is offered then) */
export const hasBaseStations = () => allWalkies().some((p) => isBaseStation(p.phone));

/** The chosen channel's label, for the GM's buttons. */
export function gmCallLabel() {
  return gmCallOptions().find((o) => o.selected)?.label ?? t("Walkie.GmCallNone");
}

/** GM: picks the channel the VHF base stations switch to when the GM talks (right click on the FAB button). */
export async function gmCallChannelDialog() {
  const opts = gmCallOptions().map((o) => `<option value="${esc(o.value)}" ${o.selected ? "selected" : ""}>${esc(o.label)}</option>`).join("");
  const res = await DialogV2.wait({
    classes: ["spt-dialog", "spt-okcancel"],
    window: { title: t("Walkie.GmCallTitle"), icon: "fas fa-microphone-lines" },
    position: { width: 380 },
    content: `<div class="spt-phone-form"><div class="form-group"><label>${t("Walkie.GmCallLabel")}</label><select name="channel">${opts}</select><p class="hint">${t("Walkie.GmCallHint")}</p></div></div>`,
    buttons: [
      { action: "ok", label: t("Ok"), icon: "fas fa-check", default: true, callback: (event, button) => `#${button.form.elements.channel.value}` },
      { action: "cancel", label: t("Cancel"), icon: "fas fa-xmark", callback: () => false }
    ],
    rejectClose: false
  });
  if (typeof res === "string" && res.startsWith("#")) setGmCallChannel(res.slice(1));
}

/** GM's call: the VHF base stations that are on switch to the call channel (resolves once they have). */
export function tuneBasesForGmCall(choice = gmCallChannel()) {
  const [kind, arg] = String(choice ?? "").split(/:(.*)/s);
  if (!["vhf", "hf", "ch"].includes(kind)) return Promise.resolve();
  const jobs = [];
  for (const p of allWalkies()) {
    if (!isBaseStation(p.phone) || modeOf(p.phone) === "off") continue;
    let patch = null;
    if (kind === "hf") {
      const f = HF_FREQS[Number(arg)];
      if (f !== undefined && !(baseBand(p.phone) === "hf" && hfFreq(p.phone) === f)) patch = { band: "hf", hf: f };
    } else {
      const name = kind === "vhf" ? cbChannels(p.phone)[Number(arg)] : (cbChannels(p.phone).includes(arg) ? arg : null);
      if (name && !(baseBand(p.phone) === "vhf" && cbChannel(p.phone) === name)) patch = { band: "vhf", cb: name };
    }
    if (patch) jobs.push(p.item.update(flagPatch(patch)).catch(() => {}));
  }
  return Promise.all(jobs);
}

/** GM: talk on a channel as an unnamed voice, from every scene. */
export function startGmTalk(channel) {
  const uuid = gmKey(channel);
  if (!game.user.isGM || sending.has(uuid)) return;
  const timer = setTimeout(() => stopTalk(uuid), MAX_TX_MS);
  sending.set(uuid, { channel, scene: null, timer });
  airStart(uuid, null);
  rerenderWalkies();
  // The stations switch to the GM's call channel first, then the call reaches them (unless already released).
  tuneBasesForGmCall().then(() => {
    if (sending.has(uuid)) game.socket.emit(SOCKET, { type: "walkie", action: "start", uuid, channel, scene: null, gm: true, name: t("Walkie.GmVoice"), tune: gmCallTune(), userId: game.user.id });
  });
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
  game.socket.emit(SOCKET, { type: "walkie", action: "start", uuid, channel: st.channel, scene: st.scene, name, place, device: phone.label ?? "", tune: tuneLabel(phone), userId: game.user.id });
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
  div.innerHTML = `<i class="fas ${data.place !== undefined && !data.gm ? "fa-microphone-lines" : "fa-walkie-talkie"}"></i> ${esc(talkNotice(data))}`;
  div.dataset.start = String(Date.now());
  host.append(div);
  // A lost release: gone with the sender's own time limit.
  setTimeout(() => div.remove(), MAX_TX_MS + TOAST_MS);
}

/**
 * Who talks, on which radio and what it is tuned to: "Agent Alice talks on Relay", "Agent Bob talks on
 * Halvik HX-800 (Bunker) · VHF · Police · 155.475", "A voice (GM) talks on the radio · VHF · Police · 155.475".
 * The GM also sees which player holds the key, when it is not already the name shown.
 */
export function talkNotice(data, { gmView = game.user?.isGM } = {}) {
  let text;
  if (data.gm) text = t("Walkie.GmSpeaks");
  else {
    const device = data.device ? (data.place ? `${data.device} (${data.place})` : data.device) : data.place ?? "";
    text = device ? t("Walkie.TalksOn", { name: data.name ?? "", device }) : t("Walkie.Speaks", { name: data.name ?? "" });
  }
  if (data.tune) text += ` · ${data.tune}`;
  const user = !data.gm && gmView ? game.users?.get(data.userId)?.name : null;
  if (user && user !== data.name) text += ` — ${user}`;
  return text;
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
  Object.assign(clean, cleanBase(getPhoneData(item), patch));
  if (!Object.keys(clean).length) return;
  if (clean.mode === "off" || clean.channel !== undefined || clean.cb !== undefined || clean.band !== undefined || clean.hf !== undefined) stopTalk(item.uuid);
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
  Object.assign(clean, cleanBase(getPhoneData(item), patch ?? {}));
  if (Object.keys(clean).length) return item.update(flagPatch(clean));
}

/** A base station's band, VHF channel and shortwave frequency, as allowed. */
function cleanBase(phone, patch) {
  const clean = {};
  if (patch.cb !== undefined && cbChannels(phone).includes(patch.cb)) clean.cb = patch.cb;
  if (patch.band === "vhf" || patch.band === "hf") clean.band = patch.band;
  if (patch.hf !== undefined && HF_FREQS.includes(Number(patch.hf))) clean.hf = Number(patch.hf);
  return clean;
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
      band: function (event, target) {
        this._band?.(target.dataset.band);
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
/*  VHF base station: a walkie installed on a   */
/*  desk, its microphone held to talk           */
/* -------------------------------------------- */

/** Width the base station is drawn at; a wider (or narrower) window zooms it. */
const BASE_WIDTH = 640;
const BASE_HEIGHT = 290;
// "baseWidth2": the sizes saved before the base was made a third smaller are left behind.
const baseSizeKey = () => `${MODULE_ID}.baseWidth2.${game.world?.id}.${game.user?.id}`;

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

/** First shown: two thirds of "big" (about 70% of the screen's width, within its height). */
function baseFirstWidth() {
  const byHeight = ((window.innerHeight - 90) / BASE_HEIGHT) * BASE_WIDTH;
  return Math.round(Math.max(BASE_WIDTH * 0.45, (Math.min(window.innerWidth * 0.7, byHeight) * 2) / 3));
}

const baseKnob = (label, cls, { angle = 0, action = "", title = "" } = {}) => {
  const attrs = action ? `data-action="${action}" role="button" tabindex="0" title="${esc(title)}" aria-label="${esc(title)}"` : `aria-hidden="true"`;
  return `<div class="spt-cb-knob ${cls}"><span ${attrs} style="--rot:${angle}deg"></span><small>${label}</small></div>`;
};

/**
 * A VHF base station: the walkie-talkie's code in a desk set, installed in a place (everyone there uses
 * it). The signal meter, the frequency on a green display, VHF / HF band keys, CHANNEL / VOLUME /
 * SQUELCH, TX and RX lamps, and the desk microphone with its bar held to talk. Military look: an olive
 * steel case, an amber display, toggles and a handset with its press-to-talk switch.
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

  /** CHANNEL knob: the next channel of the band (or the previous one, right click). */
  _cb(step) {
    const item = this.item;
    const phone = getPhoneData(item);
    if (!phone || !this.on) return;
    if (baseBand(phone) === "hf") {
      const i = HF_FREQS.indexOf(hfFreq(phone));
      return setWalkie(item, { hf: HF_FREQS[(i + step + HF_FREQS.length) % HF_FREQS.length] });
    }
    const list = cbChannels(phone);
    const i = list.indexOf(cbChannel(phone));
    setWalkie(item, { cb: list[(i + step + list.length) % list.length] });
  }

  /** VHF / HF keys. */
  _band(band) {
    if (this.on && (band === "vhf" || band === "hf")) setWalkie(this.item, { band });
  }

  async _renderHTML() {
    const phone = getPhoneData(this.item);
    if (!phone) return `<div class="spt-cb"></div>`;
    const on = this.on;
    const air = on ? airOf(this.uuid) : { state: "" };
    const mil = skinOf(phone) === "basemil";
    const tune = baseTuning(phone);
    const list = tune.band === "hf" ? HF_FREQS.map(String) : cbChannels(phone);
    const at = tune.band === "hf" ? HF_FREQS.indexOf(tune.freq) : list.indexOf(tune.name);
    const shown = tune.band === "hf" ? `${tune.freq.toFixed(3)} MHz` : `${tune.name} · ${tune.freq.toFixed(3)}`;
    const bandKey = (b) => `<button type="button" class="spt-cb-btn ${on && tune.band === b ? "active" : ""}" data-action="band" data-band="${b}" ${on ? "" : "disabled"}>${b.toUpperCase()}</button>`;
    const status = { tx: t("Walkie.Tx"), rx: t("Walkie.Rx"), jam: t("Walkie.Jammed") }[air.state] ?? "";
    const who = air.state === "rx" && air.name ? ` · ${esc(air.name)}` : "";
    const ticks = Array.from({ length: 9 }, (_, i) => `<i style="--a:${-48 + i * 12}deg"></i>`).join("");
    return `<div class="spt-cb look-${mil ? "basemil" : "base"} band-${tune.band} ${on ? "on" : "off"} ${air.state}">
        <div class="spt-cb-set">
          <div class="spt-cb-face">
            <div class="spt-cb-brand">${esc(phone.label ?? "")}</div>
            <div class="spt-cb-row">
              <div class="spt-cb-meter" aria-hidden="true"><div class="spt-cb-scale">${ticks}<b>1</b><b>3</b><b>5</b><b>7</b><b>9</b><b>+20</b></div><div class="spt-cb-needle"></div><small>${t("Walkie.Signal")}</small></div>
              <div class="spt-cb-display">
                <div class="spt-cb-lcd" aria-live="polite">${on ? `<b>${tune.freq.toFixed(3)}</b><span><em>${tune.band === "hf" ? t("Walkie.BandHf") : t("Walkie.BandVhf")}</em>${tune.band === "hf" ? "MHz" : esc(tune.name)}</span>` : ""}</div>
                <div class="spt-cb-status">${on ? `${status}${who}` : ""}</div>
              </div>
              <div class="spt-cb-knobs">
                ${baseKnob(t("Walkie.Volume"), "vol", { angle: 30 })}
                ${baseKnob(t("Walkie.Squelch"), "sq", { angle: -20 })}
                ${baseKnob(t("Walkie.ChannelKnob"), "ch", { angle: -60 + at * 30, action: on ? "cbNext" : "", title: `${t("Walkie.ChannelHint")} (${shown})` })}
              </div>
            </div>
            <div class="spt-cb-row low">
              <button type="button" class="spt-cb-power ${on ? "active" : ""}" data-action="power" title="${on ? t("PowerOff") : t("PowerOn")}">PWR</button>
              ${bandKey("vhf")}${bandKey("hf")}
              <span class="spt-cb-lamp rx" title="RX"></span><small>RX</small>
              <span class="spt-cb-lamp tx" title="TX"></span><small>TX</small>
              <div class="spt-cb-grille" aria-hidden="true"></div>
            </div>
          </div>
        </div>
        ${mil ? `<div class="spt-cb-handset">
          <div class="spt-cb-cord" aria-hidden="true"></div>
          <div class="spt-cb-handset-body"><span class="ear" aria-hidden="true"></span><button type="button" class="spt-cb-ptt" data-spt-ptt ${on ? "" : "disabled"} title="${t("Walkie.Handset")}">PTT</button><span class="mouth" aria-hidden="true"></span></div>
        </div>` : `<div class="spt-cb-mic">
          <div class="spt-cb-mic-head" aria-hidden="true"></div>
          <div class="spt-cb-mic-stem" aria-hidden="true"></div>
          <div class="spt-cb-mic-foot"><button type="button" class="spt-cb-ptt" data-spt-ptt ${on ? "" : "disabled"} title="${t("Walkie.Microphone")}">PTT</button></div>
        </div>`}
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
  const Cls = isBaseStation(phone) ? BaseStationWindow : WalkieWindow;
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
