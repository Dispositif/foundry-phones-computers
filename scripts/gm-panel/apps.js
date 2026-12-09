import { t } from "../i18n.js";
import { notesEnabled, setNotesEnabled } from "../notes.js";
import { isPublished, newArticleDialog, newsConfig, newsJournal, newsPages, setNewsConfig, setPublished } from "../newsfeed.js";

/** Apps tab: the news app and the Notes app. */
export const actions = {
  // Apps tab: news.
  newsPublish: async function (event, target) {
    const page = newsJournal()?.pages.get(target.closest("[data-page]")?.dataset.page);
    if (page) await setPublished(page, target.dataset.state === "on");
  },

  newsNew: function () { newArticleDialog(); },
  newsOpenJournal: function () { newsJournal()?.sheet?.render(true); },
  newsOpenPage: function (event, target) {
    const id = target.closest("[data-page]")?.dataset.page;
    newsJournal()?.sheet?.render(true, { pageId: id });
  }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /** Apps tab: the news app (its journal, the media name, the articles published or not). */
  _appsContext() {
    const cfg = newsConfig();
    const journal = newsJournal();
    const journals = [...game.journal.contents].sort((a, b) => a.name.localeCompare(b.name)).map((j) => ({ id: j.id, name: j.name, selected: j.id === journal?.id }));
    const pages = newsPages(journal).map((pg) => ({ id: pg.id, name: pg.name, published: isPublished(pg) }));
    return {
      journals,
      hasJournal: !!journal,
      name: cfg.name ?? "",
      defaultName: t("NewsApp.DefaultName"),
      pages,
      published: pages.filter((p) => p.published).length,
      notesOn: notesEnabled()
    };
  },

  /** Apps tab: the news journal, the media name and the Notes app save on change. */
  _bindApps() {
    // Apps tab: the news journal and the media name save on change.
    this.element.querySelector("select[name=newsJournal]")?.addEventListener("change", (ev) => setNewsConfig({ journalId: ev.target.value }));
    this.element.querySelector("input[name=newsName]")?.addEventListener("change", (ev) => setNewsConfig({ name: ev.target.value.trim() }));
    this.element.querySelector("input[name=notesApp]")?.addEventListener("change", (ev) => setNotesEnabled(ev.target.checked));
  }
};
