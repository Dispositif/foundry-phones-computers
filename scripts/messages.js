import { attChatHtml } from "./attachments.js";
import { MASKED, MODULE_ID, PAGER_MAX, SOCKET } from "./constants.js";
import { attOn, addLog, isSecure, secureWith, setSecureWith, allPhones, deviceFor, getLog, getPhoneData, hasSignal, holders, isNpcHeld, reachedUsers, keyFor, modelOf, msgOn, npcDevices, npcNumber, senderKey, phoneLabel, phonesByNumber, withItemLock, modeOf } from "./devices.js";
import { esc, isMasked, maskedLabel, nl2br } from "./util.js";
import { t } from "./i18n.js";
/* -------------------------------------------- */
/*  SMS                                         */
/* -------------------------------------------- */

export function smsHtml(sender, text, phoneName, att = null, mail = false, icon = null) {
  const to = phoneName ? `<span class="spt-sms-to">${icon ? `<i class="fas ${icon}"></i> ` : "→ "}${esc(phoneName)}</span>` : "";
  const body = [att ? attChatHtml(att) : "", text ? nl2br(text) : ""].filter(Boolean).join("<br>");
  return `<div class="spt-sms ${mail ? "spt-mail" : ""}"><div class="spt-sms-header"><i class="fas ${mail ? "fa-envelope" : "fa-comment-sms"}"></i> ${esc(maskedLabel(sender))} ${to}</div><div class="spt-sms-body">${body}</div></div>`;
}

/** Delivers a message to a PC's device: history, beep. secure = sent on a secure line (kept only if this device is secure too). */
export async function deliverToPhone(p, senderKeyOrName, text, att = null, { fwd = false, secure = false } = {}) {
  const model = modelOf(p.phone);
  if (!msgOn(p.phone)) {
    if (game.user.isGM) ui.notifications.warn(`📱 ${phoneLabel(p)} : ${t("Warn.NoSms")}`);
    return "nosms";
  }
  if (att && !attOn(p.phone)) {
    if (game.user.isGM) ui.notifications.warn(`📱 ${phoneLabel(p)} : ${t("Warn.NoAttachments")}`);
    att = null;
    if (!text) return "nosms";
  }
  if (model.pager) {
    // One line of PAGER_MAX characters: a callback number, a code, a word.
    const line = (text ?? "").replace(/\s+/g, " ").trim();
    text = line.slice(0, PAGER_MAX).trim();
    if (!text) return "nosms";
    if (line.length > PAGER_MAX && game.user.isGM) ui.notifications.warn(`📟 ${phoneLabel(p)} : ${t("Warn.PagerCut", { n: PAGER_MAX })}`);
  }
  const key = senderKey(senderKeyOrName, p.phone);
  const extra = { ...(att ? { att } : {}), ...(fwd ? { fwd: true } : {}), ...(secure && isSecure(p.phone) ? { secure: true } : {}) };
  const switchedOff = modeOf(p.phone) === "off";
  // A carried device no player holds (an NPC's): already read, so PCs who get it later see no unread badge.
  const read = isNpcHeld(p);
  if (!hasSignal(p.phone) || switchedOff) {
    // Pending: delivered (chat copy, beep) when signal returns or the device is switched on.
    await addLog(p.item, { kind: "sms", dir: "in", with: key, text, read, pending: true, ...extra });
    ui.notifications.info(`📵 ${phoneLabel(p)} : ${t(switchedOff ? "Info.SmsPendingOff" : "Info.SmsPending")}`);
    return true;
  }
  await addLog(p.item, { kind: "sms", dir: "in", with: key, text, read, ...extra });
  // Nothing in the chat: the player reads it on the device (window, floating button badge).
  const users = reachedUsers(p);
  if (!users.length) return false;
  const mode = modeOf(p.phone);
  // A pager also buzzes in silent mode, and opens by itself on the player's screen.
  // The Neural HUD (always silent) still beeps, heard by its wearer only (the sound plays on their client).
  if (mode === "on" || (model.pager && mode === "silent") || model.implant) {
    const extraSock = model.pager ? { open: p.item.uuid, silent: mode === "silent" } : {};
    for (const u of users) game.socket.emit(SOCKET, { type: "sms", targetUserId: u.id, notif: model.notif, item: p.item.uuid, ...extraSock });
  }
  return true;
}

/** Signal back: delivers pending messages and reports missed calls. */
export function flushPending(item) {
  // In the queue: two close signal returns do not deliver twice.
  return withItemLock(item, () => flushPendingNow(item));
}

export async function flushPendingNow(item) {
  const phone = getPhoneData(item);
  if (!phone || !hasSignal(phone) || modeOf(phone) === "off") return;
  const pending = getLog(phone, { includePending: true }).filter((e) => e.pending);
  if (!pending.length) return;
  await item.update({ [`flags.${MODULE_ID}.phone.log`]: (phone.log ?? []).map(({ pending: _, ...e }) => e) });

  const actor = item.parent instanceof Actor ? item.parent : null;
  const users = holders({ item, phone, actor });
  if (!users.length) return;
  const sms = pending.filter((e) => e.kind === "sms");
  const calls = pending.length - sms.length;
  for (const u of users) {
    const open = modelOf(phone).pager && sms.length && modeOf(phone) !== "off" ? item.uuid : undefined;
    game.socket.emit(SOCKET, { type: "signalBack", targetUserId: u.id, sms: sms.length, calls, label: phone.label, bip: modeOf(phone) === "on", notif: modelOf(phone).notif, open });
  }
}

export async function flushAll() {
  for (const p of allPhones()) await flushPending(p.item);
}

/**
 * Message sent by the GM. target = "phone:<number>" or "user:<id>".
 * secure: the GM writes as an NPC on a secure line ("Secure line" box), remembered on the device for that NPC.
 * Left undefined (journal links), the device's memory for that NPC decides.
 */
export async function sendSms(target, text, { sender = MASKED, att = null, secure } = {}) {
  if (!game.user.isGM) return ui.notifications.warn(t("Warn.GmOnlySms"));
  text = text?.trim() ?? "";
  if (!text && !att) return ui.notifications.warn(t("Warn.Empty"));
  const [kind, value] = String(target).split(/:(.*)/s);

  if (kind === "user") {
    const user = game.users.get(value);
    if (!user) return ui.notifications.warn(t("Warn.PlayerNotFound"));
    // A device the player's character carries that takes this message (with its image or document, if any).
    const p = deviceFor(user, att ? "att" : "message");
    if (p) {
      await deliverToPhone(p, npcNumber(sender), text, att, { secure: await npcSecure(p, sender, secure) });
      await logNpcSent(p, sender, text, att);
      return ui.notifications.info(`📱 ${t("Info.SentTo", { name: `${user.name} (${p.phone.label})` })}`);
    }
    // No device for it (already warned), or no assigned character to carry a phone: nothing is sent.
    if (user.character) return;
    return ui.notifications.warn(t("Warn.NoCharacter", { name: user.name }));
  }

  const phones = phonesByNumber(value);
  if (!phones.length) return ui.notifications.warn(t("Warn.NoDevice", { value }));
  for (const p of phones) {
    const ok = await deliverToPhone(p, npcNumber(sender), text, att, { secure: await npcSecure(p, sender, secure) });
    if (ok === false) ui.notifications.warn(`📱 ${phoneLabel(p)} : ${t("Warn.NobodyHolds")}`);
    else if (ok !== "nosms") await logNpcSent(p, sender, text, att);
  }
  ui.notifications.info(`📱 ${t("Info.SentTo", { name: value })}`);
}


/**
 * GM writing from a device an NPC carries: the message also goes in that device's history
 * (found if the PCs get hold of it). Marked npc: not a conversation the GM answers.
 */
async function logNpcSent(p, sender, text, att) {
  const number = senderKey(sender, p.phone);
  if (isMasked(number)) return;
  for (const q of npcDevices(number)) {
    if (q.item === p.item) continue;
    await addLog(q.item, { kind: "sms", dir: "out", with: keyFor(q.phone, p.phone.number), text, npc: true, ...(att ? { att } : {}) });
  }
}

/** GM writing as an NPC: secure line or not (the box, else what the device remembers for that NPC). */
async function npcSecure(p, sender, secure) {
  const key = keyFor(p.phone, npcNumber(sender));
  if (secure === undefined) return secureWith(p.phone, key);
  await setSecureWith(p.item, key, secure);
  return !!secure;
}
