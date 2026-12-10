import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeActor, setWorld, load } from "./shim.mjs";

const { accountActor, accountOf, applyMove, bankName, bankUnread, currency, formatMoney, hasBank, moneyNumber, parseAmount, sheetMoneyDef, sheetMoneyOn } = await load("bank.js");

const MOD = "soren-phones-computers";
const withFlags = (actor, flags) => Object.assign(actor, { getFlag: (mod, key) => (mod === MOD ? flags[key] : undefined) });

test("hasBank: switched on by the GM, outside Vintage, on smartphones, pads, pebbles and Neural HUDs only", () => {
  setWorld({ settings: { bank: {} } });
  assert.equal(hasBank({ model: "smartphone" }), false);
  setWorld({ settings: { bank: { on: true } } });
  for (const m of ["smartphone", "pad", "pebble", "neural"]) assert.equal(hasBank({ model: m }), true, m);
  for (const m of ["mobile", "flip", "computer", "desktop", "pager", "landline", "walkie", "shipconsole", "satphone", "brick"]) assert.equal(hasBank({ model: m }), false, m);
  setWorld({ settings: { bank: { on: true }, universe: "retro" } });
  assert.equal(hasBank({ model: "smartphone" }), false);
});

test("currency and name: the universe's default unless the GM typed one", () => {
  setWorld({ settings: { bank: { on: true } } });
  assert.equal(currency(), "$");
  assert.equal(bankName(), "SPT.Bank.DefaultName");
  setWorld({ settings: { bank: { on: true }, universe: "spaceopera" } });
  assert.equal(currency(), "Cr");
  setWorld({ settings: { bank: { on: true }, universe: "cyberpunk" } });
  assert.equal(currency(), "¤");
  setWorld({ settings: { bank: { on: true, currency: " € ", name: "First Bank" } } });
  assert.equal(currency(), "€");
  assert.equal(bankName(), "First Bank");
});

test("parseAmount and formatMoney: whole amounts, the currency after", () => {
  setWorld({ settings: { bank: { on: true } } });
  assert.equal(parseAmount("5 000"), 5000);
  assert.equal(parseAmount("12,6"), 13);
  assert.equal(parseAmount("-200"), -200);
  assert.equal(parseAmount(""), null);
  assert.equal(parseAmount("abc"), null);
  assert.equal(formatMoney(5000), "5,000 $");
  assert.equal(formatMoney(500, { sign: true }), "+500 $");
  assert.equal(formatMoney(-120, { sign: true }), "−120 $");
});

test("applyMove: no overdraft, newest first, history capped", () => {
  const acc = { balance: 100, seq: 0, log: [] };
  assert.equal(applyMove(acc, -101), null);
  assert.equal(applyMove(acc, 0), null);
  const a = applyMove(acc, -100, " Motel ");
  assert.deepEqual(a, { balance: 0, seq: 1, log: [{ k: 1, a: -100, why: "Motel" }] });
  let b = a;
  for (let i = 0; i < 30; i++) b = applyMove(b, 10);
  assert.equal(b.balance, 300);
  assert.equal(b.log.length, 20);
  assert.equal(b.log[0].k, 31);
});

test("accounts: per character, starting balance, unread money received", () => {
  const bob = withFlags(new FakeActor({ id: "A1", name: "Bob", owners: ["u1"] }), {});
  setWorld({ users: [{ id: "u1", isGM: false, character: bob }], actors: [bob], settings: { bank: { on: true, start: 250 } } });
  assert.deepEqual(accountOf(bob), { balance: 250, seq: 0, log: [] });
  // The device's carrier owns the account.
  assert.equal(accountActor({ actor: bob, item: {} }), bob);
  withFlags(bob, { bank: { balance: 50, seq: 3, log: [{ k: 3, a: 20 }, { k: 2, a: -10 }, { k: 1, a: 40 }] }, bankSeen: 1 });
  const me = game.user;
  game.user = { id: "u1", isGM: false, character: bob };
  assert.equal(bankUnread(bob), 1);
  game.user = me;
  assert.equal(bankUnread(bob), 0, "the GM has no badge");
});

test("sheet money: known systems only, read from the sheet when the GM chose it", () => {
  for (const id of ["CoC7", "worldofdarkness", "blade-runner", "cyberpunk-red-core", "starwarsffg", "sw5e", "alienrpg"]) assert.ok(sheetMoneyDef(id), id);
  for (const id of ["deltagreen", "vtm5e", "dnd5e"]) assert.equal(sheetMoneyDef(id), null, id);
  assert.equal(moneyNumber(" $1,500 "), 1500);
  assert.equal(moneyNumber("250 €"), 250);
  assert.equal(moneyNumber(""), null);
  assert.equal(moneyNumber(42), 42);
  const ripley = withFlags(new FakeActor({ id: "A2", name: "Ripley", owners: ["u2"] }), { bank: { balance: 999, seq: 1, log: [] } });
  ripley.system = { general: { cash: { value: "320" } } };
  game.system = { id: "alienrpg" };
  try {
    setWorld({ actors: [ripley], settings: { bank: { on: true } } });
    assert.equal(sheetMoneyOn(), false);
    assert.equal(accountOf(ripley).balance, 999);
    setWorld({ actors: [ripley], settings: { bank: { on: true, sheet: true } } });
    assert.equal(sheetMoneyOn(), true);
    assert.equal(accountOf(ripley).balance, 320);
    game.system = { id: "deltagreen" };
    assert.equal(sheetMoneyOn(), false, "unknown system: the module's own account");
  } finally {
    delete game.system;
  }
});
