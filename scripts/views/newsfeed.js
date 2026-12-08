import { hasSignal, isComputer, skinOf } from "../devices.js";
import { t } from "../i18n.js";
import { hasNews, isNewsRead, loadNews, markNewsRead, newsIndex, newsName, newsUnread } from "../newsfeed.js";
import { openReader, showScreen } from "../share.js";
import { esc } from "../util.js";
/* Player window: the news app (article list and article, read inside the screen). */

/** Methods of the player window (PlayerPhone), mixed into its prototype: `this` is the window. */
export const newsViews = {
  /** Unread articles (badge of the app: menu entry, tab, smartphone menu button). */
  _newsBadge(p = this._current()) {
    const n = p && hasNews(p.phone) ? newsUnread() : 0;
    return n ? ` <span class="spt-badge">${n}</span>` : "";
  },

  /** No network (or no GM to serve the pages): the app shows nothing. */
  _newsOnline(p) {
    return this.gm || (hasSignal(p.phone) && !!game.users.activeGM);
  },

  /** Top of the app: the device's header and tabs on a computer or pad, a title bar on a smartphone. */
  _newsTop(p, mine, back) {
    if (isComputer(p.phone)) return `${this._renderHeader(p, mine)}${this._tabsHtml(p)}`;
    return `<header class="spt-phone-top conv">
        <a data-action="${back}" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
        <strong>${esc(newsName())}</strong><span></span>
      </header>`;
  },

  _renderNews(p, mine) {
    const top = this._newsTop(p, mine, "openMenu");
    if (!this._newsOnline(p)) return `${top}<div class="spt-news spt-news-off"><i class="fas fa-signal"></i><p>${t("NewsApp.Offline")}</p></div>`;
    const items = newsIndex();
    const pc = isComputer(p.phone);
    const dot = (a) => (isNewsRead(a.id) ? "" : `<span class="spt-news-dot" title="${t("NewsApp.Unread")}"></span>`);
    const row = (a, i) => {
      const lead = i === 0;
      const img = a.img ? `<span class="spt-news-img" style="background-image:url('${esc(a.img)}')"></span>` : "";
      return `<li class="spt-news-item ${lead ? "lead" : ""} ${a.img ? "" : "noimg"}" data-action="newsOpen" data-id="${esc(a.id)}">${img}<span class="spt-news-title">${dot(a)}${esc(a.title)}</span></li>`;
    };
    const list = items.length ? `<ul class="spt-news-list">${items.map(row).join("")}</ul>` : `<p class="spt-phone-empty">${t("NewsApp.NoArticle")}</p>`;
    const mast = pc ? `<div class="spt-news-mast">${esc(newsName())}</div>` : "";
    return `${top}<div class="spt-news ${pc ? "site" : "app"}">${mast}${list}</div>`;
  },

  async _openNews(id) {
    this._state.view = "article";
    this._state.news = { id };
    markNewsRead(id);
    this._rerender();
    const html = await loadNews(id);
    if (this._state.news?.id !== id) return;
    this._state.news = { id, html };
    this._rerender();
  },

  /** One article, inside the screen. Back returns to the list. */
  _renderArticle(p, mine) {
    const st = this._state.news;
    const a = newsIndex().find((x) => x.id === st?.id) ?? (this.gm ? { id: st?.id, title: "" } : null);
    if (!a || !this._newsOnline(p)) {
      this._state.view = isComputer(p.phone) ? "list" : "news";
      this._state.news = null;
      return this._renderNews(p, mine);
    }
    const html = st.html;
    const body = html === undefined
      ? `<p class="spt-phone-empty"><i class="fas fa-spinner fa-spin"></i> ${t("Files.Loading")}</p>`
      : html === null
      ? `<p class="spt-phone-empty">${t("NewsApp.Unavailable")}</p>`
      : html;
    const acts = !html ? "" : `<a data-action="newsEnlarge" title="${t("Files.Enlarge")}"><i class="fas fa-expand"></i></a>${this.gm ? "" : `<a data-action="newsShow" title="${t("Share.ShowScreen")}"><i class="fas fa-eye"></i></a>`}`;
    return `<header class="spt-phone-top conv">
        <a data-action="newsBack" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
        <strong>${esc(newsName())}</strong>
        <span class="spt-top-actions">${acts}</span>
      </header>
      <div class="spt-fileview spt-news-article"><h2 class="spt-news-h">${esc(a.title)}</h2>${body}</div>`;
  },

  _newsArticleHtml() {
    const st = this._state.news;
    const a = newsIndex().find((x) => x.id === st?.id);
    return st?.html ? `<h2 class="spt-news-h">${esc(a?.title ?? "")}</h2><div class="spt-doc">${st.html}</div>` : "";
  }
};

/** Actions of the player window for the news app (merged into PlayerPhone.DEFAULT_OPTIONS.actions). */
export const newsActions = {
  newsApp: function () { this._go("news"); },
  newsOpen: function (event, target) { this._openNews(target.dataset.id); },
  newsBack: function () {
    const p = this._current();
    this._state.news = null;
    this._go(p && isComputer(p.phone) ? "list" : "news");
  },
  newsShow: function () {
    const p = this._current();
    const html = this._newsArticleHtml();
    if (p && html) showScreen(p, newsName(), html);
  },
  newsEnlarge: function () {
    const p = this._current();
    const html = this._newsArticleHtml();
    if (p && html) openReader(newsName(), html, skinOf(p.phone));
  }
};
