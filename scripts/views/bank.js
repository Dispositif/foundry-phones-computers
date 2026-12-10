import { hasSignal } from "../devices.js";
import { t } from "../i18n.js";
import { WHY_MAX, accountActor, accountOf, bankName, bankUnread, formatMoney, hasBank, markBankSeen, parseAmount, payGm } from "../bank.js";
import { deviceNotice, esc } from "../util.js";
/* Player window: the bank app (balance, last moves, paying the GM). */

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

  /** Paying needs the network and a GM to keep the books; the balance always shows. */
  _bankOnline(p) {
    return hasSignal(p.phone) && !!game.users.activeGM;
  },

  _renderBank(p) {
    const actor = accountActor(p);
    const top = `<header class="spt-phone-top conv">
        <a data-action="${this._state.bank ? "bankCancel" : "openMenu"}" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
        <strong>${esc(bankName())}</strong><span></span>
      </header>`;
    if (!actor) return `${top}<p class="spt-phone-empty">${t("Bank.NoAccount")}</p>`;
    if (!this.gm) markBankSeen(actor);
    const acc = accountOf(actor);
    const st = this._state.bank;
    if (st && !this.gm) return `${top}${this._bankForm(p, acc, st)}`;
    const online = this._bankOnline(p);
    const pay = this.gm
      ? ""
      : online
      ? `<div class="spt-phone-row"><button type="button" data-action="bankPay"><i class="fas fa-paper-plane"></i> ${t("Bank.Pay")}</button></div>`
      : `<p class="spt-bank-off"><i class="fas fa-signal"></i> ${t("Bank.Offline")}</p>`;
    const rows = acc.log
      .slice(0, HISTORY)
      .map((e) => `<li><span class="spt-bank-why">${esc(e.why || t(e.a > 0 ? "Bank.In" : "Bank.Out"))}</span><span class="spt-bank-amt ${e.a > 0 ? "in" : "out"}">${esc(formatMoney(e.a, { sign: true }))}</span></li>`)
      .join("");
    return `${top}<div class="spt-bank">
        <div class="spt-bank-card">
          <small>${t("Bank.Balance")} · ${esc(actor.name)}</small>
          <div class="spt-bank-balance">${esc(formatMoney(acc.balance))}</div>
        </div>
        ${pay}
        <p class="spt-bank-sub">${t("Bank.History")}</p>
        ${rows ? `<ul class="spt-bank-log">${rows}</ul>` : `<p class="spt-phone-empty">${t("Bank.Empty")}</p>`}
      </div>`;
  },

  /** Paying: the amount and its reason; the Pay key pays at once. */
  _bankForm(p, acc, st) {
    if (st.busy) return `<div class="spt-new spt-bank-form"><p class="spt-phone-empty"><i class="fas fa-spinner fa-spin"></i></p></div>`;
    return `<div class="spt-new spt-bank-form">
        <p class="spt-bank-avail">${t("Bank.Balance")} · ${esc(formatMoney(acc.balance))}</p>
        <label>${t("Bank.Amount")}<input type="text" inputmode="numeric" name="bankAmount" value="${esc(st.amount ?? "")}" autocomplete="off"></label>
        <label>${t("Bank.Why")}<input type="text" name="bankWhy" maxlength="${WHY_MAX}" value="${esc(st.why ?? "")}" placeholder="${t("Bank.WhyHint")}" autocomplete="off"></label>
        ${st.err ? `<p class="spt-bank-err"><i class="fas fa-triangle-exclamation"></i> ${st.err}</p>` : ""}
        <div class="spt-phone-row">
          <button type="button" data-action="bankCancel">${t("Cancel")}</button>
          <button type="button" data-action="bankNext">${t("Bank.Pay")}</button>
        </div>
      </div>`;
  },

  _bindBank(el) {
    const amount = el.querySelector("input[name=bankAmount]");
    if (!amount) return;
    if (!this._state.bank?.err) amount.focus();
    // Enter: next step.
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
  bankPay: function () {
    this._state.bank = {};
    this._rerender();
  },
  bankCancel: function () {
    this._state.bank = null;
    this._rerender();
  },
  bankNext: async function () {
    const p = this._current();
    const el = this.element;
    if (!p || !el || this._state.bank?.busy) return;
    const raw = el.querySelector("input[name=bankAmount]")?.value ?? "";
    const why = (el.querySelector("input[name=bankWhy]")?.value ?? "").trim().slice(0, WHY_MAX);
    const amount = parseAmount(raw);
    const balance = accountOf(accountActor(p)).balance;
    const err = !(amount > 0) ? t("Bank.BadAmount") : amount > balance ? t("Bank.NoFunds") : !this._bankOnline(p) ? t("Bank.Offline") : null;
    if (err) {
      this._state.bank = { amount: raw, why, err };
      return this._rerender();
    }
    this._state.bank = { amount, why, busy: true };
    this._rerender();
    const res = await payGm(p, amount, why);
    if (res?.ok) {
      this._state.bank = null;
      deviceNotice(t("Bank.PaidOk", { amount: formatMoney(amount) }), { icon: "fa-building-columns" });
    } else this._state.bank = { amount, why, err: t(res?.error === "funds" ? "Bank.NoFunds" : "Bank.Failed") };
    this._rerender();
  }
};
