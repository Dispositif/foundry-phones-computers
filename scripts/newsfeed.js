import { DialogV2, MODULE_ID } from "./constants.js";
import { modelOf } from "./devices.js";
import { askGm, sendContent } from "./files.js";
import { t } from "./i18n.js";
import { docPagesHtml } from "./share.js";
import { universeKey } from "./universes.js";
import { esc, isActiveGM, rerenderAll } from "./util.js";
/* -------------------------------------------- */
/*  News app (smartphone, pad, laptop, terminal, Neural HUD) */
/* -------------------------------------------- */
// One GM journal holds the news: one page = one article, in the order of the journal's pages.
// A page is published by a module flag. Players never open the journal: the GM keeps an index
// (title + preview image of the published pages) in a world setting, and renders an article on request.

const NEWS_MODELS = ["smartphone", "pad", "computer", "desktop", "neural"];

export function registerNewsSettings() {
  // { journalId, name }: the news journal and the media name shown in the app.
  game.settings.register(MODULE_ID, "newsFeed", { scope: "world", config: false, type: Object, default: {}, onChange: () => { syncNewsIndex(); rerenderAll(); } });
  // { journalId, items: [{ id, title, img }] }: the published articles, top of the feed first (GM writes).
  game.settings.register(MODULE_ID, "newsIndex", { scope: "world", config: false, type: Object, default: {}, onChange: () => rerenderAll() });
}

export function newsConfig() {
  return game.settings.get(MODULE_ID, "newsFeed") ?? {};
}

export function setNewsConfig(patch) {
  return game.settings.set(MODULE_ID, "newsFeed", { ...newsConfig(), ...patch });
}

/** The news journal (GM side; players have no access to it). */
export function newsJournal() {
  const id = newsConfig().journalId;
  return id ? game.journal.get(id) ?? null : null;
}

/** The app exists once a journal is chosen, outside the Vintage universe. */
export function newsEnabled() {
  return !!newsConfig().journalId && universeKey() !== "retro";
}

/** The device has the news app: on, a journal chosen and at least one article published (else nothing to read). */
export function hasNews(phone) {
  // Terminal: only when the GM switched it on (an option outside Vintage, where there are no News).
  if (modelOf(phone).newsOption && phone.news !== true) return false;
  return newsEnabled() && NEWS_MODELS.includes(phone?.model) && newsIndex().length > 0;
}

/** Media name shown in the app: the GM's, else "News" ("NewsFeed" in sci-fi). */
export function newsName() {
  return newsConfig().name?.trim() || t("NewsApp.DefaultName");
}

export function isPublished(page) {
  return !!page?.getFlag(MODULE_ID, "news");
}

export function setPublished(page, on) {
  return page.setFlag(MODULE_ID, "news", !!on);
}

/** Pages of the news journal, in the journal's order (top of the table of contents first). */
export function newsPages(journal = newsJournal()) {
  return journal ? [...journal.pages.contents].sort((a, b) => a.sort - b.sort) : [];
}

/** Preview image: the page's image, or the first image of its text (secrets left out). */
export function firstImage(page) {
  if (page.type === "image") return page.src || null;
  if (page.type !== "text") return null;
  const html = String(page.text?.content ?? "").replace(/<section[^>]*class="[^"]*\bsecret\b[^"]*"[^>]*>[\s\S]*?<\/section>/gi, "");
  return html.match(/<img[^>]*\ssrc="([^"]+)"/i)?.[1] ?? null;
}

/** Index of the published articles, as players read it. */
export function buildIndex(pages) {
  return pages.filter(isPublished).map((pg) => ({ id: pg.id, title: pg.name, img: firstImage(pg) }));
}

/** Published articles, as players read them (an index left by another journal counts for nothing). */
export function newsIndex() {
  if (!newsEnabled()) return [];
  const index = game.settings.get(MODULE_ID, "newsIndex") ?? {};
  return index.journalId === newsConfig().journalId ? index.items ?? [] : [];
}

let syncTimer = null;
/** Active GM: the players' index follows the journal (pages added, renamed, moved, published…). */
export function syncNewsIndex() {
  if (!isActiveGM()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    const journal = newsJournal();
    const index = { journalId: journal?.id ?? "", items: buildIndex(newsPages(journal)) };
    const current = game.settings.get(MODULE_ID, "newsIndex") ?? {};
    if (JSON.stringify(index) !== JSON.stringify(current)) await game.settings.set(MODULE_ID, "newsIndex", index);
  }, 150);
}

/* Unread: per player (read on the phone = read on the laptop), ids of the articles read. */
function readIds(user = game.user) {
  return user.getFlag(MODULE_ID, "newsRead") ?? [];
}

export function newsUnread(index = newsIndex()) {
  if (game.user.isGM) return 0;
  const read = new Set(readIds());
  return index.filter((a) => !read.has(a.id)).length;
}

export function isNewsRead(id) {
  return game.user.isGM || readIds().includes(id);
}

export function markNewsRead(id) {
  if (game.user.isGM || isNewsRead(id)) return;
  // Only the articles still published are kept: the list stays short.
  const live = new Set(newsIndex().map((a) => a.id));
  return game.user.setFlag(MODULE_ID, "newsRead", [...readIds().filter((x) => live.has(x)), id]);
}

/** Article content as HTML: the GM renders it (secrets hidden); a player asks the GM. */
export function loadNews(id) {
  if (game.user.isGM) return newsHtml(id, { gm: true });
  return askGm({ type: "newsRequest", pageId: id });
}

async function newsHtml(id, { gm = false } = {}) {
  const page = newsJournal()?.pages.get(id);
  if (!page || (!gm && !isPublished(page))) return null;
  return docPagesHtml(page);
}

/** GM: an agent opens an article (published pages of the news journal only). */
export async function onNewsRequest({ pageId, userId, reqId }) {
  if (!isActiveGM()) return;
  sendContent(userId, reqId, newsEnabled() ? await newsHtml(pageId) : null);
}

/* -------------------------------------------- */
/*  GM: new article                             */
/* -------------------------------------------- */

/** Text typed in the form as paragraphs (escaped). */
export function textToHtml(text) {
  return String(text ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** "New article": a page added at the top of the news journal, published unless unchecked. */
export async function newArticleDialog() {
  const journal = newsJournal();
  if (!journal) return;
  const data = await DialogV2.wait({
    classes: ["spt-dialog", "spt-news-dialog"],
    window: { title: t("NewsApp.NewTitle", { name: newsName() }), icon: "fas fa-newspaper" },
    position: { width: 460 },
    content: `<div class="spt-phone-form spt-news-form">
        <label>${t("NewsApp.Headline")}<input type="text" name="title" autofocus></label>
        <label>${t("NewsApp.Text")}<textarea name="text" rows="6"></textarea></label>
        <label>${t("NewsApp.Image")}<span class="spt-news-pick"><input type="text" name="img" placeholder="${t("NewsApp.NoImage")}"><button type="button" data-spt-pick><i class="fas fa-image"></i></button></span></label>
        <label class="spt-check"><input type="checkbox" name="publish" checked> ${t("NewsApp.PublishNow")}</label>
      </div>`,
    render: (event, x) => {
      // v13+: (event, dialog); an HTML element is accepted too.
      const root = x?.element ?? x;
      root?.querySelector?.("[data-spt-pick]")?.addEventListener("click", () => {
        const FP = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
        new FP({ type: "image", callback: (path) => (root.querySelector("[name=img]").value = path) }).render(true);
      });
    },
    buttons: [
      {
        action: "ok", label: t("NewsApp.Create"), icon: "fas fa-check", default: true,
        callback: (event, button) => {
          const f = button.form.elements;
          return { title: f.title.value.trim(), text: f.text.value, img: f.img.value.trim(), publish: f.publish.checked };
        }
      },
      { action: "cancel", label: t("Cancel"), icon: "fas fa-xmark", callback: () => false }
    ],
    rejectClose: false
  });
  if (!data?.title) return;
  const img = data.img ? `<p><img src="${esc(data.img)}"></p>` : "";
  const top = Math.min(0, ...journal.pages.contents.map((p) => p.sort));
  await journal.createEmbeddedDocuments("JournalEntryPage", [{
    name: data.title,
    type: "text",
    text: { content: img + textToHtml(data.text), format: 1 },
    sort: top - CONST.SORT_INTEGER_DENSITY,
    flags: { [MODULE_ID]: { news: data.publish } }
  }]);
}

/** GM: the journal's pages changed (news journal only): the players' index follows. */
export function onNewsPageChange(page) {
  if (page?.parent?.id && page.parent.id === newsConfig().journalId) {
    syncNewsIndex();
    rerenderAll();
  }
}

Hooks.once("init", registerNewsSettings);
// A GM coming back: the index catches up with changes made while the module was off.
Hooks.once("ready", syncNewsIndex);
for (const hook of ["createJournalEntryPage", "updateJournalEntryPage", "deleteJournalEntryPage"]) Hooks.on(hook, onNewsPageChange);
// The news journal deleted: the app goes away.
Hooks.on("deleteJournalEntry", (journal) => {
  if (isActiveGM() && journal.id === newsConfig().journalId) setNewsConfig({ journalId: "" });
});
// Articles read: the badges follow on this player's devices.
Hooks.on("updateUser", (user, changes) => {
  if (user.isSelf && changes?.flags?.[MODULE_ID]?.newsRead !== undefined) rerenderAll();
});
