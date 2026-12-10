import { moduleVersion } from "../constants.js";
import { attOn, callsOn, displayName, hasSignal, inboxOf, isComputer, isSatellite, isSecure, modelOf, msgOn, phoneImages, shownTheme, themeLabel } from "../devices.js";
import { frameKind } from "../frames.js";
import { t } from "../i18n.js";
import { hasNews, newsName, newsUnread } from "../newsfeed.js";
import { hasNotes, notesLabel } from "../notes.js";
import { bankName, hasBank } from "../bank.js";
import { operatorName } from "../names.js";
import { esc } from "../util.js";
/* Player window: the device's general menu (smartphone and Pad Pure: Menu button in the header; mobile: the keypad's middle key). */

/** Methods of the player window (PlayerPhone), mixed into its prototype: `this` is the window. */
export const menuViews = {
  /** Phones only (no computer, no landline): the menu has something to offer. */
  _hasMenu(p) {
    return !!p && !!modelOf(p.phone).menu;
  },

  /** Comm pebble, Neural HUD and pads: the address book lives in the menu only (no button in the list). */
  _contactsInMenu(p) {
    return ["pebble", "neural", "pad"].includes(p?.phone.model) && this._hasMenu(p);
  },

  /** Pad, Pure look: no tabs, a Menu button in the header like the smartphone (the slates keep their keys and tabs). */
  _padMenu(p) {
    return p?.phone.model === "pad" && frameKind(p.phone) === "pad";
  },

  /** Menu button badge: unread news and money received not seen yet. */
  _menuBadge(p = this._current()) {
    const n = (p && hasNews(p.phone) ? newsUnread() : 0) + (this._bankCount?.(p) ?? 0);
    return n ? ` <span class="spt-badge">${n}</span>` : "";
  },

  _renderMenu(p) {
    // Tablet (field slate: the middle key; Pad Pure: the Menu button): Messages, Files, News and Notes open its screens.
    const tablet = p.phone.model === "pad";
    const items = [
      { action: tablet ? "dtab" : "back", tab: tablet ? "inbox" : null, icon: msgOn(p.phone) ? "fa-comment" : "fa-phone", label: msgOn(p.phone) && callsOn(p.phone) ? t("Menu.MessagesCalls") : msgOn(p.phone) ? t("Menu.Messages") : t("Menu.Calls") },
      tablet ? { action: "dtab", tab: "files", icon: "fa-folder", label: t("Files.Tab") } : null,
      hasNews(p.phone) ? { action: tablet ? "dtab" : "newsApp", tab: tablet ? "news" : null, icon: "fa-newspaper", label: `<span class="spt-menu-name">${esc(newsName())}</span>`, badge: this._newsBadge() } : null,
      hasBank(p.phone) ? { action: "bankApp", icon: "fa-building-columns", label: `<span class="spt-menu-name">${esc(bankName())}</span>`, badge: this._bankBadge(p) } : null,
      hasNotes(p.phone) ? { action: tablet ? "dtab" : "notesApp", tab: tablet ? "notes" : null, icon: "fa-note-sticky", label: notesLabel(p.phone) } : null,
      this._canEditContacts(p) ? { action: "contacts", icon: "fa-address-book", label: t("Contacts.Title") } : null,
      p.phone.model === "smartphone" ? { action: "images", icon: "fa-images", label: t("Menu.Images") } : null,
      { action: "info", icon: "fa-circle-info", label: t("Menu.Info") },
      // No window header on the comm pebble and the Neural HUD, slates use their keys: "Give…" lives here.
      this._giveInMenu() && this._canGive() ? { action: this.gm ? "gmGive" : "playerGive", icon: "fa-hand-holding-hand", label: t("Give.Menu") } : null,
      // Pad Pure: the Menu button takes the power button's place, as on the smartphone.
      this.gm || !(modelOf(p.phone).powerMenu || this._padMenu(p)) ? null : { action: "menuPowerOff", icon: "fa-power-off", label: t("PowerOff") },
      this.gm ? null : { action: "playerGuide", icon: "fa-circle-question", label: t("Guide.Title") }
    ].filter(Boolean);
    const rows = items
      .map((i) => `<li data-action="${i.action}"${i.tab ? ` data-tab="${i.tab}"` : ""}><i class="fas ${i.icon}"></i><span>${i.label}${i.badge ?? ""}</span></li>`)
      .join("");
    return `<header class="spt-phone-top conv">
        <a data-action="back" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
        <strong>${t("Menu.Title")}</strong><span></span>
      </header>
      <ul class="spt-menu">${rows}</ul>`;
  },

  /** Images app: every image sent or received by message, newest first (built from the history, nothing stored). */
  _renderImages(p) {
    const tiles = phoneImages(p.phone, { includePending: this.gm })
      .map((e) => `<img class="spt-gallery-img" src="${esc(e.att.src)}" data-action="photo" data-id="${esc(e.id ?? String(e.t))}" title="${esc(displayName(p.phone, e.with))}" loading="lazy">`)
      .join("");
    return `<header class="spt-phone-top conv">
        <a data-action="openMenu" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
        <strong>${t("Menu.Images")}</strong><span></span>
      </header>
      ${tiles ? `<div class="spt-gallery">${tiles}</div>` : `<p class="spt-phone-empty">${t("Menu.NoImage")}</p>`}`;
  },

  /** One image of the gallery, on the screen: show it to the other PCs, or open it full screen. */
  _renderPhoto(p) {
    const e = phoneImages(p.phone, { includePending: this.gm }).find((x) => (x.id ?? String(x.t)) === this._state.key);
    if (!e) return this._renderImages(p);
    const id = esc(e.id ?? String(e.t));
    const show = this.gm ? "" : `<a data-action="showEntry" data-id="${id}" title="${t("Share.ShowScreen")}"><i class="fas fa-eye"></i></a>`;
    return `<header class="spt-phone-top conv">
        <a data-action="photoBack" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
        <strong>${esc(displayName(p.phone, e.with))}</strong>
        <span class="spt-top-actions">${show}</span>
      </header>
      <div class="spt-photo"><img src="${esc(e.att.src)}" data-att-img="${esc(e.att.src)}" title="${t("Enlarge")}"></div>`;
  },

  /** About this device: what it is, its number, its operator and network. */
  _renderInfo(p) {
    const ph = p.phone;
    const net = hasSignal(ph) && game.users.activeGM;
    const rows = [
      // The module's version as the phone's model number, then its look.
      [t("Menu.Type"), `${`${modelOf(ph).label} ${moduleVersion()}`.trim()} · ${themeLabel(shownTheme(ph.theme, ph.model), ph.model)}`],
      [t("Menu.Name"), ph.label],
      [t("Menu.Number"), ph.number],
      [t("Menu.Operator"), operatorName(ph)],
      [t("Menu.Network"), net ? t("Net.Signal") : t("Net.NoSignalShort")],
      isSatellite(ph) ? [t("Satellite.Signal"), t("Menu.Yes")] : null,
      // Options of the device: its messaging (computer family: available, locked or none) and calls.
      isComputer(ph) ? [t("Menu.Messages"), { on: t("Menu.Yes"), locked: t("Form.Inbox_locked"), none: t("Menu.No") }[inboxOf(ph)] ?? t("Menu.Yes")] : null,
      modelOf(ph).callOption ? [t("Menu.Calls"), callsOn(ph) ? t("Menu.Yes") : t("Menu.No")] : null,
      modelOf(ph).attOption ? [t("Form.Attachments"), attOn(ph) ? t("Menu.Yes") : t("Menu.No")] : null,
      isSecure(ph) ? [t("Menu.Security"), t("Secure.Device")] : null
    ].filter((r) => r && r[1]);
    return `<header class="spt-phone-top conv">
        <a data-action="openMenu" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
        <strong>${t("Menu.Info")}</strong><span></span>
      </header>
      <dl class="spt-info">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
  }
};
