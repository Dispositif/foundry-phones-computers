import { MODULE_ID, SOCKET } from "./constants.js";
import { getPhoneData, modelOf } from "./devices.js";
import { senderHolds } from "./gm-actions.js";
import { t } from "./i18n.js";
import { isActiveGM, rerenderAll } from "./util.js";
/* -------------------------------------------- */
/*  Notes app: one note per device              */
/* -------------------------------------------- */
// The note belongs to the device, not to the player: whoever holds the device next reads it.
// The GM can write one beforehand (an NPC's phone found with a locker code in it).

// Consoles call it the logbook; the Neural HUD, the pebble and the mobile have it in their menu.
const NOTES_MODELS = ["smartphone", "mobile", "pad", "computer", "desktop", "shipconsole", "neural", "pebble"];
export const NOTE_MAX = 2000;

export function registerNotesSettings() {
  game.settings.register(MODULE_ID, "notesApp", { scope: "world", config: false, type: Boolean, default: true, onChange: () => rerenderAll() });
}

export function notesEnabled() {
  return !!game.settings.get(MODULE_ID, "notesApp");
}

export function setNotesEnabled(on) {
  return game.settings.set(MODULE_ID, "notesApp", !!on);
}

/** The device has the Notes app. */
export function hasNotes(phone) {
  return notesEnabled() && NOTES_MODELS.includes(phone?.model);
}

/** Name of the app on this device: "Logbook" on a ship console, else "Notes" (or the universe's word). */
export function notesLabel(phone) {
  return t(modelOf(phone).logbook ? "Notes.Logbook" : "Notes.App");
}

export function noteOf(phone) {
  return String(phone?.note ?? "");
}

/** Saves the device's note: directly when the user owns the device, else through the GM. */
export function saveNote(item, text) {
  const note = String(text ?? "").slice(0, NOTE_MAX);
  if (note === noteOf(getPhoneData(item))) return;
  if (item.isOwner) return item.update({ [`flags.${MODULE_ID}.phone.note`]: note });
  if (game.users.activeGM) game.socket.emit(SOCKET, { type: "playerNote", itemUuid: item.uuid, note, userId: game.user.id });
}

/** GM: a player writes the note of a device they hold but do not own (a terminal, a shared device). */
export async function onPlayerNote({ itemUuid, note, userId }) {
  if (!isActiveGM()) return;
  const item = fromUuidSync(itemUuid);
  if (!item || !hasNotes(getPhoneData(item)) || !senderHolds(item, userId)) return;
  await item.update({ [`flags.${MODULE_ID}.phone.note`]: String(note ?? "").slice(0, NOTE_MAX) });
}

Hooks.once("init", registerNotesSettings);
