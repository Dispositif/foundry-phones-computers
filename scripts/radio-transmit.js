import { DialogV2, SOCKET } from "./constants.js";
import { allRadios, getLog, getPhoneData, holders, isRadio, mutateLog, patchLog } from "./devices.js";
import { senderHolds } from "./gm-actions.js";
import { MAX_CHARS, decode, encode, limitWords, fitUnit, normalize } from "./morse.js";
import { deviceNotice, esc, flagPatch, isActiveGM } from "./util.js";
import { t } from "./i18n.js";
// The window side (radio.js) plays a transmission; it calls back here only when used, never on load.
import { liveEntryId, onAir, onShow, rerenderRadio, startLive, stopLive } from "./radio.js";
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

/** "6.420 MHz" */
export function freqLabel(f) {
  return Number.isFinite(Number(f)) ? `${Number(f).toFixed(3)} MHz` : "";
}


export function radioEntry(uuid) {
  const item = fromUuidSync(uuid);
  const phone = getPhoneData(item);
  return isRadio(phone) ? { item, phone, actor: item.parent instanceof Actor ? item.parent : null } : null;
}

export function findEntry(uuid, id) {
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
    if (data.dir === "out" && !data.replay) {
      notifyGm(data);
      // Every radio on that frequency picks it up (written by the active GM).
      if (isActiveGM()) intercept(data.uuid, decode(data.code ?? ""), { freq: data.freq, decoded: true });
    }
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
  if (onAir(uuid)) return deviceNotice(t("Radio.Busy"), { warn: true }), false;
  const text = normalize(limitWords(String(raw ?? "").slice(0, MAX_CHARS)).trim());
  if (!text) return deviceNotice(t("Radio.Empty"), { warn: true }), false;
  if (!game.users.activeGM) return deviceNotice(t("Net.GmAbsent"), { warn: true }), false;
  const entry = { id: foundry.utils.randomID(), t: Date.now(), kind: "morse", dir: "out", text, freq: radioFreq(p.phone), seen: false };
  const code = encode(text);
  broadcast(uuid, { entryId: entry.id, dir: "out", code, unit: fitUnit(code), freq: entry.freq }, { text });
  // The holder writes the history; an installed station (a world item) is written by the GM.
  if (p.item.isOwner) await mutateLog(p.item, (log) => [entry, ...log]);
  else game.socket.emit(SOCKET, { type: "morse", action: "tx", itemUuid: uuid, entry, userId: game.user.id });
  return true;
}

/** Active GM: a player who does not own the radio transmitted from it. */
function onPlayerTx({ itemUuid, entry, userId }) {
  const item = fromUuidSync(itemUuid);
  if (!isRadio(getPhoneData(item)) || !senderHolds(item, userId)) return;
  const text = normalize(limitWords(String(entry?.text ?? "").slice(0, MAX_CHARS)).trim());
  if (!text || typeof entry?.id !== "string") return;
  const freq = radioFreq(getPhoneData(item));
  return mutateLog(item, (log) => (log.some((e) => e.id === entry.id) ? null : [{ id: entry.id, t: Date.now(), kind: "morse", dir: "out", text, freq, seen: false }, ...log]));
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
  if (p.item.isOwner) return p.item.update(flagPatch(data));
  if (game.users.activeGM) game.socket.emit(SOCKET, { type: "morse", action: "set", itemUuid: uuid, patch: data, userId: game.user.id });
}

function cleanRadioPatch(phone, patch) {
  const data = {};
  if (patch?.freq !== undefined) {
    const f = Number(patch.freq);
    if (radioChannels(phone.postit).includes(f) && f !== phone.freq) data.freq = f;
  }
  if (patch?.postit !== undefined) {
    const text = String(patch.postit ?? "").slice(0, POSTIT_MAX);
    if (text !== (phone.postit ?? "")) data.postit = text;
  }
  return Object.keys(data).length ? data : null;
}

/** Active GM: a holder who does not own the radio tuned it or wrote on its post-it. */
function onPlayerSet({ itemUuid, patch, userId }) {
  const item = fromUuidSync(itemUuid);
  const phone = getPhoneData(item);
  if (!isRadio(phone) || !senderHolds(item, userId)) return;
  const data = cleanRadioPatch(phone, patch);
  if (data) return item.update(flagPatch(data));
}

/* -------------------------------------------- */
/*  GM: transmits to a radio, replays, reveals  */
/* -------------------------------------------- */

/** GM: transmits a message to a radio. decoded: each letter shows on the pad under its code. */
export async function gmTransmit(uuid, raw, { decoded = true } = {}) {
  const p = radioEntry(uuid);
  if (!p || !game.user.isGM) return false;
  if (onAir(uuid)) return ui.notifications.warn(t("Radio.Busy")), false;
  const text = normalize(String(raw ?? "").slice(0, MAX_CHARS * 2));
  if (!text) return ui.notifications.warn(t("Radio.Empty")), false;
  const entry = { id: foundry.utils.randomID(), t: Date.now(), kind: "morse", dir: "in", text, freq: radioFreq(p.phone), decoded: !!decoded };
  // Stored first: the pads that animate it find the message.
  await mutateLog(p.item, (log) => [entry, ...log]);
  const code = encode(text);
  // Decoded: each letter shows under its code as the code ends (no writing afterwards).
  broadcast(uuid, { entryId: entry.id, dir: "in", code, unit: fitUnit(code) });
  // The other radios tuned to that frequency pick it up too.
  intercept(uuid, text, { freq: entry.freq, decoded: !!decoded });
  return true;
}

/**
 * Interception (active GM): a transmission on a frequency reaches every other Morse radio tuned to it, a
 * box or a station. Each one gets it on its pad as a message received (decoded, or dots and dashes as the
 * GM sent it), pencilled live; the table already hears the beeps, so no sound again.
 */
export async function intercept(fromUuid, text, { freq, decoded = true } = {}) {
  if (!game.user.isGM || !text || !Number.isFinite(Number(freq))) return [];
  const code = encode(text);
  const got = [];
  for (const p of interceptors(fromUuid, Number(freq))) {
    const entry = { id: foundry.utils.randomID(), t: Date.now(), kind: "morse", dir: "in", text, freq: Number(freq), decoded: !!decoded, intercepted: true };
    await mutateLog(p.item, (log) => [entry, ...log]);
    broadcast(p.item.uuid, { entryId: entry.id, dir: "in", code, unit: fitUnit(code), sound: false });
    got.push(p.item.uuid);
  }
  return got;
}

/** The other Morse radios tuned to that frequency. */
export function interceptors(fromUuid, freq) {
  return allRadios().filter((p) => p.item.uuid !== fromUuid && radioFreq(p.phone) === freq);
}

/**
 * GM: plays a message again for the whole table; the pads open on its page. A sheet a player had torn off
 * comes back on a new sheet at the end of the pad, as a fresh reception: the same message (no copy in
 * Messages), no longer torn, dated now (the pad and Messages sort by date).
 */
export async function replay(uuid, entryId) {
  const e = findEntry(uuid, entryId);
  if (!e || !game.user.isGM) return;
  const p = radioEntry(uuid);
  if (e.torn && p) {
    await mutateLog(p.item, (log) =>
      log.map((x) => {
        if (x.kind !== "morse" || x.id !== entryId) return x;
        const { torn, ...back } = x;
        return { ...back, t: Date.now() };
      })
    );
  }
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
  if (liveEntryId(uuid) === entryId) {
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
