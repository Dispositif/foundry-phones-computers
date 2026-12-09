import { DialogV2 } from "../constants.js";
import { deleteNpc, directoryRows, findNpc, freeNpcNumber, getLog, holderName, isUnknownNumber, keyFor, nameUnknown, npcDirectory, npcId, npcLabel, patchNpc, publicName, saveNpc } from "../devices.js";
import { directoryDialog } from "../dialogs.js";
import { esc, norm } from "../util.js";
import { t, tn } from "../i18n.js";
import { OPERATORS, SAT_OPERATORS } from "../names.js";

/** Numbers agents reached that nobody knows (no directory entry, contact or device), most recent first. */
export function unknownNumbers(phones) {
  // The network operators (welcome message sender) are known to everyone.
  const operators = new Set([...Object.values(OPERATORS).flat(), ...Object.values(SAT_OPERATORS)].map(norm));
  const found = new Map();
  for (const p of phones) {
    for (const e of getLog(p.phone)) {
      if (e.dir !== "out" || e.pj || e.prep || !["sms", "call"].includes(e.kind)) continue;
      const key = keyFor(p.phone, e.with);
      if (!isUnknownNumber(p.phone, key) || operators.has(norm(key))) continue;
      const k = norm(key);
      if (!found.has(k)) found.set(k, { key, who: new Set(), sms: 0, calls: 0, t: 0 });
      const u = found.get(k);
      u.who.add(holderName(p.item, p.phone));
      u[e.kind === "sms" ? "sms" : "calls"]++;
      u.t = Math.max(u.t, e.t ?? 0);
    }
  }
  return [...found.values()].sort((a, b) => b.t - a.t);
}

/** Holder names for the Directory tab: a place gets the location icon instead of the 📍 emoji (safe HTML). */
function whoHtml(names) {
  const html = [...names].map((n) => (n.startsWith("📍") ? `<i class="fas fa-location-dot"></i> ${esc(n.replace(/^📍\s*/u, ""))}` : esc(n))).join(", ");
  return html ? new Handlebars.SafeString(html) : "";
}

/** Directory entry -> agents who exchanged with it (messages or calls, either way). */
function npcUsage(phones) {
  const usage = new Map();
  for (const p of phones) {
    const who = holderName(p.item, p.phone);
    for (const e of getLog(p.phone)) {
      if (e.prep || e.pj || !["sms", "call"].includes(e.kind)) continue;
      const npc = findNpc(keyFor(p.phone, e.with), { all: true });
      if (!npc) continue;
      if (!usage.has(npc.line)) usage.set(npc.line, new Set());
      usage.get(npc.line).add(who);
    }
  }
  return usage;
}

/** Directory tab: NPC lines, numbers to identify, quick add and inline edit. */
export const actions = {
  nameNumber: async function (event, target) {
    const box = target.closest("[data-unknown]");
    const name = box.querySelector("[data-unknown-name]")?.value ?? "";
    if (!name.trim()) return box.querySelector("[data-unknown-name]")?.focus();
    await nameUnknown(box.dataset.unknown, name);
  },

  offNumber: async function (event, target) { await nameUnknown(target.closest("[data-unknown]").dataset.unknown, "", { off: true }); },
  dirAdd: function () { this._dirAdd(); },
  dirPin: async function (event, target) { const e = this._dirEntry(target); if (e) await patchNpc(e.line, { pin: !e.pin }); },
  dirPub: async function (event, target) { const e = this._dirEntry(target); if (e) await patchNpc(e.line, { pub: !e.pub }); },
  dirOff: async function (event, target) { const e = this._dirEntry(target); if (e) await patchNpc(e.line, { off: !e.off }); },
  dirEdit: function (event, target) { this._setState({ dirEdit: Number(target.closest("[data-line]").dataset.line) }); },
  dirCancel: function () { this._setState({ dirEdit: null }); },
  dirSave: function () { this._dirSave(); },
  dirDelete: async function (event, target) {
    const e = this._dirEntry(target);
    if (!e) return;
    const ok = await DialogV2.confirm({ classes: ["spt-dialog"], window: { title: t("Directory.Title"), icon: "fas fa-trash" }, content: `<p>${t("Directory.DeleteConfirm", { name: esc(npcLabel(e)) })}</p>`, rejectClose: false });
    if (ok) await deleteNpc(e.line);
  },

  directory: function () { directoryDialog(); }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /**
   * Directory tab: quick add, numbers to identify, then three sections: the devices (agents and places,
   * read from the items), the NPCs (directory lines, section titles kept) and the numbers out of service.
   */
  _directoryContext(phones) {
    const usage = npcUsage(phones);
    const edit = this._state.dirEdit;
    const all = directoryRows().map((r) => {
      if (r.title !== undefined) return { title: r.title, line: r.line };
      const who = whoHtml(usage.get(r.line) ?? []);
      return { ...r, label: npcLabel(r), unnamed: !r.name, editing: r.line === edit, who, npcId: npcId(r), search: `${r.name} ${r.number}`.toLowerCase() };
    });
    // A section title is kept only if an active NPC follows it.
    const rows = all.filter((r, i) => {
      if (r.title === undefined) return !r.off || r.editing;
      for (const n of all.slice(i + 1)) {
        if (n.title !== undefined) return false;
        if (!n.off || n.editing) return true;
      }
      return false;
    });
    const off = all.filter((r) => r.title === undefined && r.off && !r.editing);
    // Devices are managed in the Devices tab: here only to point a search there ("555-1234 is a device").
    const devices = phones
      .filter((p) => p.phone.number)
      .map((p) => {
        const name = publicName(p) || p.phone.label || "";
        return { number: p.phone.number, name, search: `${name} ${p.phone.number}`.toLowerCase() };
      });
    const unknown = unknownNumbers(phones).map((u) => ({
      key: u.key,
      who: whoHtml(u.who),
      count: [u.sms ? tn("Directory.Messages", u.sms) : "", u.calls ? tn("Directory.Calls", u.calls) : ""].filter(Boolean).join(" · ")
    }));
    return { rows, off, offOpen: this._state.dirOffOpen, devices, unknown, name: this._state.dirName, search: this._state.dirSearch, pin: this._state.dirPinNew, pub: this._state.dirPubNew };
  },

  /** Directory search: hides the rows that do not match (name or number), and the empty section titles. */
  _dirFilter(query) {
    this._state.dirSearch = query;
    const q = query.trim().toLowerCase();
    const root = this.element.querySelector(".spt-gm-directory");
    if (!root) return;
    for (const row of root.querySelectorAll("[data-search]")) row.hidden = !!q && !row.dataset.search.includes(q);
    for (const title of root.querySelectorAll(".spt-dir-section")) title.hidden = !!q;
    // A device found by the search: only a pointer to the Devices tab, shown while searching.
    for (const row of root.querySelectorAll("[data-device-hit]")) row.hidden = !q || !row.dataset.deviceHit.includes(q);
    // Out of service, folded: opened when the search finds a line there.
    const off = root.querySelector(".spt-dir-off");
    if (off && q && off.querySelector("[data-search]:not([hidden])")) off.open = true;
  },

  _dirEntry(target) {
    const line = Number(target.closest("[data-line]")?.dataset.line);
    return npcDirectory().find((e) => e.line === line) ?? null;
  },

  /** Quick add: an empty number gets a free one. */
  async _dirAdd() {
    this._readForm();
    const st = this._state;
    const name = st.dirName.trim();
    if (!name) return this.element.querySelector("[name=dirName]")?.focus();
    // The number is generated: the GM can change it afterwards (click on the name).
    const number = freeNpcNumber();
    const ok = await saveNpc({ name, number, pin: st.dirPinNew, pub: st.dirPubNew });
    if (!ok) return;
    Object.assign(st, { dirName: "", dirPinNew: false, dirPubNew: false });
    this._skipRead = true;
    await this.render();
    this.element.querySelector("[name=dirName]")?.focus();
  },

  async _dirSave() {
    const row = this.element.querySelector("[data-line].editing");
    const e = row && npcDirectory().find((x) => x.line === Number(row.dataset.line));
    if (!e) return this._setState({ dirEdit: null });
    const name = row.querySelector("[name=dirEditName]")?.value ?? e.name;
    const number = row.querySelector("[name=dirEditNumber]")?.value ?? e.number;
    if (await saveNpc({ ...e, name, number }, e.line)) this._setState({ dirEdit: null });
  },

  /** Directory tab: search, Enter and Escape keys. */
  _bindDirectory() {
    // Directory: Enter adds (quick add), saves (inline edit) or names an unknown number.
    // Directory search: filters the rows in place, no re-render.
    this.element.querySelector(".spt-dir-off")?.addEventListener("toggle", (ev) => (this._state.dirOffOpen = ev.target.open));
    const dirSearch = this.element.querySelector("[name=dirSearch]");
    if (dirSearch) {
      dirSearch.addEventListener("input", () => this._dirFilter(dirSearch.value));
      this._dirFilter(dirSearch.value);
    }
    for (const input of this.element.querySelectorAll("[name=dirName]")) {
      input.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        this._dirAdd();
      });
    }
    for (const input of this.element.querySelectorAll("[name=dirEditName], [name=dirEditNumber]")) {
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") return ev.preventDefault(), this._setState({ dirEdit: null });
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        this._dirSave();
      });
    }
    for (const input of this.element.querySelectorAll("[data-unknown-name]")) {
      input.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        if (input.value.trim()) nameUnknown(input.closest("[data-unknown]").dataset.unknown, input.value);
      });
    }
  }
};
