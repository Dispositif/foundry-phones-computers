import { DialogV2, MODES, MODULE_ID } from "../constants.js";
import { allJammers, allRadios, allWalkies, isRadio, isWalkie, getPhoneData, iconOf, isFixed, isJammer, isNpcHeld, isSatellite, isSecure, modelLabel, modelOf, modeOf, phoneLabel, sharedUsers, unmarkPhone, unreadCount } from "../devices.js";
import { channelOf } from "../walkie.js";
import { editPhoneDialog, giveDialog } from "../dialogs.js";
import { esc, norm } from "../util.js";
import { t, tn } from "../i18n.js";
import { pinnable } from "./shared.js";

/**
 * Messages link of a device (Devices tab): a PC's device filters on that PC, an NPC's (or nobody's)
 * on its number. null when it has no thread the GM answers (or no filter fits: places, shared items).
 */
function messagesFilter(p, threads) {
  if (isFixed(p.phone) || !p.phone.number) return null;
  if (isNpcHeld(p)) return threads.some((th) => th.npcId === norm(p.phone.number)) ? { npc: norm(p.phone.number) } : null;
  return p.actor && threads.some((th) => th.item === p.item) ? { agent: p.actor.id } : null;
}

/** Devices tab: every device grouped by holder or place, its switches. */
export const actions = {
  devPub: async function (event, target) {
    const item = fromUuidSync(target.closest("[data-uuid]")?.dataset.uuid);
    const phone = item && getPhoneData(item);
    if (phone) await item.update({ [`flags.${MODULE_ID}.phone.pub`]: !phone.pub });
  },

  devPin: async function (event, target) {
    const item = fromUuidSync(target.closest("[data-uuid]")?.dataset.uuid);
    const phone = item && getPhoneData(item);
    if (phone) await item.update({ [`flags.${MODULE_ID}.phone.pin`]: !phone.pin });
  },

  editPhone: async function (event, target) { editPhoneDialog(await fromUuid(target.dataset.uuid)); },
  give: async function (event, target) { giveDialog(await fromUuid(target.dataset.uuid)); },
  unmarkPhone: async function (event, target) {
    // Removing the device deletes the item. "Keep the item" only removes the device function.
    const item = await fromUuid(target.dataset.uuid);
    const choice = await DialogV2.wait({
      classes: ["spt-dialog"],
      window: { title: t("Unmark.Title"), icon: "fas fa-trash" },
      content: `<p>${t("Unmark.Confirm", { name: esc(item.name) })}</p>`,
      buttons: [
        { action: "delete", label: t("Unmark.Delete"), icon: "fas fa-trash", default: true },
        { action: "keep", label: t("Unmark.Keep"), icon: "fas fa-box" },
        { action: "cancel", label: t("Cancel"), icon: "fas fa-xmark" }
      ],
      rejectClose: false
    });
    if (choice === "delete") await item.delete();
    else if (choice === "keep") await unmarkPhone(item);
  },

  toggleLock: async function (event, target) {
    const item = await fromUuid(target.dataset.uuid);
    await item.update({ [`flags.${MODULE_ID}.phone.locked`]: !getPhoneData(item)?.locked });
  },

  toggleCompromised: async function (event, target) {
    const item = await fromUuid(target.dataset.uuid);
    await item.update({ [`flags.${MODULE_ID}.phone.compromised`]: !getPhoneData(item)?.compromised });
  },

  cycleInbox: async function (event, target) {
    // Mailbox: available → locked → none → available.
    const item = await fromUuid(target.dataset.uuid);
    const next = { on: "locked", locked: "none", none: "on" }[target.dataset.inbox] ?? "on";
    await item.update({ [`flags.${MODULE_ID}.phone.inbox`]: next });
  },

  devFilter: function (event, target) { this._setState({ devFilter: target.dataset.filter }); }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /** Devices tab: every device grouped by holder or place, and the filter by kind of holder. */
  _devicesContext(phones, { npc: npcThreadsAll }) {
    const st = this._state;
    const countByNumber = phones.reduce((m, p) => m.set(norm(p.phone.number), (m.get(norm(p.phone.number)) ?? 0) + 1), new Map());
    // Devices grouped: by holder, then by place, then "held by nobody".
    const groups = new Map();
    const groupOf = (p) => {
      if (isFixed(p.phone)) {
        const scene = game.scenes.get(p.phone.sceneId);
        if (!scene) return { key: "s:none", cat: "noplace", order: 3, name: t("NoPlace"), img: null, icon: "fa-network-wired" };
        return { key: `s:${p.phone.sceneId}`, cat: "place", order: 2, name: scene.name, img: scene.thumb ?? null, icon: "fa-location-dot" };
      }
      if (p.actor) {
        const npc = isNpcHeld(p);
        return { key: `a:${p.actor.id}`, cat: npc ? "npc" : "pc", order: npc ? 1 : 0, name: p.actor.name, img: p.actor.img, icon: npc ? "fa-user-secret" : "fa-user" };
      }
      const shared = sharedUsers(p.item);
      if (shared.length) return { key: "shared", cat: "none", order: 4, name: t("Gm.Shared"), img: null, icon: "fa-users" };
      return { key: "none", cat: "none", order: 5, name: t("Gm.Nobody"), img: null, icon: "fa-ghost" };
    };
    // Jammers and walkie-talkies are listed with their carrier, never as recipients.
    const byLabel = (a, b) => phoneLabel(a).localeCompare(phoneLabel(b));
    const jammers = allJammers().sort(byLabel);
    const walkies = allWalkies().sort(byLabel);
    const radios = allRadios().sort(byLabel);
    for (const p of [...phones, ...walkies, ...radios, ...jammers]) {
      const g = groupOf(p);
      if (!groups.has(g.key)) groups.set(g.key, { ...g, devices: [] });
      const model = modelOf(p.phone);
      const mode = MODES[modeOf(p.phone)] ?? MODES.on;
      const fixed = isFixed(p.phone);
      const unread = unreadCount(p.phone);
      groups.get(g.key).devices.push({
        uuid: p.item.uuid,
        number: p.phone.number,
        label: p.phone.label,
        icon: iconOf(p.phone),
        modelLabel: modelLabel(p.phone),
        modeIcon: fixed || modeOf(p.phone) === "on" ? null : mode.icon,
        modeLabel: mode.label,
        fixed,
        locked: !!p.phone.locked,
        compromised: !!p.phone.compromised,
        secure: isSecure(p.phone),
        satellite: isSatellite(p.phone),
        noSignal: !fixed && !!p.phone.noSignal,
        cloned: countByNumber.get(norm(p.phone.number)) > 1,
        unread,
        unreadTitle: unread ? tn("Gm.UnreadByPlayer", unread) : "",
        // Pinned (an NPC's, a place's or nobody's device), public, and its threads in Messages.
        canPin: !!p.phone.number && pinnable(p),
        pin: !!p.phone.number && pinnable(p) && !!p.phone.pin,
        pub: !!p.phone.pub,
        filter: messagesFilter(p, npcThreadsAll),
        jammer: isJammer(p.phone),
        radio: isRadio(p.phone),
        noNumber: !!model.noNumber,
        channel: isWalkie(p.phone) ? String(channelOf(p.phone)).padStart(2, "0") : null,
        channelOn: isWalkie(p.phone) && modeOf(p.phone) !== "off",
        jamOn: isJammer(p.phone) && !!p.phone.jamming && !p.phone.jamFailed,
        jamFailed: isJammer(p.phone) && !!p.phone.jamming && !!p.phone.jamFailed
      });
    }
    const allGroups = [...groups.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    // Filter by holder: PCs, NPCs, places, no location, not held (back to "all" each time the panel opens).
    const cats = ["pc", "npc", "place", "noplace", "none"];
    const count = (c) => allGroups.filter((g) => g.cat === c).reduce((n, g) => n + g.devices.length, 0);
    if (st.devFilter !== "all" && !count(st.devFilter)) st.devFilter = "all";
    const devFilters = [
      { key: "all", label: t("Gm.DevCat_all"), n: allGroups.reduce((n, g) => n + g.devices.length, 0) },
      ...cats.map((c) => ({ key: c, label: t(`Gm.DevCat_${c}`), n: count(c) })).filter((f) => f.n)
    ].map((f) => ({ ...f, active: f.key === st.devFilter }));
    const sortedGroups = st.devFilter === "all" ? allGroups : allGroups.filter((g) => g.cat === st.devFilter);
    return { groups: sortedGroups, devFilters };
  }
};
