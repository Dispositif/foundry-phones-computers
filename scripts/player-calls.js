import { DialogV2, MODULE_ID, RING_SRC, SOCKET } from "./constants.js";
import { callSound } from "./universes.js";
import { callLookClass, callsOn, displayName, findContact, getPhoneData, hasSignal, isUnknownName, keyFor, knownNpcFace, modelOf, modeOf, msgOn, phonesByNumber, skinOf, viaSatellite, lookClasses } from "./devices.js";
import { updateFab } from "./fab.js";
import { deviceNotice, esc, isMasked, maskedLabel, playLocal, rerenderAll, shieldIcon } from "./util.js";
import { PlayerPhone } from "./player-phone.js";
import { t } from "./i18n.js";
import { calledOn, closeDial, endLive, lineBusy, liveCalls } from "./live-call.js";
/* -------------------------------------------- */
/*  Player: incoming calls                      */
/* -------------------------------------------- */

export let activeCall = null; // { callId, caller, sound, dialog, timer, done }

export class RingDialog extends DialogV2 {
  _onClose(options) {
    super._onClose(options);
    this.onClosed?.();
  }
}

export async function receiveRing({ callId, caller, callerNumber, callerImg, timeout, phoneLabel: label, silent, ringSrc, itemUuid, secure = false }) {
  if (activeCall) endCall("decline"); // already on a call: drop the old call
  calledOn(callId); // called: no spectator window for this call

  const call = { callId, itemUuid, caller: caller ? maskedLabel(caller) : t("Call.Incoming"), done: false, sound: null, dialog: null, timer: null };
  activeCall = call;
  updateFab();

  const ringing = getPhoneData(fromUuidSync(itemUuid));
  const icon = ringing ? modelOf(ringing).icon : "fa-mobile-screen";
  const onScreen = (!!ringing && modelOf(ringing).callScreen) || (ringing?.model === "landline" && skinOf(ringing) === "modern");
  if (!game.user.isGM && onScreen) {
    // Smartphone, mobile and modern landline show the call on the device itself: open it (or bring it forward).
    call.screen = { caller: caller ? maskedLabel(caller) : callerNumber || null, known: !!caller, silent, img: callerImg ?? null, secure };
    const app = PlayerPhone.instance ?? new PlayerPhone();
    app._state.phoneUuid = itemUuid;
    app._skipRead = true;
    app.render({ force: true }).then(() => app.bringToFront?.());
  } else {
    const sec = secure ? `<p class="spt-ring-secure">${shieldIcon()} ${t("Secure.Line")}</p>` : "";
    const which = label ? `<p class="spt-which"><i class="fas ${icon}"></i> ${esc(label)}${silent ? ` (${t("Mode.silent").toLowerCase()})` : ""}</p>` : "";
    const dialog = new RingDialog({
      window: { title: t("Call.Incoming"), icon: `fas ${icon}` },
      classes: ["spt-phone-ring-dialog", "spt-player-phone", `spt-skin-${ringing ? skinOf(ringing) : "smartphone"}`, ...lookClasses(ringing), callLookClass(ringing)].filter(Boolean),
      position: { width: 320 },
      content: caller
        ? `<div class="spt-phone-ring ${silent ? "silent" : ""}">${which}<i class="fas fa-phone-volume"></i><p class="spt-caller">${esc(maskedLabel(caller))}</p><p>${t("Call.IsCalling")}</p>${sec}</div>`
        : `<div class="spt-phone-ring ${silent ? "silent" : ""}">${which}<i class="fas fa-phone-volume"></i><p class="spt-caller">${callerNumber ? esc(callerNumber) : t("Call.Ringing")}</p>${sec}</div>`,
      buttons: [
        { action: "answer", label: t("Call.Answer"), icon: "fas fa-phone", default: true, callback: () => "answer" },
        { action: "decline", label: t("Call.Decline"), icon: "fas fa-phone-slash", callback: () => "decline" }
      ],
      submit: (result) => {
        call.dialog = null; // DialogV2 closes by itself after submit
        endCall(result, call);
      }
    });
    dialog.onClosed = () => endCall("decline", call); // closing with the cross = decline
    call.dialog = dialog;
    dialog.render({ force: true });
  }

  // Silent mode: the agent still feels the phone buzz (only them).
  // The ring time starts now: the sound may wait for Foundry's audio unlock (no click in the page yet) and never start.
  if (timeout > 0) call.timer = setTimeout(() => endCall("missed", call), timeout * 1000);
  const src = silent ? callSound("silent") : ringSrc ? `modules/${MODULE_ID}/sounds/${ringSrc}` : RING_SRC;
  call.sound = await playLocal(src, { loop: true });
  if (call.done) call.sound?.stop(); // call ended while the sound was loading
}

/** Ends the incoming call on the player side. result = answer|decline|missed|cancelled */
export function endCall(result, call = activeCall) {
  if (!call || call.done) return;
  call.done = true;
  clearTimeout(call.timer);
  call.sound?.stop();
  if (activeCall === call) activeCall = null;
  updateFab();
  if (call.dialog?.rendered) call.dialog.close();
  if (call.screen) rerenderAll();

  if (result === "answer") playLocal(callSound("pickup"));
  else if (result === "decline") playLocal(callSound("hangup"));
  if (result === "cancelled") return;
  game.socket.emit(SOCKET, { type: "response", callId: call.callId, result, userId: game.user.id });
}

/* -------------------------------------------- */
/*  Player: outgoing actions                    */
/* -------------------------------------------- */

export function networkUp(phone) {
  if (!game.users.activeGM) {
    // The GM's client acts as the network: without it, no network.
    deviceNotice(t("Net.GmAbsent"), { warn: true });
    return false;
  }
  if (hasSignal(phone)) return true;
  deviceNotice(t("Net.NoSignal"), { warn: true });
  return false;
}

/** fwdSecure: forwarding an encrypted message (the GM is told if it leaves in clear). */
export function playerSendSms(item, to, text, { att = null, fwd = false, fwdSecure = false } = {}) {
  if (!msgOn(getPhoneData(item))) return false;
  text = text?.trim() ?? "";
  to = to?.trim();
  if ((!text && !att) || !to) return false;
  if (isMasked(to)) return deviceNotice(t("Warn.CantReplyMasked"), { warn: true }), false;
  if (isUnknownName(getPhoneData(item), to)) return deviceNotice(t("Warn.UnknownName", { name: to }), { warn: true }), false;
  if (getPhoneData(item)?.locked) return deviceNotice(t("Warn.Locked"), { warn: true }), false;
  if (modeOf(getPhoneData(item)) === "off") return deviceNotice(t("Warn.PhoneOff"), { warn: true }), false;
  if (!networkUp(getPhoneData(item))) return false;
  // Through the satellite: the GM decides whether the link is established (the device says it searches).
  if (viaSatellite(getPhoneData(item))) deviceNotice(t("Satellite.Searching"), { icon: "fa-satellite" });
  game.socket.emit(SOCKET, { type: "playerSms", fromItemUuid: item.uuid, to, text, att, fwd, fwdSecure, userId: game.user.id });
  return true;
}

export let outgoing = null; // { callId, dialog, done, screen?, itemUuid, hangup }

export function playerCall(item, to) {
  to = to?.trim();
  if (!to) return;
  if (isMasked(to)) return deviceNotice(t("Warn.CantCallMasked"), { warn: true });
  const phone = getPhoneData(item);
  if (isUnknownName(phone, to)) return deviceNotice(t("Warn.UnknownName", { name: to }), { warn: true });
  if (!callsOn(phone)) return;
  // Dialing the device's own number (or a contact saved with it).
  const bare = (s) => String(s ?? "").toLowerCase().replace(/[\s\-()]/g, "");
  if (phone?.number && bare(keyFor(phone, to)) === bare(phone.number)) return deviceNotice(t("Warn.OwnNumber"), { warn: true });
  if (phone?.locked) return deviceNotice(t("Warn.Locked"), { warn: true });
  if (modeOf(phone) === "off") return deviceNotice(t("Warn.PhoneOff"), { warn: true });
  if (outgoing) return deviceNotice(t("Warn.AlreadyCalling"), { warn: true });
  // A call already rings or is in progress at the table: the network is busy (checked again by the GM).
  if (activeCall || lineBusy({ ringing: true })) return deviceNotice(t("CallerResult.busy"), { warn: true, icon: "fa-signal spt-busy" });
  if (!networkUp(phone)) return;

  const callId = foundry.utils.randomID();
  const call = { callId, done: false, dialog: null, sound: null, itemUuid: item.uuid };
  outgoing = call;
  const name = displayName(phone, keyFor(phone, to));
  const hangup = () => {
    if (call.done) return;
    call.done = true;
    outgoing = null;
    stopOutgoingSound(call);
    if (call.screen) rerenderAll();
    game.socket.emit(SOCKET, { type: "playerHangup", callId });
  };
  call.hangup = hangup;
  // Through the satellite: the device searches for it until the GM decides (no ringback tone yet).
  call.searching = viaSatellite(phone);
  if (modelOf(phone).callScreen) {
    // Smartphone, mobile, brick and satellite phone: the call shows on the device itself, not in a window.
    call.screen = { name, img: knownFace(phone, to), face: !!modelOf(phone).callFace, searching: call.searching };
    const app = PlayerPhone.instance ?? new PlayerPhone();
    app._state.phoneUuid = item.uuid;
    app.render({ force: true }).then(() => app.bringToFront?.());
  } else showOutgoingDialog(call, name, hangup);
  game.socket.emit(SOCKET, { type: "playerCall", fromItemUuid: item.uuid, to, callId, userId: game.user.id });
  if (call.searching) startSatSearch(call);
  else startRingback(call, item);
}

/** Searching for the satellite: the whole table hears the device beep until the GM decides. */
function startSatSearch(call) {
  game.socket.emit(SOCKET, { type: "satNearby", callId: call.callId, exclude: [game.user.id] });
  playLocal(callSound("search"), { loop: true, gain: 0.5 }).then((sound) => {
    call.sound = sound;
    if (call.done || !call.searching) sound?.stop();
  });
}

/** Narration: the whole table hears the ringback tone and knows who is on the phone. */
function startRingback(call, item) {
  const agent = item?.parent?.name ?? game.user.character?.name ?? game.user.name;
  const img = item?.parent?.img ?? game.user.character?.img ?? null;
  game.socket.emit(SOCKET, { type: "callNearby", callId: call.callId, exclude: [game.user.id], name: agent, img, timeout: game.settings.get(MODULE_ID, "ringTimeout"), look: callLookClass(getPhoneData(item)) });
  playLocal(callSound("ringback"), { loop: true }).then((sound) => {
    call.sound?.stop();
    call.sound = sound;
    if (call.done || call.ringing) sound?.stop();
  });
}

/** The GM established the satellite link: the call goes on (ringback tone). */
export function onSatLink({ callId }) {
  const call = outgoing;
  if (!call || call.callId !== callId || call.done || !call.searching) return;
  call.searching = false;
  call.satLinked = true;
  call.sound?.stop();
  call.sound = null;
  stopEntry(`sat:${callId}`);
  game.socket.emit(SOCKET, { type: "satNearbyStop", callId });
  if (call.screen) {
    call.screen.searching = false;
    rerenderAll();
  }
  startRingback(call, fromUuidSync(call.itemUuid));
}

/**
 * Portrait of who is called, only if the agent knows them (saved in their contacts) and it is
 * another agent's device. NPC portraits: not yet (silhouette).
 */
function knownFace(phone, to) {
  const key = keyFor(phone, to);
  // An NPC's own device: their face if the agent knows the number or the device is public.
  const npc = knownNpcFace(phone, key);
  if (npc) return npc;
  if (!findContact(phone, to)) return null;
  const target = phonesByNumber(key).find((p) => p.actor?.hasPlayerOwner);
  return target?.actor.img ?? null;
}

/** Landlines and terminals: the outgoing call in a small window. */
function showOutgoingDialog(call, name, hangup) {
  const dialog = new RingDialog({
    window: { title: t("Call.Outgoing"), icon: "fas fa-mobile-screen" },
    classes: ["spt-phone-ring-dialog", callLookClass(getPhoneData(fromUuidSync(call.itemUuid)))].filter(Boolean),
    position: { width: 320 },
    content: `<div class="spt-phone-ring outgoing"><i class="fas fa-phone"></i><p class="spt-caller">${esc(name)}</p><p>${t("Call.Calling")}</p></div>`,
    buttons: [{ action: "hangup", label: t("Call.HangUp"), icon: "fas fa-phone-slash", default: true, callback: () => "hangup" }],
    submit: () => {
      call.dialog = null;
      hangup();
    }
  });
  dialog.onClosed = hangup;
  call.dialog = dialog;
  dialog.render({ force: true });
}

/** Stops the ringback tone, here and for the other players. */
function stopOutgoingSound(call) {
  call.sound?.stop();
  game.socket.emit(SOCKET, { type: "nearbyStop", callId: call.callId });
}

export const CALLER_RESULTS = {
  unassigned: () => t("CallerResult.unassigned"),
  unreachable: () => t("CallerResult.unreachable"),
  noanswer: (name) => t("CallerResult.noanswer", { name }),
  busy: () => t("CallerResult.busy"),
  neterror: () => t("CallerResult.neterror"),
  nosat: () => t("CallerResult.nosat")
};

export function onCallResult({ callId, result, name }) {
  if (!outgoing || outgoing.callId !== callId) return;
  const call = outgoing;
  call.done = true;
  outgoing = null;
  stopOutgoingSound(call);
  if (call.dialog?.rendered) call.dialog.close();
  if (call.screen) rerenderAll();
  // Answered: the device shows the call, no notice. Otherwise, a notice on the device.
  if (result === "answer") return playLocal(callSound("pickup"));
  const msg = (CALLER_RESULTS[result] ?? CALLER_RESULTS.noanswer)(name);
  const notice = () => deviceNotice(msg, { warn: true, icon: ["busy", "neterror"].includes(result) ? "fa-signal spt-busy" : result === "nosat" ? "fa-satellite" : null });
  // Unreachable, no answer (sci-fi universes): the line ends with a sound.
  const end = { unreachable: "unreachable", nosat: "unreachable", noanswer: "noanswer" }[result];
  if (end && callSound(end)) playLocal(callSound(end));
  // Not in service: the network's tones come first, then the device says it.
  if (result !== "unassigned") return notice();
  playLocal(callSound("sit"));
  setTimeout(notice, callSound("sitMs"));
}


/* Narration: every other player hears another agent's phone ring, or their ringback tone (the call window shows who). */
const nearby = new Map(); // "kind:callId" -> { sound, timer, done } (a call between agents has both kinds)

async function playNearby({ kind, callId, exclude = [], src, timeout }) {
  const id = `${kind}:${callId}`;
  if (game.user.isGM || exclude.includes(game.user.id) || nearby.has(id)) return;
  const entry = { sound: null, timer: null, done: false };
  nearby.set(id, entry);
  // No notice: the call window shows who calls and whose phone rings.
  // Safety net if the stop message is lost: the ring duration, or 5 minutes when it rings until answered.
  entry.timer = setTimeout(() => stopNearbyRing({ callId }), (timeout > 0 ? timeout + 2 : 300) * 1000);
  entry.sound = await playLocal(src, { loop: true, gain: 0.7 });
  if (entry.done) entry.sound?.stop();
}

export function receiveNearbyRing({ callId, exclude, ringSrc, timeout }) {
  // Call between agents: everyone hears only the ringing phone, not the ringback tone.
  if (nearby.has(`call:${callId}`)) stopEntry(`call:${callId}`);
  else stopEntry(`call:${callId}`, { tombstone: true }); // ringback notice not arrived yet: block it
  if (outgoing?.callId === callId) {
    outgoing.ringing = true;
    outgoing.sound?.stop();
  }
  const src = ringSrc ? `modules/${MODULE_ID}/sounds/${ringSrc}` : RING_SRC;
  return playNearby({ kind: "ring", callId, exclude, timeout, src });
}

export function receiveNearbyCall({ callId, exclude, timeout }) {
  return playNearby({ kind: "call", callId, exclude, timeout, src: callSound("ringback") });
}

export function receiveNearbySat({ callId, exclude }) {
  return playNearby({ kind: "sat", callId, exclude, timeout: 0, src: callSound("search") });
}

export function stopNearbySat({ callId }) {
  stopEntry(`sat:${callId}`);
}

export function stopNearbyRing({ callId }) {
  stopEntry(`sat:${callId}`);
  stopEntry(`ring:${callId}`);
  stopEntry(`call:${callId}`);
}

function stopEntry(id, { tombstone = false } = {}) {
  if (tombstone) nearby.set(id, { sound: null, timer: null, done: true });
  const entry = nearby.get(id);
  if (!entry) return;
  entry.done = true;
  clearTimeout(entry.timer);
  entry.sound?.stop();
  // Keep a finished ringback entry so a late callNearby does not start it again.
  if (id.startsWith("call:")) setTimeout(() => nearby.delete(id), 10000);
  else nearby.delete(id);
}

/**
 * The active GM left: their browser was the network, so it is gone with every call it carried (in-game, a
 * network failure; the agents call back). Calls ringing or being dialed end on the players' side (no history:
 * that GM is not there to write it), calls in progress are cut for everyone. Another GM still connected becomes
 * the network: it records the durations of the cut calls.
 */
export function onNetworkGone() {
  for (const d of [...liveCalls.values()]) {
    if (d.dialing) closeDial(d.callId);
    else if (!d.ended) endLive(d.callId, "cut");
  }
  if (game.user.isGM) return;
  if (activeCall) endCall("cancelled");
  const call = outgoing;
  if (call && !call.done) {
    call.done = true;
    outgoing = null;
    call.sound?.stop();
    if (call.dialog?.rendered) call.dialog.close();
    if (call.screen) rerenderAll();
    deviceNotice(t("Net.GmAbsent"), { warn: true });
  }
  // Other agents' phones ringing nearby, and the "who is calling" windows.
  for (const id of [...nearby.keys()]) stopEntry(id);
}
