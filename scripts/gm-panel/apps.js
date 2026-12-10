import { MODULE_ID } from "../constants.js";
import { t } from "../i18n.js";
import { accountOf, bankConfig, defaultCurrency, formatMoney, gmTeamTransfer, gmTransfer, parseAmount, setBankConfig, sheetMoneyDef, teamAccount, teamName } from "../bank.js";
import { isPublished, newArticleDialog, newsConfig, newsJournal, newsPages, setNewsConfig, setPublished } from "../newsfeed.js";

/** Apps tab: the news app and the Notes app. */
export const actions = {
  // Apps tab: news.
  newsPublish: async function (event, target) {
    const page = newsJournal()?.pages.get(target.closest("[data-page]")?.dataset.page);
    if (page) await setPublished(page, target.dataset.state === "on");
  },

  newsNew: function () { newArticleDialog(); },

  // Apps tab: bank. The amount may be negative (money taken); the reason shows in the player's history.
  bankSend: async function (event, target) {
    const row = target.closest("[data-actor], [data-team]");
    const amount = parseAmount(row?.querySelector("[name=bankAmt]")?.value);
    if (!row || !amount) return;
    const why = row.querySelector("[name=bankWhy]")?.value ?? "";
    // The team fund's row has no actor.
    if (row.dataset.team) return gmTeamTransfer(amount, why);
    const actor = game.actors.get(row.dataset.actor);
    if (actor) await gmTransfer(actor, amount, why);
  },
  newsOpenJournal: function () { newsJournal()?.sheet?.render(true); },
  newsOpenPage: function (event, target) {
    const id = target.closest("[data-page]")?.dataset.page;
    newsJournal()?.sheet?.render(true, { pageId: id });
  }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /** Apps tab: the bank (switch, name, currency, starting balance, the player characters' accounts). */
  _bankContext() {
    const cfg = bankConfig();
    const accounts = game.actors
      .filter((a) => a.hasPlayerOwner || a.getFlag(MODULE_ID, "bank"))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => ({ id: a.id, name: a.name, img: a.img, balance: formatMoney(accountOf(a).balance) }));
    return {
      on: !!cfg.on,
      name: cfg.name ?? "",
      defaultName: t("Bank.DefaultName"),
      currency: cfg.currency ?? "",
      defaultCurrency: defaultCurrency(),
      start: cfg.start ?? "",
      // The game system's money field, when the module knows it.
      sheetAvailable: !!sheetMoneyDef(),
      sheet: !!cfg.sheet && !!sheetMoneyDef(),
      team: !!cfg.team,
      teamName: cfg.teamName ?? "",
      defaultTeamName: t("Bank.TeamDefault"),
      teamRow: cfg.team ? { name: teamName(), balance: formatMoney(teamAccount().balance) } : null,
      accounts
    };
  },

  /** Apps tab: the news app (its journal, the media name, the articles published or not). */
  _appsContext() {
    const cfg = newsConfig();
    const journal = newsJournal();
    const journals = [...game.journal.contents].sort((a, b) => a.name.localeCompare(b.name)).map((j) => ({ id: j.id, name: j.name, selected: j.id === journal?.id }));
    const pages = newsPages(journal).map((pg) => ({ id: pg.id, name: pg.name, published: isPublished(pg) }));
    return {
      journals,
      hasJournal: !!journal,
      name: cfg.name ?? "",
      defaultName: t("NewsApp.DefaultName"),
      pages,
      published: pages.filter((p) => p.published).length,
      bank: this._bankContext()
    };
  },

  /** Apps tab: the news journal and the media name save on change. */
  _bindApps() {
    this.element.querySelector("select[name=newsJournal]")?.addEventListener("change", (ev) => setNewsConfig({ journalId: ev.target.value }));
    this.element.querySelector("input[name=newsName]")?.addEventListener("change", (ev) => setNewsConfig({ name: ev.target.value.trim() }));
    const el = this.element;
    el.querySelector("input[name=bankOn]")?.addEventListener("change", (ev) => setBankConfig({ on: ev.target.checked }));
    el.querySelector("input[name=bankName]")?.addEventListener("change", (ev) => setBankConfig({ name: ev.target.value.trim() }));
    el.querySelector("input[name=bankCurrency]")?.addEventListener("change", (ev) => setBankConfig({ currency: ev.target.value.trim() }));
    el.querySelector("input[name=bankTeam]")?.addEventListener("change", (ev) => setBankConfig({ team: ev.target.checked }));
    el.querySelector("input[name=bankTeamName]")?.addEventListener("change", (ev) => setBankConfig({ teamName: ev.target.value.trim() }));
    el.querySelector("input[name=bankSheet]")?.addEventListener("change", (ev) => setBankConfig({ sheet: ev.target.checked }));
    el.querySelector("input[name=bankStart]")?.addEventListener("change", (ev) => setBankConfig({ start: Math.max(0, parseAmount(ev.target.value) ?? 0) }));
    // Enter in an account's fields sends.
    for (const input of el.querySelectorAll(".spt-bank-row input")) {
      input.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        ev.target.closest("[data-actor], [data-team]")?.querySelector("[data-action=bankSend]")?.click();
      });
    }
  }
};
