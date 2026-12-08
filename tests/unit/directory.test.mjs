import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeActor, load, setWorld } from "./shim.mjs";

const { npcDirectory, findNpc, directoryActor, saveNpc, directoryText } = await load("devices.js");
const { DIRECTORY_SAMPLE } = await load("directory-sample.js");

const DIR = `# Section title
Paul Martin | 555-0101 | public
Sheriff | 555-0102 | pin
Old line | 555-0103 | off
Nameless line |  | public`;

test("directory: lines, flags and section titles", () => {
  setWorld({ directory: DIR });
  const list = npcDirectory();
  assert.equal(list.length, 4);
  assert.deepEqual(list.map((e) => [e.name, e.pub, e.pin, e.off]), [
    ["Paul Martin", true, false, false],
    ["Sheriff", false, true, false],
    ["Old line", false, false, true],
    ["Nameless line", true, false, false]
  ]);
});

test("findNpc: public lines only, unless all", () => {
  setWorld({ directory: DIR });
  assert.equal(findNpc("555-0101")?.name, "Paul Martin");
  assert.equal(findNpc("paul martin")?.number, "555-0101");
  assert.equal(findNpc("555-0102"), null);
  assert.equal(findNpc("555-0102", { all: true })?.name, "Sheriff");
});

test("directoryActor: the one NPC actor named like the line", () => {
  const npc = new FakeActor({ id: "n1", name: "  paul   MARTIN " });
  setWorld({ directory: DIR, actors: [npc] });
  assert.equal(directoryActor("555-0101"), npc);
});

test("directoryActor: nothing when ambiguous, player-owned or unnamed", () => {
  const twin1 = new FakeActor({ id: "n1", name: "Paul Martin" });
  const twin2 = new FakeActor({ id: "n2", name: "Paul Martin" });
  setWorld({ directory: DIR, actors: [twin1, twin2] });
  assert.equal(directoryActor("555-0101"), null);
  const pc = new FakeActor({ id: "p", name: "Sheriff", owners: ["p1"] });
  setWorld({ directory: DIR, actors: [pc], users: [{ id: "p1" }] });
  assert.equal(directoryActor("555-0102"), null);
  assert.equal(directoryActor("555-9999"), null);
  assert.equal(directoryActor("Numéro masqué"), null);
});

test("sci-fi universes: the untouched sample becomes the short sci-fi list", () => {
  for (const universe of ["cyberpunk", "spaceopera"]) {
    setWorld({ directory: DIRECTORY_SAMPLE, settings: { universe } });
    assert.deepEqual(npcDirectory().map((e) => [e.name, e.number, e.pub, e.pin]), [
      ["T. Anderson", "NC-1999", false, true],
      ["Doc Nakamura", "NC-4410", true, false],
      ["Mama Lin", "NC-0808", false, true],
      ["SPT.Directory.SampleSecurity", "NC-0911", true, false],
      ["Taxi", "NC-2200", true, false]
    ]);
  }
  setWorld({ directory: DIRECTORY_SAMPLE, settings: { universe: "modern" } });
  assert.equal(findNpc("555-0202")?.name, "Gino's Pizza");
});

test("sci-fi universes: a directory the GM edited is kept", async () => {
  setWorld({ directory: DIR, settings: { universe: "cyberpunk" } });
  assert.equal(findNpc("555-0101")?.name, "Paul Martin");
  // The GM's first edit of the sci-fi sample stores it, with the change.
  setWorld({ directory: DIRECTORY_SAMPLE, settings: { universe: "spaceopera" } });
  assert.equal(await saveNpc({ name: "Dock master", number: "NC-3030", pub: true }), true);
  setWorld({ directory: directoryText(), settings: { universe: "modern" } });
  assert.equal(findNpc("NC-4410")?.name, "Doc Nakamura");
  assert.equal(findNpc("NC-3030")?.name, "Dock master");
});
