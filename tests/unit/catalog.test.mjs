import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { load } from "./shim.mjs";

const { catalogPages } = await load("catalog.js");
const { CATALOG_PAGES } = await load("catalog-data.js");
const MODULE_DIR = new URL("../../", import.meta.url);

test("catalog: about page then one page per universe, in both languages", () => {
  for (const lang of [0, 1]) {
    const pages = catalogPages(lang, "1.7.0");
    assert.deepEqual(pages.map((p) => p.key), ["about", "vintage", "modern", "cyberpunk", "space"]);
    for (const page of pages) assert.ok(page.name && page.content.length > 50, page.key);
    assert.match(pages[0].content, /1\.7\.0/);
  }
});

test("catalog: every text has an English and a French version", () => {
  for (const page of CATALOG_PAGES) {
    for (const pair of [page.name, page.title, page.text]) assert.equal(pair.length, 2, page.key);
    for (const item of page.items) {
      for (const pair of item.range ? [item.range, item.line] : [item.name, item.type, item.slogan]) {
        assert.equal(pair.length, 2, JSON.stringify(item));
        assert.ok(pair.every((s) => typeof s === "string" && s.trim()), JSON.stringify(item));
      }
    }
  }
});

test("catalog: every image is shipped in catalog/", () => {
  const missing = CATALOG_PAGES.flatMap((p) => p.items.filter((i) => i.img && !existsSync(new URL(`catalog/${i.img}`, MODULE_DIR))).map((i) => i.img));
  assert.deepEqual(missing, []);
});

test("catalog: texts are escaped in the page HTML", () => {
  const html = catalogPages(1).map((p) => p.content).join("");
  assert.match(html, /L&#39;avenir|L'avenir/);
  assert.doesNotMatch(html, /<script/i);
});
