import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeActor, FakeItem, carry, load, setWorld } from "./shim.mjs";

const { migrateModelKeys } = await load("devices.js");

const ICONS = "modules/soren-phones-computers/icons/";

/** Records the patch an item.update() would write. */
function tracked(item, img) {
  item.img = img;
  item.patches = [];
  item.update = async (patch) => { item.patches.push(patch); };
  return item;
}

/** One actor carrying the given devices; a world item too. Returns the items by id. */
function world(devices) {
  const a = new FakeActor({ id: "a1", name: "Cole", owners: ["p1"] });
  const items = {};
  for (const [id, phone, img = `${ICONS}smartphone.svg`] of devices) items[id] = tracked(carry(a, id, phone), img);
  setWorld({ users: [{ id: "p1", active: true }], actors: [a] });
  return items;
}

test("migrateModelKeys: wrist becomes pebble with the Holo look, tablet becomes pad with the Pure look", async () => {
  const { w, t } = world([["w", { model: "wrist", theme: "standard" }], ["t", { model: "tablet" }]]);
  await migrateModelKeys();
  assert.deepEqual(w.patches, [{
    "flags.soren-phones-computers.phone.model": "pebble",
    img: `${ICONS}pebble.svg`,
    "flags.soren-phones-computers.phone.theme": "holo"
  }]);
  assert.deepEqual(t.patches, [{
    "flags.soren-phones-computers.phone.model": "pad",
    img: `${ICONS}pad.svg`,
    "flags.soren-phones-computers.phone.theme": "pure"
  }]);
});

test("migrateModelKeys: a picture chosen by the GM is kept", async () => {
  const { w } = world([["w", { model: "wrist", theme: "default" }, "worlds/mine/comm.webp"]]);
  await migrateModelKeys();
  assert.deepEqual(w.patches, [{
    "flags.soren-phones-computers.phone.model": "pebble",
    "flags.soren-phones-computers.phone.theme": "holo"
  }]);
});

test("migrateModelKeys: an own look already chosen (Glitch, Field) is kept", async () => {
  const { w, t } = world([["w", { model: "wrist", theme: "glitch" }], ["t", { model: "tablet", theme: "field" }]]);
  await migrateModelKeys();
  assert.equal(w.patches.length, 1);
  assert.equal(w.patches[0]["flags.soren-phones-computers.phone.theme"], undefined);
  assert.equal(t.patches[0]["flags.soren-phones-computers.phone.theme"], undefined);
  assert.equal(t.patches[0]["flags.soren-phones-computers.phone.model"], "pad");
});

test("migrateModelKeys: a pebble or pad on the former standard look gets its own look key", async () => {
  const { p, d } = world([["p", { model: "pebble", theme: "standard" }], ["d", { model: "pad", theme: "" }]]);
  await migrateModelKeys();
  assert.deepEqual(p.patches, [{ "flags.soren-phones-computers.phone.theme": "holo" }]);
  assert.deepEqual(d.patches, [{ "flags.soren-phones-computers.phone.theme": "pure" }]);
});

test("migrateModelKeys: other devices and already migrated ones are left alone (runs twice safely)", async () => {
  const { s, m, p } = world([
    ["s", { model: "smartphone", theme: "standard" }],
    ["m", { model: "mobile" }],
    ["p", { model: "pebble", theme: "holo" }]
  ]);
  await migrateModelKeys();
  await migrateModelKeys();
  assert.deepEqual([s.patches, m.patches, p.patches], [[], [], []]);
});

test("migrateModelKeys: a world item (not carried) is migrated too", async () => {
  const item = tracked(new FakeItem({ id: "x", phone: { model: "tablet", contacts: [], log: [] } }), `${ICONS}tablet.svg`);
  setWorld({ items: [item] });
  await migrateModelKeys();
  assert.equal(item.patches[0]["flags.soren-phones-computers.phone.model"], "pad");
  assert.equal(item.patches[0].img, `${ICONS}pad.svg`);
});
