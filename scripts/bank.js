import { DialogV2, MODULE_ID } from "./constants.js";
import { getPhoneData, hasSignal } from "./devices.js";
import { askGm, sendContent } from "./files.js";
import { senderHolds } from "./gm-actions.js";
import { t } from "./i18n.js";
import { universeKey } from "./universes.js";
import { deviceNotice, esc, isActiveGM, rerenderAll } from "./util.js";
/* -------------------------------------------- */
/*  Bank app (smartphone, pad, pebble, Neural HUD) */
/* -------------------------------------------- */
// One account per character (the actor carrying the device): a player who changes character
// leaves the money behind. The GM's client keeps the books (actor flag "bank"); players only ask.
// Payments always go to the GM, who sees each one in a small window (with a Refund button).

const BANK_MODELS = ["smartphone", "pad", "pebble", "neural"];
const LOG_MAX = 20;
export const WHY_MAX = 80;
const AMOUNT_MAX = 1e12;
// Default currency by universe (the GM can type another one).
const CURRENCY = { cyberpunk: "¤", spaceopera: "Cr" };

/*
 * The money field of the character sheet, by game system id (Data model path). The GM may choose
 * to use it as the balance: the sheet and the app then show the same amount.
 * text: a text field on the sheet; ledger: Cyberpunk RED records the move in the sheet's own ledger.
 */
const SHEET_MONEY = {
  CoC7: { path: "system.monetary.cash", text: true, derived: "cash" },
  worldofdarkness: { path: "system.money.bank" },
  "blade-runner": { path: "system.metaCurrencies.chinyen" },
  "cyberpunk-red-core": { path: "system.wealth.value", ledger: "wealth" },
  starwarsffg: { path: "system.stats.credits.value" },
  sw5e: { path: "system.currency.gc" },
  alienrpg: { path: "system.general.cash.value", text: true }
};

export function registerBankSettings() {
  // { on, name, currency, start, sheet }: the app switched on, its name, the currency, the starting balance,
  // and whether the balance is the character sheet's money field.
  game.settings.register(MODULE_ID, "bank", { scope: "world", config: false, type: Object, default: {}, onChange: () => rerenderAll() });
  // { balance, seq, log }: the team fund, shared by every player character (GM writes).
  game.settings.register(MODULE_ID, "bankTeam", { scope: "world", config: false, type: Object, default: {}, onChange: () => rerenderAll() });
}

export function bankConfig() {
  return game.settings.get(MODULE_ID, "bank") ?? {};
}

export function setBankConfig(patch) {
  return game.settings.set(MODULE_ID, "bank", { ...bankConfig(), ...patch });
}

/** The app exists once the GM switches it on, outside the Vintage universe. */
export function bankEnabled() {
  return !!bankConfig().on && universeKey() !== "retro";
}

/** The device has the bank app. */
export function hasBank(phone) {
  return bankEnabled() && BANK_MODELS.includes(phone?.model);
}

/** Name of the app: the GM's, else "Bank" ("Credits" in sci-fi). */
export function bankName() {
  return bankConfig().name?.trim() || t("Bank.DefaultName");
}

export function defaultCurrency() {
  return CURRENCY[universeKey()] ?? "$";
}

export function currency() {
  return bankConfig().currency?.trim() || defaultCurrency();
}

/** The game system's money field, when the module knows one. */
export function sheetMoneyDef(systemId = globalThis.game?.system?.id) {
  return SHEET_MONEY[systemId] ?? null;
}

/** The balance is the sheet's money field (the GM's choice, on a known system). */
export function sheetMoneyOn() {
  return !!bankConfig().sheet && !!sheetMoneyDef();
}

/** A number read from a sheet field: a number, or a text such as "$1,500" or "1 500 €". */
export function moneyNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw) : null;
  const s = String(raw ?? "").replace(/[^\d.,-]/g, "").replace(/,/g, "");
  if (!/\d/.test(s)) return null;
  const n = Math.round(Number.parseFloat(s));
  return Number.isFinite(n) ? n : null;
}

/** The sheet's money (Call of Cthulhu: the cash typed on the sheet, else the one its Credit Rating gives). */
function sheetBalance(actor, def = sheetMoneyDef()) {
  const raw = foundry.utils.getProperty(actor, def.path);
  let n = moneyNumber(raw);
  if (n === null && def.derived) n = moneyNumber(actor.system?.formattedMonetaryValue?.(def.derived));
  return n ?? 0;
}

export function startBalance() {
  return Math.max(0, parseAmount(bankConfig().start) ?? 0);
}

/** Whole amounts only; spaces and a decimal comma are accepted ("5 000", "12,5" → 13). Null when not a number. */
export function parseAmount(value) {
  const s = String(value ?? "").replace(/[\s  ]/g, "").replace(",", ".");
  if (!s) return null;
  const n = Math.round(Number(s));
  return Number.isFinite(n) && Math.abs(n) <= AMOUNT_MAX ? n : null;
}

/** "5 000 $" (the currency always after the amount); sign: "+500 $" / "−120 $". */
export function formatMoney(n, { sign = false } = {}) {
  const lang = globalThis.game?.i18n?.lang || "en";
  const abs = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(Math.abs(n));
  const s = n < 0 ? "−" : sign && n > 0 ? "+" : "";
  return `${s}${abs} ${currency()}`;
}

/** Whose account a device opens: the character carrying it, else (a shared world device) the player's own character. */
export function accountActor(p) {
  if (p?.actor) return p.actor;
  if (p?.item?.parent instanceof Actor) return p.item.parent;
  return game.user.isGM ? null : game.user.character ?? null;
}

/** { balance, seq, log }: an account never touched starts with the starting balance. log: newest first. */
export function accountOf(actor) {
  const a = actor?.getFlag(MODULE_ID, "bank");
  const balance = actor && sheetMoneyOn() ? sheetBalance(actor) : a?.balance ?? startBalance();
  return { balance, seq: a?.seq ?? 0, log: a?.log ?? [] };
}

/** Money received the player has not seen yet (badge of the app). */
export function bankUnread(actor) {
  if (!actor || game.user.isGM) return 0;
  const seen = actor.getFlag(MODULE_ID, "bankSeen") ?? 0;
  return accountOf(actor).log.filter((e) => e.k > seen && e.a > 0).length;
}

export function markBankSeen(actor) {
  if (!actor?.isOwner || game.user.isGM || !bankUnread(actor)) return;
  return actor.setFlag(MODULE_ID, "bankSeen", accountOf(actor).seq);
}

/** The account after a move: null when it would go below zero (no overdraft). */
export function applyMove(acc, amount, why = "") {
  const balance = acc.balance + amount;
  if (!amount || balance < 0) return null;
  const k = acc.seq + 1;
  return { balance, seq: k, log: [{ k, a: amount, why: String(why ?? "").trim().slice(0, WHY_MAX) }, ...acc.log].slice(0, LOG_MAX) };
}

/** GM: credits (amount > 0) or debits an account. False when the balance is too low. */
async function move(actor, amount, why) {
  const next = applyMove(accountOf(actor), amount, why);
  if (!next) return false;
  const def = sheetMoneyOn() ? sheetMoneyDef() : null;
  if (def?.ledger && typeof actor.deltaLedgerProperty === "function") {
    // Cyberpunk RED: the sheet's ledger keeps the move, with its reason.
    const reason = `${bankName()} · ${next.log[0].why || t(amount > 0 ? "Bank.In" : "Bank.Out")}`;
    await actor.deltaLedgerProperty(def.ledger, amount, reason);
    await actor.update({ [`flags.${MODULE_ID}.bank`]: next });
  } else if (def) {
    const value = def.text ? String(next.balance) : next.balance;
    await actor.update({ [def.path]: value, [`flags.${MODULE_ID}.bank`]: next });
  } else await actor.update({ [`flags.${MODULE_ID}.bank`]: next });
  return true;
}

/* -------------------------------------------- */
/*  Team fund                                   */
/* -------------------------------------------- */
// One fund for the whole team, always kept by the module (no sheet has a field for it).
// Players pay the GM from it and deposit their own money in it; only the GM takes money out otherwise.

export function teamOn() {
  return bankEnabled() && !!bankConfig().team;
}

export function teamName() {
  return bankConfig().teamName?.trim() || t("Bank.TeamDefault");
}

/** { balance, seq, log }: log entries carry who moved the money. */
export function teamAccount() {
  const a = game.settings.get(MODULE_ID, "bankTeam") ?? {};
  return { balance: a.balance ?? 0, seq: a.seq ?? 0, log: a.log ?? [] };
}

/** GM: a move on the team fund. False when the fund is too low. */
async function moveTeam(amount, why, who = "") {
  const next = applyMove(teamAccount(), amount, why);
  if (!next) return false;
  if (who) next.log[0].who = String(who);
  await game.settings.set(MODULE_ID, "bankTeam", next);
  return true;
}

/** GM panel: money sent to (or taken from) the team fund. */
export async function gmTeamTransfer(amount, why) {
  if (!amount) return false;
  const ok = await moveTeam(amount, why);
  if (!ok) ui.notifications.warn(t("Bank.GmNoFunds", { name: teamName(), balance: formatMoney(teamAccount().balance) }));
  return ok;
}

/** GM panel: money sent to (or taken from) a character. */
export async function gmTransfer(actor, amount, why) {
  if (!actor || !amount) return false;
  const ok = await move(actor, amount, why);
  if (!ok) ui.notifications.warn(t("Bank.GmNoFunds", { name: actor.name, balance: formatMoney(accountOf(actor).balance) }));
  return ok;
}

/* -------------------------------------------- */
/*  Paying the GM                               */
/* -------------------------------------------- */

/** Actors this client is paying from right now (their debit needs no "money taken" notice). */
const payingNow = new Set();

/**
 * Player: from this device, pays the GM (op "pay", from the character's account or, team: true, from the team fund)
 * or deposits money in the team fund (op "deposit"). Resolves { ok } or { error: "funds" | "failed" }.
 */
export async function bankRequest(p, { op = "pay", amount, why = "", team = false }) {
  const actor = accountActor(p);
  // The player's own debit shows its own notice, not "money taken".
  const mine = actor && !(op === "pay" && team);
  if (mine) payingNow.add(actor.id);
  try {
    return (await askGm({ type: "bankPay", op, team, itemUuid: p.item.uuid, amount, why })) ?? { error: "failed" };
  } finally {
    if (mine) payingNow.delete(actor.id);
  }
}

/** Player: pays the GM from the character's account. */
export function payGm(p, amount, why) {
  return bankRequest(p, { amount, why });
}

/** GM: a player pays or deposits from a device they hold (network needed); a payment opens a window. */
export async function onBankPay({ op = "pay", team = false, itemUuid, amount, why, userId, reqId }) {
  if (!isActiveGM()) return;
  const item = fromUuidSync(itemUuid);
  const phone = getPhoneData(item);
  const actor = item?.parent instanceof Actor ? item.parent : game.users.get(userId)?.character ?? null;
  const n = parseAmount(amount);
  const text = String(why ?? "").trim().slice(0, WHY_MAX);
  let res = { error: "failed" };
  const ok = actor && n > 0 && hasBank(phone) && hasSignal(phone) && senderHolds(item, userId);
  if (ok && op === "deposit" && teamOn()) {
    if (await move(actor, -n, t("Bank.ToTeam", { name: teamName() }))) {
      await moveTeam(n, "", actor.name);
      res = { ok: true };
    } else res = { error: "funds" };
  } else if (ok && op === "pay" && team && teamOn()) res = (await moveTeam(-n, text, actor.name)) ? { ok: true } : { error: "funds" };
  else if (ok && op === "pay" && !team) res = (await move(actor, -n, text)) ? { ok: true } : { error: "funds" };
  sendContent(userId, reqId, res);
  if (res.ok && op === "pay") paymentWindow(actor, n, text, team);
}

/** GM: "Bob paid 5,000 $ — Motel", with a Refund button (a typing error, a deal called off). */
function paymentWindow(actor, amount, why, team = false) {
  const refundWhy = why ? `${t("Bank.RefundWhy")} · ${why}` : t("Bank.RefundWhy");
  const img = actor.img ? `<img src="${esc(actor.img)}" alt="">` : `<i class="fas fa-user"></i>`;
  new DialogV2({
    classes: ["spt-dialog", "spt-bank-popup"],
    window: { title: bankName(), icon: "fas fa-building-columns" },
    position: { width: 340 },
    content: `<div class="spt-bank-pop">${img}<div><p>${t("Bank.PaidPopup", { name: `<b>${esc(actor.name)}</b>`, amount: `<strong>${esc(formatMoney(amount))}</strong>` })}${team ? ` <span class="spt-dim">(${esc(teamName())})</span>` : ""}</p>${why ? `<p class="spt-dim">${esc(why)}</p>` : ""}</div></div>`,
    buttons: [
      { action: "ok", label: "OK", icon: "fas fa-check", default: true },
      { action: "refund", label: t("Bank.Refund"), icon: "fas fa-rotate-left", callback: () => (team ? moveTeam(amount, refundWhy) : move(actor, amount, refundWhy)) }
    ]
  }).render({ force: true });
}

/* -------------------------------------------- */
/*  Players: money received                     */
/* -------------------------------------------- */

Hooks.once("init", registerBankSettings);
Hooks.on("updateActor", (actor, changes) => {
  // The sheet's money edited by hand: the app follows.
  const def = sheetMoneyOn() ? sheetMoneyDef() : null;
  if (def && foundry.utils.hasProperty(changes ?? {}, def.path)) rerenderAll();
  const flags = changes?.flags?.[MODULE_ID];
  if (!flags || (flags.bank === undefined && flags.bankSeen === undefined)) return;
  rerenderAll();
  // The GM credited or debited this player's character: a notice on the device's screen.
  if (game.user.isGM || flags.bank === undefined || !actor.isOwner || !bankEnabled()) return;
  const acc = accountOf(actor);
  const last = acc.log[0];
  if (!last || last.k !== acc.seq || flags.bank?.seq !== acc.seq) return;
  // A payment the player just made shows its own notice.
  if (last.a < 0 && payingNow.has(actor.id)) return;
  const key = last.a > 0 ? "Bank.Received" : "Bank.Debited";
  deviceNotice(`${t(key, { amount: formatMoney(last.a, { sign: true }) })}${last.why ? ` · ${last.why}` : ""}`, { icon: "fa-building-columns" });
});
