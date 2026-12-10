import { hasSignal } from "../devices.js";
import { t } from "../i18n.js";
import { WHY_MAX, accountActor, accountOf, bankName, bankRequest, bankUnread, formatMoney, hasBank, markBankSeen, parseAmount, teamAccount, teamName, teamOn } from "../bank.js";
import { deviceNotice, esc } from "../util.js";
/* Player window: the bank app (balance, last moves, paying the GM, the team fund). */

const HISTORY = 8;

/** Methods of the player window (PlayerPhone), mixed into its prototype: `this` is the window. */
export const bankViews = {
  /** Money received and not seen yet (badge of the app's menu entry). */
  _bankCount(p = this._current()) {
    return p && hasBank(p.phone) ? bankUnread(accountActor(p)) : 0;
  },

  _bankBadge(p) {
    const n = this._bankCount(p);
    return n ? ` <span class="spt-badge">${n}</span>` : "";
  },

  /** The bank is reached through the network, with a GM to keep the books: offline, the app shows nothing. */
  _bankOnline(p) {
    return hasSignal(p.phone) && !!game.users.activeGM;
  },

  /** The team fund's tab is shown (only while the GM keeps the fund on). */
  _bankTeam() {
    if (!teamOn()) this._state.bankTab = null;
    return this._state.bankTab === "team";
  },

  _renderBank(p) {
    const actor = accountActor(p);
    const top = `<header class="spt-phone-top conv">
        <a data-action="${this._state.bank ? "bankCancel" : "openMenu"}" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
        <strong>${esc(bankName())}</strong><span></span>
      </header>`;
    if (!actor) return `${top}<p class="spt-phone-empty">${t("Bank.NoAccount")}</p>`;
    if (!this.gm && !this._bankOnline(p)) {
      this._state.bank = null;
      return `${top}<div class="spt-bank spt-bank-off"><i class="fas fa-signal"></i><p>${t("Bank.Offline")}</p></div>`;
    }
    if (!this.gm) markBankSeen(actor);
    const team = this._bankTeam();
    const acc = team ? teamAccount() : accountOf(actor);
    const st = this._state.bank;
    if (st && !this.gm) return `${top}${this._bankForm(p, actor, st)}`;
    const tabs = teamOn()
      ? `<nav class="spt-bank-tabs" role="tablist">
          <a class="${team ? "" : "active"}" data-action="bankTab" data-tab="me" role="tab">${t("Bank.Personal")}</a>
          <a class="${team ? "active" : ""}" data-action="bankTab" data-tab="team" role="tab">${esc(teamName())}</a>
        </nav>`
      : "";
    const btn = (op, icon, label) => `<button type="button" data-action="bankForm" data-op="${op}"><i class="fas ${icon}"></i> ${label}</button>`;
    const keys = this.gm ? "" : `<div class="spt-phone-row">${btn("pay", "fa-paper-plane", t("Bank.Pay"))}${team ? btn("deposit", "fa-piggy-bank", t("Bank.Deposit")) : ""}</div>`;
    const label = (e) => {
      const why = e.why || (team && e.a > 0 && e.who ? t("Bank.Deposit") : t(e.a > 0 ? "Bank.In" : "Bank.Out"));
      return team && e.who ? `${e.who} · ${why}` : why;
    };
    const rows = acc.log
      .slice(0, HISTORY)
      .map((e) => `<li><span class="spt-bank-why">${esc(label(e))}</span><span class="spt-bank-amt ${e.a > 0 ? "in" : "out"}">${esc(formatMoney(e.a, { sign: true }))}</span></li>`)
      .join("");
    return `${top}${tabs}<div class="spt-bank">
        <div class="spt-bank-card">
          <small>${t("Bank.Balance")} · ${esc(team ? teamName() : actor.name)}</small>
          <div class="spt-bank-balance">${esc(formatMoney(acc.balance))}</div>
        </div>
        ${keys}
        <p class="spt-bank-sub">${t("Bank.History")}</p>
        ${rows ? `<ul class="spt-bank-log">${rows}</ul>` : `<p class="spt-phone-empty">${t("Bank.Empty")}</p>`}
      </div>`;
  },

  /** Paying (amount and reason) or depositing in the team fund (amount): the key acts at once. */
  _bankForm(p, actor, st) {
    if (st.busy) return `<div class="spt-new spt-bank-form"><p class="spt-phone-empty"><i class="fas fa-spinner fa-spin"></i></p></div>`;
    const deposit = st.op === "deposit";
    // A deposit comes from the character's account; a payment from the tab shown.
    const from = deposit || !st.team ? accountOf(actor).balance : teamAccount().balance;
    const fromName = deposit || !st.team ? actor.name : teamName();
    const why = deposit ? "" : `<label>${t("Bank.Why")}<input type="text" name="bankWhy" maxlength="${WHY_MAX}" value="${esc(st.why ?? "")}" placeholder="${t("Bank.WhyHint")}" autocomplete="off"></label>`;
    return `<div class="spt-new spt-bank-form">
        <p class="spt-bank-avail">${t("Bank.Balance")} · ${esc(fromName)} · ${esc(formatMoney(from))}</p>
        <label>${t("Bank.Amount")}<input type="text" inputmode="numeric" name="bankAmount" value="${esc(st.amount ?? "")}" autocomplete="off"></label>
        ${why}
        ${st.err ? `<p class="spt-bank-err"><i class="fas fa-triangle-exclamation"></i> ${st.err}</p>` : ""}
        <div class="spt-phone-row">
          <button type="button" data-action="bankCancel">${t("Cancel")}</button>
          <button type="button" data-action="bankNext">${deposit ? t("Bank.Deposit") : t("Bank.Pay")}</button>
        </div>
      </div>`;
  },

  _bindBank(el) {
    const amount = el.querySelector("input[name=bankAmount]");
    if (!amount) return;
    if (!this._state.bank?.err) amount.focus();
    // Enter: pays (or deposits).
    for (const input of el.querySelectorAll(".spt-bank-form input")) {
      input.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        ev.stopPropagation();
        bankActions.bankNext.call(this);
      });
    }
  }
};

/** Actions of the player window for the bank app (merged into PlayerPhone.DEFAULT_OPTIONS.actions). */
export const bankActions = {
  bankApp: function () {
    this._state.bank = null;
    this._go("bank");
  },
  bankTab: function (event, target) {
    this._state.bankTab = target.dataset.tab === "team" ? "team" : null;
    this._state.bank = null;
    this._rerender();
  },
  bankForm: function (event, target) {
    this._state.bank = { op: target.dataset.op === "deposit" ? "deposit" : "pay", team: this._bankTeam() };
    this._rerender();
  },
  bankCancel: function () {
    this._state.bank = null;
    this._rerender();
  },
  bankNext: async function () {
    const p = this._current();
    const el = this.element;
    const st = this._state.bank;
    if (!p || !el || !st || st.busy) return;
    const actor = accountActor(p);
    const op = st.op ?? "pay";
    const team = op === "pay" && !!st.team;
    const raw = el.querySelector("input[name=bankAmount]")?.value ?? "";
    const why = (el.querySelector("input[name=bankWhy]")?.value ?? "").trim().slice(0, WHY_MAX);
    const amount = parseAmount(raw);
    const balance = team ? teamAccount().balance : accountOf(actor).balance;
    const err = !(amount > 0) ? t("Bank.BadAmount") : amount > balance ? t("Bank.NoFunds") : !this._bankOnline(p) ? t("Bank.Offline") : null;
    if (err) {
      this._state.bank = { ...st, amount: raw, why, err };
      return this._rerender();
    }
    this._state.bank = { ...st, amount, why, err: null, busy: true };
    this._rerender();
    const res = await bankRequest(p, { op, amount, why, team });
    if (res?.ok) {
      this._state.bank = null;
      deviceNotice(t(op === "deposit" ? "Bank.Deposited" : "Bank.PaidOk", { amount: formatMoney(amount) }), { icon: "fa-building-columns" });
    } else this._state.bank = { ...st, amount, why, busy: false, err: t(res?.error === "funds" ? "Bank.NoFunds" : "Bank.Failed") };
    this._rerender();
  }
};
