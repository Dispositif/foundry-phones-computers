// Soren catalog: a GM journal with one page per universe (device ranges, images, ad lines from the website).
// The active GM writes it once per module version and language; each release rewrites its pages in place,
// so links to the journal and its pages keep working. Pages the GM added are left alone.
import { MODULE_ID, siteUrl } from "./constants.js";
import { CATALOG_PAGES } from "./catalog-data.js";
import { isActiveGM } from "./util.js";

const SETTING = "catalog";
const IMG_DIR = `modules/${MODULE_ID}/catalog/`;

// [English, French] texts of the journal itself.
const TEXT = {
  journal: ["Soren devices", "Appareils Soren"],
  about: ["About", "À propos"],
  intro: [
    "The Phones & Computers devices of each universe, as Soren sells them.",
    "Les appareils de Phones & Computers dans chaque univers, tels que Soren les vend."
  ],
  overwrite: [
    "This journal is rewritten each time the module is updated. Duplicate it to keep your changes.",
    "Ce journal est réécrit à chaque mise à jour du module. Dupliquez-le pour garder vos modifications."
  ],
  show: [
    "To show a page to your players, open it and use the Show Players button.",
    "Pour montrer une page à vos joueurs, ouvrez-la et utilisez le bouton Montrer aux joueurs."
  ],
  site: ["More on the Soren website", "Plus sur le site Soren"]
};

Hooks.once("init", () => {
  // { stamp: "<version>|<lang>", journalId }: what the catalog was last written for.
  game.settings.register(MODULE_ID, SETTING, { scope: "world", config: false, type: Object, default: null });
});

Hooks.once("ready", () => {
  if (isActiveGM()) syncCatalog().catch((err) => console.error(`${MODULE_ID} | catalog`, err));
});

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

const langIndex = () => (game.i18n.lang?.startsWith("fr") ? 1 : 0);

/** Pages of the catalog, in order: the about page, then one page per universe. */
export function catalogPages(lang = 0, version = "") {
  const pick = (pair) => esc(pair[lang] ?? pair[0]);
  const about = [
    `<p>${pick(TEXT.intro)}</p>`,
    `<p><strong>${pick(TEXT.overwrite)}</strong></p>`,
    `<p>${pick(TEXT.show)}</p>`,
    `<p><a href="${esc(siteUrl())}" target="_blank" rel="noopener">${pick(TEXT.site)}</a></p>`,
    `<p class="spt-catalog-version">Phones &amp; Computers ${esc(version)}</p>`
  ].join("");
  const pages = [{ key: "about", name: TEXT.about[lang], content: about }];
  for (const page of CATALOG_PAGES) {
    const html = [`<h2>${pick(page.title)}</h2>`, `<p>${pick(page.text)}</p>`];
    for (const item of page.items) {
      if (item.range) {
        html.push(`<h2>${pick(item.range)}</h2>`, `<p><em>${pick(item.line)}</em></p>`);
        continue;
      }
      html.push(
        `<div class="spt-catalog-item"><img src="${IMG_DIR}${esc(item.img)}" alt="${pick(item.name)}">` +
          `<div><h3>${pick(item.name)}</h3><p class="spt-catalog-type">${pick(item.type)}</p><p>${pick(item.slogan)}</p></div></div>`
      );
    }
    pages.push({ key: page.key, name: page.name[lang] ?? page.name[0], content: html.join("") });
  }
  return pages;
}

/** Writes the catalog when the module version or the GM's language changed since the last time. */
export async function syncCatalog() {
  const lang = langIndex();
  const version = game.modules.get(MODULE_ID)?.version ?? "";
  const stamp = `${version}|${lang ? "fr" : "en"}`;
  const state = game.settings.get(MODULE_ID, SETTING) ?? {};
  if (state.stamp === stamp) return;

  const name = TEXT.journal[lang];
  const pages = catalogPages(lang, version).map((p, i) => ({
    name: p.name,
    type: "text",
    sort: (i + 1) * 100000,
    title: { show: true, level: 1 },
    text: { content: p.content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML },
    flags: { [MODULE_ID]: { catalogPage: p.key } }
  }));

  let journal = game.journal.get(state.journalId);
  if (!journal) {
    // At the root of the Journal tab; the GM may move it into a folder, it stays there.
    journal = await JournalEntry.create({
      name,
      ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
      pages
    });
  } else {
    await journal.update({ name });
    const existing = new Map(journal.pages.map((p) => [p.getFlag(MODULE_ID, "catalogPage"), p]).filter(([k]) => k));
    const updates = [];
    const creates = [];
    for (const page of pages) {
      const old = existing.get(page.flags[MODULE_ID].catalogPage);
      if (old) {
        updates.push({ _id: old.id, ...page });
        existing.delete(page.flags[MODULE_ID].catalogPage);
      } else creates.push(page);
    }
    if (updates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", updates);
    if (creates.length) await journal.createEmbeddedDocuments("JournalEntryPage", creates);
    // Catalog pages that no longer exist (a universe page removed in a later release).
    if (existing.size) await journal.deleteEmbeddedDocuments("JournalEntryPage", [...existing.values()].map((p) => p.id));
  }
  await game.settings.set(MODULE_ID, SETTING, { stamp, journalId: journal.id });
}
