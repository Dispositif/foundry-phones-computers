import { filesOverview, previewEntry, previewFile, setFileStates } from "../files.js";
import { iconOf, isComputer, isFixed, sharedUsers } from "../devices.js";
import { norm } from "../util.js";
import { t } from "../i18n.js";

/** Files tab search: hides non-matching rows (and groups left empty) without re-rendering. */
function filterFiles(root, query) {
  const q = norm(query);
  for (const g of root.querySelectorAll(".spt-fx-group")) {
    let any = false;
    for (const row of g.querySelectorAll("[data-file]")) {
      const match = !q || norm(row.dataset.search).includes(q);
      row.style.display = match ? "" : "none";
      any ||= match;
    }
    g.style.display = any || !q ? "" : "none";
  }
}

/** Files tab: every computer file, by device or by source journal. */
export const actions = {
  filesView: function (event, target) { this._setState({ filesView: target.dataset.view }); },
  filesFilter: function (event, target) { this._setState({ filesFilter: target.dataset.filter }); },
  fileState: function (event, target) {
    const row = target.closest("[data-file]");
    setFileStates([{ uuid: row.dataset.uuid, id: row.dataset.file }], target.dataset.state);
  },

  groupState: function (event, target) {
    setFileStates(JSON.parse(target.closest("[data-refs]").dataset.refs), target.dataset.state);
  },

  previewFile: function (event, target) {
    const row = target.closest("[data-file]");
    if (row.dataset.mail) previewEntry(row.dataset.uuid, row.dataset.file);
    else previewFile(row.dataset.uuid, row.dataset.file);
  }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /** Files tab: every computer file, by device or by source journal. */
  _filesContext(phones) {
    const where = (p) => {
      if (isFixed(p.phone)) return game.scenes.get(p.phone.sceneId)?.name ?? t("NoPlace");
      if (p.actor) return t("Files.CarriedBy", { name: p.actor.name });
      const n = sharedUsers(p.item).length;
      return n ? t("Files.SharedWith", { n }) : t("Gm.Nobody");
    };
    const computers = phones
      .filter((p) => isComputer(p.phone))
      .map((p) => ({ item: p.item, phone: p.phone, label: p.phone.label || p.item.name, icon: iconOf(p.phone), img: p.actor?.img ?? null, where: where(p) }));
    const { view, filter } = { view: this._state.filesView, filter: this._state.filesFilter };
    const { groups, counts } = filesOverview(computers, { view, filter });
    const filters = [
      { key: "all", label: t("Files.All"), icon: null },
      { key: "visible", label: t("Files.State_visible"), icon: "fa-eye" },
      { key: "locked", label: t("Files.State_locked"), icon: "fa-lock" },
      { key: "hidden", label: t("Files.State_hidden"), icon: "fa-eye-slash" }
    ].map((f) => ({ ...f, n: counts[f.key], active: f.key === filter }));
    return { groups, filters, view, query: this._state.filesQuery, hasComputers: computers.length > 0, noFiles: !counts.all };
  },

  /** Files tab: search. */
  _bindFiles() {
    const search = this.element.querySelector("[name=filesQuery]");
    if (search) {
      search.addEventListener("input", () => filterFiles(this.element, search.value));
      filterFiles(this.element, search.value);
    }
  }
};
