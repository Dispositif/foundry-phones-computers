import { isComputer } from "../devices.js";
import { t } from "../i18n.js";
import { NOTE_MAX, noteOf, notesLabel, saveNote } from "../notes.js";
import { showScreen } from "../share.js";
import { esc, nl2br } from "../util.js";
/* Player window: the Notes app (one note per device, saved as it is typed). */

const SAVE_MS = 1200;

/** Methods of the player window (PlayerPhone), mixed into its prototype: `this` is the window. */
export const noteViews = {
  /** Text shown: what is being typed (not saved yet) on this device, else the saved note. */
  _noteText(p) {
    const buf = this._noteBuf;
    if (buf?.uuid !== p.item.uuid) return noteOf(p.phone);
    // Saved: the buffer goes, so a later edit (by the GM, another holder) shows.
    if (buf.text === noteOf(p.phone)) {
      this._noteBuf = null;
      return buf.text;
    }
    return buf.text;
  },

  _renderNotes(p, mine) {
    const top = isComputer(p.phone)
      ? `${this._renderHeader(p, mine)}${this._tabsHtml(p)}`
      : `<header class="spt-phone-top conv">
          <a data-action="openMenu" title="${t("Back")}"><i class="fas fa-chevron-left"></i></a>
          <strong>${esc(notesLabel(p.phone))}</strong>
          <span class="spt-top-actions">${this.gm ? "" : `<a data-action="noteShow" title="${t("Share.ShowScreen")}"><i class="fas fa-eye"></i></a>`}</span>
        </header>`;
    const show = isComputer(p.phone) && !this.gm ? `<a class="spt-note-show" data-action="noteShow" title="${t("Share.ShowScreen")}"><i class="fas fa-eye"></i></a>` : "";
    return `${top}<div class="spt-note-wrap">${show}<textarea class="spt-note" name="note" maxlength="${NOTE_MAX}" placeholder="${t("Notes.Placeholder")}" spellcheck="false">${esc(this._noteText(p))}</textarea></div>`;
  },

  /** Typing: kept in a buffer (re-renders show it), saved after a pause and when the field is left. */
  _bindNote(el, p) {
    const ta = el.querySelector("textarea[name=note]");
    if (!ta || !p) return;
    const uuid = p.item.uuid;
    const flush = () => {
      clearTimeout(this._noteTimer);
      if (this._noteBuf?.uuid !== uuid) return;
      const item = fromUuidSync(uuid);
      const text = this._noteBuf.text;
      // Saved on the device: the buffer goes (unless typing went on), so a later edit by the GM shows.
      if (item) Promise.resolve(saveNote(item, text)).then(() => {
        if (item.isOwner && this._noteBuf?.uuid === uuid && this._noteBuf.text === text) this._noteBuf = null;
      });
    };
    ta.addEventListener("input", () => {
      this._noteBuf = { uuid, text: ta.value };
      clearTimeout(this._noteTimer);
      this._noteTimer = setTimeout(flush, SAVE_MS);
    });
    ta.addEventListener("change", flush);
  },

  /** Re-rendering while typing: the note keeps the focus and the cursor. */
  _keepNoteFocus(content, replace) {
    const old = content.querySelector("textarea[name=note]");
    const focused = !!old && document.activeElement === old;
    const sel = focused ? [old.selectionStart, old.selectionEnd, old.scrollTop] : null;
    replace();
    if (!sel) return;
    const ta = content.querySelector("textarea[name=note]");
    if (!ta) return;
    ta.focus();
    ta.setSelectionRange(sel[0], sel[1]);
    ta.scrollTop = sel[2];
  }
};

export const noteActions = {
  notesApp: function () { this._go("notes"); },
  noteShow: function () {
    const p = this._current();
    const text = p ? this._noteText(p).trim() : "";
    if (text) showScreen(p, notesLabel(p.phone), `<div class="spt-note-shown">${nl2br(text)}</div>`);
  }
};
