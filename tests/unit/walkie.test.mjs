import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeActor, carry, load, setWorld } from "./shim.mjs";

const { CHANNELS, channelOf, stepChannel, reception } = await load("walkie.js");
const { allPhones, allWalkies, carriedPhone, isWalkie, randomAddress } = await load("devices.js");

test("channelOf: 1 to CHANNELS, anything else falls back to channel 1", () => {
  assert.equal(channelOf({ channel: 5 }), 5);
  assert.equal(channelOf({ channel: "7" }), 7);
  for (const bad of [0, CHANNELS + 1, 2.5, "x", null, undefined]) assert.equal(channelOf({ channel: bad }), 1, String(bad));
  assert.equal(channelOf(null), 1);
});

test("stepChannel: up and down, wrapping around", () => {
  assert.equal(stepChannel(3, 1), 4);
  assert.equal(stepChannel(CHANNELS, 1), 1);
  assert.equal(stepChannel(1, -1), CHANNELS);
});

test("reception (channels on): same channel and scene heard; another channel, another scene or switched off, nothing", () => {
  const tx = { on: true, channel: 3, scene: "s1" };
  const opt = { channels: true };
  assert.equal(reception(tx, { on: true, channel: 3, scene: "s1" }, undefined, opt), "clear");
  assert.equal(reception(tx, { on: true, channel: 4, scene: "s1" }, undefined, opt), null);
  assert.equal(reception(tx, { on: true, channel: 3, scene: "s2" }, undefined, opt), null);
  assert.equal(reception(tx, { on: false, channel: 3, scene: "s1" }, undefined, opt), null);
});

test("reception (channels set aside): every walkie switched on in the scene hears, whatever its channel", () => {
  const tx = { on: true, channel: 3, scene: "s1" };
  const opt = { channels: false };
  assert.equal(reception(tx, { on: true, channel: 4, scene: "s1" }, undefined, opt), "clear");
  assert.equal(reception(tx, { on: true, channel: 4, scene: "s2" }, undefined, opt), null);
  assert.equal(reception(tx, { on: false, channel: 3, scene: "s1" }, undefined, opt), null);
});

test("reception: the GM's radio (no scene) reaches and hears every scene", () => {
  assert.equal(reception({ on: true, channel: 2, scene: null }, { on: true, channel: 2, scene: "s9" }), "clear");
  assert.equal(reception({ on: true, channel: 2, scene: "s9" }, { on: true, channel: 2, scene: null }), "clear");
});

test("reception: a jammed scene, on either end, turns it into noise", () => {
  const jammed = (s) => s === "s1";
  assert.equal(reception({ on: true, channel: 1, scene: "s1" }, { on: true, channel: 1, scene: "s1" }, jammed), "jammed");
  assert.equal(reception({ on: true, channel: 1, scene: null }, { on: true, channel: 1, scene: "s1" }, jammed), "jammed");
  assert.equal(reception({ on: true, channel: 1, scene: "s2" }, { on: true, channel: 1, scene: "s2" }, jammed), "clear");
});

test("walkies: kept out of the phones, never a carried phone, a hidden id instead of a number", () => {
  const a = new FakeActor({ id: "a1", name: "Cole", owners: ["p1"] });
  carry(a, "w1", { model: "walkie", number: randomAddress("walkie"), channel: 4 });
  setWorld({ users: [{ id: "p1", active: true, character: a }], actors: [a] });
  assert.match(randomAddress("walkie"), /^radio-/);
  assert.equal(allPhones().length, 0);
  assert.equal(allWalkies().length, 1);
  assert.ok(isWalkie(allWalkies()[0].phone));
  assert.equal(allPhones({ jammers: true }).length, 1);
  assert.equal(carriedPhone({ character: a }), null);
});

test("CB base station: an installed walkie look, its channels named by the GM (five at most)", async () => {
  const { cbChannels, cbChannel } = await load("walkie.js");
  const { fixedLook, themeFits } = await load("devices.js");
  assert.equal(fixedLook("walkie", "base"), true);
  assert.equal(fixedLook("walkie", "military"), false);
  assert.equal(themeFits("base", "radio"), false);
  const phone = { lines: "19 Truckers, 9 Emergency , ,27, 4, 14, 33" };
  assert.deepEqual(cbChannels(phone), ["19 Truckers", "9 Emergency", "27", "4", "14"]);
  assert.equal(cbChannel(phone), "19 Truckers");
  assert.equal(cbChannel({ ...phone, cb: "27" }), "27");
  assert.equal(cbChannel({ ...phone, cb: "99" }), "19 Truckers");
});
