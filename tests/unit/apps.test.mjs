import { test } from "node:test";
import assert from "node:assert/strict";
import { load, setWorld } from "./shim.mjs";

const { buildIndex, firstImage, hasNews, newsUnread } = await load("newsfeed.js");
const { hasNotes, noteOf, notesLabel } = await load("notes.js");

const MOD = "soren-phones-computers";
const page = (id, { type = "text", content = "", src = null, news = false, name = id } = {}) => ({
  id, name, type, src, text: { content },
  getFlag: (mod, key) => (mod === MOD && key === "news" ? news : undefined)
});

test("firstImage: image page, first image of the text, never one inside a secret", () => {
  assert.equal(firstImage(page("a", { type: "image", src: "img/a.webp" })), "img/a.webp");
  assert.equal(firstImage(page("b", { content: '<p>Hi</p><p><img src="x.jpg"></p><img src="y.jpg">' })), "x.jpg");
  assert.equal(firstImage(page("c", { content: '<section class="secret" id="s1"><img src="gm.jpg"></section><p><img src="ok.jpg"></p>' })), "ok.jpg");
  assert.equal(firstImage(page("d", { content: "<p>No image</p>" })), null);
  assert.equal(firstImage(page("e", { type: "pdf" })), null);
});

test("buildIndex: published pages only, in the given order", () => {
  const pages = [page("p1", { news: true, name: "Fire" }), page("p2"), page("p3", { news: true, name: "Flood", content: '<img src="f.jpg">' })];
  assert.deepEqual(buildIndex(pages), [{ id: "p1", title: "Fire", img: null }, { id: "p3", title: "Flood", img: "f.jpg" }]);
});

test("hasNews: a journal chosen, an article published, not Vintage, phones, pads, computers, the Neural HUD, and a terminal with the option", () => {
  const index = { journalId: "J1", items: [{ id: "a" }] };
  setWorld({ settings: { newsFeed: {} } });
  assert.equal(hasNews({ model: "smartphone" }), false);
  // Nothing published: no app.
  setWorld({ settings: { newsFeed: { journalId: "J1" }, newsIndex: { journalId: "J1", items: [] } } });
  assert.equal(hasNews({ model: "smartphone" }), false);
  setWorld({ settings: { newsFeed: { journalId: "J1" }, newsIndex: index } });
  for (const m of ["smartphone", "pad", "computer", "neural"]) assert.equal(hasNews({ model: m }), true, m);
  // Terminal: only when the GM switched the option on.
  assert.equal(hasNews({ model: "desktop" }), false);
  assert.equal(hasNews({ model: "desktop", news: true }), true);
  for (const m of ["mobile", "pager", "landline", "pebble", "shipconsole", "brick", "satphone"]) assert.equal(hasNews({ model: m }), false, m);
  setWorld({ settings: { newsFeed: { journalId: "J1" }, newsIndex: index, universe: "retro" } });
  assert.equal(hasNews({ model: "computer" }), false);
  setWorld({ settings: { newsFeed: { journalId: "J1" }, newsIndex: index, universe: "cyberpunk" } });
  assert.equal(hasNews({ model: "pad" }), true);
});

test("newsUnread: per player, GM never", () => {
  setWorld({ settings: { newsFeed: { journalId: "J1" }, newsIndex: { journalId: "J1", items: [{ id: "a" }, { id: "b" }, { id: "c" }] } } });
  assert.equal(newsUnread(), 0);
  const prev = game.user;
  game.user = { id: "p1", isGM: false, getFlag: (mod, key) => (key === "newsRead" ? ["b", "gone"] : undefined) };
  try {
    assert.equal(newsUnread(), 2);
  } finally {
    game.user = prev;
  }
});

test("newsIndex: an index written for another journal is ignored", async () => {
  const { newsIndex } = await load("newsfeed.js");
  setWorld({ settings: { newsFeed: { journalId: "J2" }, newsIndex: { journalId: "J1", items: [{ id: "a" }] } } });
  assert.deepEqual(newsIndex(), []);
  setWorld({ settings: { newsFeed: { journalId: "J1" }, newsIndex: { journalId: "J1", items: [{ id: "a" }] } } });
  assert.deepEqual(newsIndex(), [{ id: "a" }]);
});

test("hasNotes: phones, mobiles, pebbles, the Neural HUD, pads, computers and consoles when on, nothing when off", () => {
  setWorld({ settings: { notesApp: false } });
  assert.equal(hasNotes({ model: "smartphone" }), false);
  setWorld({ settings: { notesApp: true } });
  for (const m of ["smartphone", "pad", "computer", "desktop", "shipconsole", "neural", "pebble", "mobile"]) assert.equal(hasNotes({ model: m }), true, m);
  for (const m of ["pager", "landline", "brick", "satphone"]) assert.equal(hasNotes({ model: m }), false, m);
  assert.equal(noteOf({}), "");
  assert.equal(noteOf({ note: "4471" }), "4471");
});

test("notesLabel: the logbook on a console, Notes elsewhere", () => {
  setWorld({});
  assert.equal(notesLabel({ model: "shipconsole" }), "SPT.Notes.Logbook");
  assert.equal(notesLabel({ model: "smartphone" }), "SPT.Notes.App");
});
