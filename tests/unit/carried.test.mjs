import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeActor, carry, load, setWorld } from "./shim.mjs";

const { MODELS, carriedPhone, deviceFor } = await load("devices.js");

/** A PC carrying the given devices (model names or phone data). Returns the player. */
function agent(devices, settings = {}) {
  const a = new FakeActor({ id: "a1", name: "Cole", owners: ["p1"] });
  devices.forEach((d, i) => carry(a, `i${i}`, { number: `555-01${i}0`, ...(typeof d === "string" ? { model: d } : d) }));
  setWorld({ users: [{ id: "p1", active: true, character: a }], actors: [a], settings });
  return game.users.get("p1");
}

const model = (p) => p?.phone.model ?? null;

/** Records GM warnings while fn runs. */
async function warnings(fn) {
  const seen = [];
  const prev = ui.notifications.warn;
  ui.notifications.warn = (msg) => seen.push(msg);
  try {
    return { result: await fn(), seen };
  } finally {
    ui.notifications.warn = prev;
  }
}

test("carriedPhone: every carried model can be picked; installed devices, jammers and walkies never", () => {
  for (const [key, m] of Object.entries(MODELS)) {
    const user = agent([key]);
    const expected = m.fixed || m.noNumber ? null : key;
    assert.equal(model(carriedPhone(user)), expected, key);
  }
});

test("carriedPhone: a pad alone is the agent's device, for messages and calls", () => {
  const user = agent(["pad"], { universe: "cyberpunk" });
  assert.equal(model(carriedPhone(user, "message")), "pad");
  assert.equal(model(carriedPhone(user, "call")), "pad");
});

test("carriedPhone: worn devices first, then pad, smartphone, satphone, mobile, laptop, brick, pager", () => {
  const order = ["pebble", "neural", "pad", "smartphone", "satphone", "mobile", "computer", "brick", "pager"];
  // Each one wins over every device after it in the list.
  for (let i = 0; i < order.length; i++) {
    const user = agent([...order.slice(i)].reverse());
    assert.equal(model(carriedPhone(user)), order[i], order.slice(i).join(","));
  }
  assert.equal(model(carriedPhone(agent(["pad", "pebble"]), "message")), "pebble");
  assert.equal(model(carriedPhone(agent(["pad", "neural"]), "call")), "neural");
});

test("carriedPhone: messages skip devices without messages, calls skip devices without calls", () => {
  const user = agent(["brick", "pager"]);
  assert.equal(model(carriedPhone(user, "message")), "pager");
  assert.equal(model(carriedPhone(user, "call")), "brick");
  const laptop = agent(["computer", "brick"]);
  assert.equal(model(carriedPhone(laptop, "message")), "computer");
  assert.equal(model(carriedPhone(laptop, "call")), "brick");
});

test("carriedPhone: an image or document goes to a device that takes attachments", () => {
  // A pebble takes attachments only with its option on.
  assert.equal(model(carriedPhone(agent(["pebble", "pad"]), "att")), "pad");
  assert.equal(model(carriedPhone(agent([{ model: "pebble", attachments: true }, "pad"]), "att")), "pebble");
  assert.equal(model(carriedPhone(agent(["mobile", "computer"]), "att")), "computer");
  assert.equal(carriedPhone(agent(["mobile", "pager"]), "att"), null);
});

test("carriedPhone: a pad with calls switched off takes messages, not calls", () => {
  const user = agent([{ model: "pad", calls: false }]);
  assert.equal(model(carriedPhone(user, "message")), "pad");
  assert.equal(carriedPhone(user, "call"), null);
});

test("carriedPhone: no assigned character, nothing", () => {
  setWorld({ users: [{ id: "p1", active: true }] });
  assert.equal(carriedPhone(game.users.get("p1")), null);
});

test("deviceFor: the carried device that fits, no warning", async () => {
  const user = agent(["pad"], { universe: "spaceopera" });
  const { result, seen } = await warnings(() => deviceFor(user, "message"));
  assert.equal(model(result), "pad");
  assert.deepEqual(seen, []);
});

test("deviceFor: no fitting device, the sending fails with a GM warning and no device is created", async () => {
  const user = agent([{ model: "pad", calls: false }]);
  const call = await warnings(() => deviceFor(user, "call"));
  assert.equal(call.result, null);
  assert.deepEqual(call.seen, ["SPT.Warn.NoCallDevice"]);
  const brick = agent(["brick"]);
  const msg = await warnings(() => deviceFor(brick, "message"));
  assert.equal(msg.result, null);
  assert.deepEqual(msg.seen, ["SPT.Warn.NoMessageDevice"]);
  const att = await warnings(() => deviceFor(agent(["mobile"]), "att"));
  assert.equal(att.result, null);
  assert.deepEqual(att.seen, ["SPT.Warn.NoAttDevice"]);
  // An agent with no device at all: nothing created either.
  const none = await warnings(() => deviceFor(agent([]), "message"));
  assert.equal(none.result, null);
  assert.equal(game.actors.get("a1").items.length, 0);
});

test("deviceFor: no assigned character, null and no device warning", async () => {
  setWorld({ users: [{ id: "p1", active: true }] });
  const { result, seen } = await warnings(() => deviceFor(game.users.get("p1"), "message"));
  assert.equal(result, null);
  assert.deepEqual(seen, []);
});
