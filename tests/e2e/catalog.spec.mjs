import { expect, test } from "@playwright/test";
import { freshSession } from "./world.mjs";

/**
 * Soren catalog journal: written by the GM at startup, GM only, rewritten in place for a new version or language.
 */
test.describe.serial("Soren catalog journal", () => {
  let s;

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    // The world keeps the journal between runs, written for this same version: rewrite it from the
    // current catalog, as a new version would.
    await expect.poll(() => s.gm.evaluate(() => !!game.settings.get("soren-phones-computers", "catalog")?.stamp), { timeout: 15_000 }).toBe(true);
    await s.gm.evaluate(async () => {
      const st = game.settings.get("soren-phones-computers", "catalog");
      await game.settings.set("soren-phones-computers", "catalog", { ...st, stamp: "0.0.0|en" });
      await (await window.spt("catalog.js")).syncCatalog();
    });
  });

  test.afterAll(async () => {
    await s?.close();
  });

  const state = (page) =>
    page.evaluate(() => {
      const st = game.settings.get("soren-phones-computers", "catalog");
      const journal = game.journal.get(st?.journalId);
      return {
        stamp: st?.stamp,
        journalId: journal?.id,
        defaultOwnership: journal?.ownership.default,
        // Catalog pages only: the world keeps the journal between runs, with the GM page test 2 adds.
        pages: journal ? [...journal.pages].filter((p) => p.getFlag("soren-phones-computers", "catalogPage")).sort((a, b) => a.sort - b.sort).map((p) => ({ id: p.id, key: p.getFlag("soren-phones-computers", "catalogPage"), name: p.name })) : [],
        images: journal ? [...journal.pages].flatMap((p) => [...p.text.content.matchAll(/src="([^"]+)"/g)].map((m) => m[1])) : []
      };
    });

  test("the GM gets a GM-only catalog with one page per universe, and every image exists", async () => {
    await expect.poll(async () => (await state(s.gm)).pages.length, { timeout: 15_000 }).toBe(5);
    const st = await state(s.gm);
    expect(st.pages.map((p) => p.key)).toEqual(["about", "vintage", "modern", "cyberpunk", "space"]);
    expect(st.defaultOwnership).toBe(0);
    expect(st.images.length).toBeGreaterThan(40);
    const missing = await s.gm.evaluate(async (urls) => {
      const bad = [];
      for (const url of new Set(urls)) if (!(await fetch(url, { method: "HEAD" })).ok) bad.push(url);
      return bad;
    }, st.images);
    expect(missing).toEqual([]);
    // Players do not see it (Foundry sends it to them but hides it).
    expect(await s.alice.evaluate((id) => !!game.journal.get(id)?.visible, st.journalId)).toBe(false);
  });

  test("a new version rewrites the same journal and pages, and keeps pages the GM added", async () => {
    const before = await state(s.gm);
    await s.gm.evaluate(async (id) => {
      const journal = game.journal.get(id);
      const about = journal.pages.find((p) => p.getFlag("soren-phones-computers", "catalogPage") === "about");
      await about.update({ "text.content": "<p>edited</p>" });
      await journal.createEmbeddedDocuments("JournalEntryPage", [{ name: "GM notes", type: "text", text: { content: "<p>mine</p>" } }]);
      const st = game.settings.get("soren-phones-computers", "catalog");
      await game.settings.set("soren-phones-computers", "catalog", { ...st, stamp: "0.0.0|en" });
      await (await window.spt("catalog.js")).syncCatalog();
    }, before.journalId);
    const after = await state(s.gm);
    expect(after.journalId).toBe(before.journalId);
    expect(after.stamp).toBe(before.stamp);
    for (const page of before.pages) expect(after.pages.find((p) => p.key === page.key)?.id).toBe(page.id);
    const pages = await s.gm.evaluate((id) => game.journal.get(id).pages.map((p) => [p.name, p.text.content]), before.journalId);
    expect(pages.some(([name]) => name === "GM notes")).toBe(true);
    expect(pages.some(([, content]) => content === "<p>edited</p>")).toBe(false);
  });

  test("an unchanged version writes nothing", async () => {
    const id = (await state(s.gm)).journalId;
    const times = await s.gm.evaluate(async (id) => {
      const read = () => [game.journal.get(id)._stats.modifiedTime, ...game.journal.get(id).pages.map((p) => p._stats.modifiedTime)];
      const before = read();
      await (await window.spt("catalog.js")).syncCatalog();
      return [before, read()];
    }, id);
    expect(times[1]).toEqual(times[0]);
  });
});
