import { MASKED, MODULE_ID, RESULT_LABELS, SOCKET } from "./constants.js";
import { addLog, callLookClass, callingNpcFace, callsOn, deviceFor, displayName, findContact, getPhoneData, hasSignal, holders, isFixed, isLandline, isNpcHeld, isSecure, keyFor, reachedUsers, modelOf, modeOf, npcDevices, npcNumber, patchLog, phoneLabel, phonesByNumber, publicNpc, ringOf, secureWith, senderKey, setSecureWith, skinOf } from "./devices.js";
import { maskedLabel, rerenderAll } from "./util.js";
import { t } from "./i18n.js";
import { agentSide, closeDial, lineBusy, npcSide, openGmRing, placeSide, startLive } from "./live-call.js";
import { gmIncoming } from "./gm-actions.js";
import { callLinkPending } from "./satellite.js";
/* -------------------------------------------- */
/*  Calls ringing at players                    */
/* -------------------------------------------- */

// callId -> { caller, label, open: Map<userId, itemUuid|null>, origin, lastResult }
export const pendingCalls = new Map();

/**
 * Rings a device (target = "phone:<number>") or a player ("user:<id>").
 * origin = { userId, itemUuid, callId, key, name } when the call comes from another PC.
 */
/** The network takes one call at a time: one ringing or in progress, anywhere. */
export function networkBusy() {
  return pendingCalls.size > 0 || gmIncoming.size > 0 || callLinkPending() || lineBusy();
}

/**
 * secure: the GM calls as an NPC on a secure line ("Secure line" box), remembered on the device for that NPC.
 * Left undefined (journal links, call back), the device's memory for that NPC decides.
 */
export async function ring(target, { caller = MASKED, origin = null, callId = foundry.utils.randomID(), secure } = {}) {
  if (!game.user.isGM) return ui.notifications.warn(t("Warn.GmOnlyCall"));
  // GM calling while another call rings or is in progress: the network is busy.
  if (!origin && networkBusy()) return ui.notifications.warn(t("Warn.NetworkBusy"));
  const [kind, value] = String(target).split(/:(.*)/s);
  const timeout = game.settings.get(MODULE_ID, "ringTimeout");
  // A directory name rings as its number, so the agent's own contact name shows on their device.
  const call = { caller, from: npcNumber(caller), label: value, open: new Map(), origin, lastResult: "nobody", secure: false };

  const emitRing = (userId, extra) => {
    call.open.set(userId, extra.itemUuid ?? null);
    game.socket.emit(SOCKET, { type: "ring", targetUserId: userId, callId, timeout, ...extra });
  };

  if (kind === "user") {
    const user = game.users.get(value);
    if (!user) return ui.notifications.warn(t("Warn.PlayerNotFound"));
    // A device the player's character carries that takes calls rings like any device.
    const p = deviceFor(user, "call");
    if (p) return ring(`phone:${p.phone.number}`, { caller, origin, callId, secure });
    // No device for it (already warned), or no assigned character to carry a phone: nothing rings.
    if (user.character) return;
    return ui.notifications.warn(t("Warn.NoCharacter", { name: user.name }));
  } else {
    const phones = phonesByNumber(value).filter((p) => p.item.uuid !== origin?.itemUuid);
    if (!phones.length) {
      if (origin) return finishOrigin(origin, "unassigned");
      return ui.notifications.warn(t("Warn.NoDevice", { value }));
    }
    // As an NPC: the caller's number, even if given by a name (directory, or the agent's contact).
    if (!origin) call.from = senderKey(caller, phones[0].phone);
    // Called as an NPC who carries a device: the call goes in that device's history (answered: patched below).
    // Only a call to a PC (someone holds the device called): what the NPC's phone would show if PCs search it.
    if (!origin && phones.some((p) => holders(p).length)) {
      for (const q of npcDevices(call.from)) if (!phones.some((p) => p.item === q.item)) addLog(q.item, { kind: "call", call: callId, dir: "out", with: keyFor(q.phone, value), result: "noanswer", npc: true });
    }
    if (!origin) {
      if (secure === undefined) secure = phones.some((p) => secureWith(p.phone, keyFor(p.phone, call.from)));
      else for (const p of phones) await setSecureWith(p.item, keyFor(p.phone, call.from), secure);
      call.secure = !!secure;
    }
    for (const p of phones) {
      const mode = modeOf(p.phone);
      const users = reachedUsers(p, { activeOnly: true });
      if (!callsOn(p.phone)) {
        // A laptop never takes calls (unassigned); a tablet or console with calls switched off is unreachable.
        call.lastResult = modelOf(p.phone).callOption ? "nocalls" : "unassigned";
        if (!origin) ui.notifications.warn(`💻 ${phoneLabel(p)} : ${t(modelOf(p.phone).mail ? "Warn.ComputerNoCalls" : "Warn.NoCalls")}`);
        continue;
      }
      const result = !hasSignal(p.phone) ? "nosignal" : mode === "off" ? "off" : !users.length ? "nobody" : null;
      if (result) {
        call.lastResult = result;
        if (!origin) {
          ui.notifications.warn(`📱 ${phoneLabel(p)} : ${RESULT_LABELS[result]}.`);
        }
        // Without signal, the missed call only shows when signal returns. An NPC's device keeps only calls with PCs.
        if (!isNpcHeld(p)) addLog(p.item, { kind: "call", call: callId, dir: "in", with: keyFor(p.phone, call.from), result: "missed", read: false, pending: result === "nosignal" || result === "off" });
        continue;
      }
      for (const u of users) {
        emitRing(u.id, {
          caller: modelOf(p.phone).callerId ? displayName(p.phone, call.from) : null,
          callerNumber: landlineNumber(p, call.from),
          callerImg: knownCallerFace(p, call.from, origin),
          itemUuid: p.item.uuid,
          phoneLabel: isLandline(p.phone) && game.scenes.get(p.phone.sceneId) ? `${p.phone.label} (${game.scenes.get(p.phone.sceneId).name})` : p.phone.label,
          silent: mode === "silent",
          ringSrc: ringOf(p.phone),
          // Secure line, known while it rings: both ends secure (the calling agent's device, or the GM's choice for the NPC).
          secure: isSecure(p.phone) && (origin ? isSecure(getPhoneData(fromUuidSync(origin.itemUuid))) : call.secure)
        });
      }
      // Narration: every other player hears a carried phone ring (ring mode only), softer.
      if (mode === "on" && !isFixed(p.phone) && p.actor) {
        call.nearby = true;
        // Called by an NPC with a public number: the table sees who calls.
        const caller = origin ? null : publicNpc(call.from);
        game.socket.emit(SOCKET, { type: "ringNearby", callId, exclude: users.map((u) => u.id), name: p.actor.name, img: p.actor.img, ringSrc: ringOf(p.phone), timeout, caller, look: callLookClass(p.phone, origin ? getPhoneData(fromUuidSync(origin.itemUuid)) : null) });
      }
    }
  }

  if (!call.open.size) {
    if (origin) finishOrigin(origin, { nosignal: "unreachable", off: "unreachable", nocalls: "unreachable", unassigned: "unassigned" }[call.lastResult] ?? "noanswer");
    return;
  }
  pendingCalls.set(callId, call);
  // GM: the call window while it rings. As an NPC: the NPC and the agent called (hang-up button).
  // Between agents: who calls whom ("network unavailable" button).
  const [userId, itemUuid] = call.open.entries().next().value;
  const from = origin ? agentSide(fromUuidSync(origin.itemUuid), origin.userId) : npcSide(call.from, "", maskedLabel(caller), call.secure);
  // An installed device rings for everyone in the room: the place shows, not one of the agents.
  const ringing = fromUuidSync(itemUuid);
  openGmRing(callId, from, isFixed(getPhoneData(ringing)) ? placeSide(ringing) : agentSide(ringing, userId));
  rerenderAll();
  return callId;
}

export function hangUp(callId, { notifyOrigin = true } = {}) {
  const call = pendingCalls.get(callId);
  if (!call) return;
  pendingCalls.delete(callId);
  stopNearby(call, callId);
  closeDial(callId);
  const logged = new Set();
  for (const [userId, itemUuid] of call.open) {
    game.socket.emit(SOCKET, { type: "cancel", targetUserId: userId, callId });
    if (itemUuid && !logged.has(itemUuid)) {
      logged.add(itemUuid);
      const item = fromUuidSync(itemUuid);
      if (item) addLog(item, { kind: "call", call: callId, dir: "in", with: keyFor(getPhoneData(item), call.from), result: "missed", read: false });
    }
  }
  if (call.origin && notifyOrigin) finishOrigin(call.origin, "noanswer");
  if (!call.origin) ui.notifications.info(`📱 ${t("Info.CallInterrupted")}`);
  rerenderAll();
}

/** GM, between agents while it rings: the network fails. The caller gets a network error, the callee a missed call. */
export function failCall(callId) {
  const origin = pendingCalls.get(callId)?.origin;
  if (!origin) return;
  hangUp(callId, { notifyOrigin: false });
  finishOrigin(origin, "neterror");
}

export function hangUpAll() {
  for (const callId of [...pendingCalls.keys()]) hangUp(callId);
}

export function onResponse({ callId, result, userId }) {
  const call = pendingCalls.get(callId);
  if (!call) return; // call placed by another GM
  const itemUuid = call.open.get(userId);
  call.open.delete(userId);
  // One device ringing for several players (a landline in a room, co-owners): one hangs up, it stops for all.
  if (result === "decline" && itemUuid) {
    for (const [otherId, uuid] of [...call.open]) {
      if (uuid !== itemUuid) continue;
      game.socket.emit(SOCKET, { type: "cancel", targetUserId: otherId, callId });
      call.open.delete(otherId);
    }
  }
  call.lastResult = result;
  const user = game.users.get(userId);
  const item = itemUuid ? fromUuidSync(itemUuid) : null;
  if (item) addLog(item, { kind: "call", call: callId, dir: "in", with: keyFor(getPhoneData(item), call.from), result, ...(result === "missed" ? { read: false } : {}), ...(call.origin?.sat ? { sat: true } : {}) });

  if (!call.origin) {
    const where = item ? ` (${getPhoneData(item)?.label ?? item.name})` : "";
    const text = `${user?.name ?? "?"}${where} ${RESULT_LABELS[result] ?? result} — ${t("Caller").toLowerCase()} : ${maskedLabel(call.caller)}`;
    // Answered: the call window says it. Otherwise a short notice.
    if (result !== "answer") ui.notifications.warn(`📱 ${text}`);
  }

  if (result === "answer") {
    // Someone picked up: stop ringing for the others (shared number, co-owners).
    for (const otherId of call.open.keys()) game.socket.emit(SOCKET, { type: "cancel", targetUserId: otherId, callId });
    call.open.clear();
    if (item) startLive(callId, ...liveSides(call, item, userId));
    if (!call.origin) for (const q of npcDevices(call.from)) patchLog(q.item, (e) => e.call === callId && e.dir === "out", { result: "answer" });
  }
  if (!call.open.size) {
    pendingCalls.delete(callId);
    stopNearby(call, callId);
    closeDial(callId); // GM ringing window (answered: it is now the call window and stays)
    if (call.origin) finishOrigin(call.origin, result === "answer" ? "answer" : result === "off" ? "unreachable" : "noanswer");
  }
  rerenderAll();
}

/** Closes a call placed by a player: history + outcome shown to them. */
export function finishOrigin(origin, result) {
  const item = fromUuidSync(origin.itemUuid);
  if (item) addLog(item, { kind: "call", call: origin.callId, dir: "out", with: origin.key, result, ...(origin.sat ? { sat: true } : {}) });
  game.socket.emit(SOCKET, { type: "callResult", targetUserId: origin.userId, callId: origin.callId, result, name: origin.name });
}


/** The two ends of an answered call: the calling agent (or the GM's NPC) and the agent who picked up. */
function liveSides(call, item, userId) {
  const phone = getPhoneData(item);
  const b = agentSide(item, userId);
  if (call.origin) {
    const a = agentSide(fromUuidSync(call.origin.itemUuid), call.origin.userId);
    a.seen = displayName(phone, keyFor(phone, call.from));
    b.seen = call.origin.name;
    return [a, b];
  }
  const npc = npcSide(call.from, displayName(phone, keyFor(phone, call.from)), maskedLabel(call.caller), call.secure, phone);
  // The NPC called: a device with caller ID shows their portrait, even for a number the agent does not know.
  if (modelOf(phone).callerId) npc.face = callingNpcFace(call.from) ?? npc.face;
  return [npc, b];
}

/**
 * Smartphone: the face of the agent who calls, if they are in this device's contacts,
 * or the NPC who calls (known number or not).
 */
function knownCallerFace(p, from, origin) {
  if (p.phone.model !== "smartphone") return null;
  // Called by an NPC: their face (their own device, or the actor named like the directory line).
  if (!origin) return callingNpcFace(from);
  if (!findContact(p.phone, from)) return null;
  const actor = fromUuidSync(origin.itemUuid)?.parent;
  return actor instanceof Actor ? actor.img : null;
}

/**
 * Modern landline: the ringing popup shows the caller's number, only when it looks like one (digits).
 * Names, emails and hidden numbers just ring; the vintage landline shows nothing.
 */
function landlineNumber(p, caller) {
  const number = String(caller ?? "").trim();
  if (!isLandline(p.phone) || skinOf(p.phone) !== "modern") return null;
  return /^\+?\d{3,}$/.test(number.replace(/[\s\-.()]/g, "")) ? number : null;
}

/** Stops the soft ring heard by the other players. */
function stopNearby(call, callId) {
  if (call.nearby) game.socket.emit(SOCKET, { type: "ringNearbyStop", callId });
}
