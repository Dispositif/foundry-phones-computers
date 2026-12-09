import { attFromDrop } from "../attachments.js";
import { isFixed, isNpcHeld, modelLabel } from "../devices.js";
import { t } from "../i18n.js";

/** Drop zone for an attachment. */
export function bindDrop(zone, onAtt) {
  if (!zone) return;
  zone.addEventListener("dragover", (ev) => {
    ev.preventDefault();
    zone.classList.add("spt-drag");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("spt-drag"));
  zone.addEventListener("drop", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    zone.classList.remove("spt-drag");
    const att = attFromDrop(ev);
    if (att) onAtt(att);
    else if (att !== false) ui.notifications.warn(t("Warn.DropHint"));
  });
}

/** Threads shown per page in the GM conversations. */
export const THREAD_PAGE = 30;

/** A device the GM can pin: installed in a place, or carried by no PC (an NPC's, or given to nobody). */
export function pinnable(p) {
  return isFixed(p.phone) || isNpcHeld(p);
}

/** Pinned devices, for the sender list and Messages: { number, name } ("Dr Kane · Smartphone", "Motel Starlite · Landline"). */
export function pinnedDevices(phones) {
  return phones
    .filter((p) => p.phone.pin && p.phone.number && pinnable(p))
    .map((p) => {
      const where = isFixed(p.phone) ? game.scenes.get(p.phone.sceneId)?.name : p.actor?.name;
      return { number: p.phone.number, name: `${where || p.phone.label} · ${where ? modelLabel(p.phone) : p.phone.number}` };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Agents: the players' characters, and any player-owned actor carrying a device. */
export function agentActors(phones) {
  const agents = new Map();
  for (const u of game.users) if (!u.isGM && u.character) agents.set(u.character.id, u.character);
  for (const p of phones) if (p.actor?.hasPlayerOwner) agents.set(p.actor.id, p.actor);
  return [...agents.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Syncs the icon placed before each <select data-icon-select>. */
export function bindIconSelects(root) {
  for (const select of root.querySelectorAll("select[data-icon-select]")) {
    const icon = select.parentElement.querySelector(":scope > i");
    const sync = () => {
      const opt = select.selectedOptions[0];
      if (icon && opt?.dataset.icon) icon.className = `fas ${opt.dataset.icon}`;
    };
    select.addEventListener("change", sync);
    sync();
  }
}
