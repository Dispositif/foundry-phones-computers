import { MODULE_ID } from "../constants.js";
import { t } from "../i18n.js";
import { FEATURES, feature, featureAvailable, setFeature } from "../features.js";

/** Settings view (gear in the status bar): the module's settings and the advanced features. */
export const actions = {
  // Module settings: a view of the panel instead of the tabs (gear in the status bar).
  openSettings: function () { this._setState({ settingsOpen: !this._state.settingsOpen }); },
  closeSettings: function () { this._setState({ settingsOpen: false }); },
  foundrySettings: function () {
    const sheet = game.settings.sheet ?? new foundry.applications.settings.SettingsConfig();
    sheet.render({ force: true });
  },

  reloadWorld: function () {
    const SC = foundry.applications.settings?.SettingsConfig;
    if (SC?.reloadConfirm) return SC.reloadConfirm({ world: true });
    foundry.utils.debouncedReload();
  }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /** Settings view: the module's own settings (read from their registration) and the advanced features. */
  _settingsContext() {
    const keys = ["universe", "gmLook", "numberPrefix", "ringTimeout", "volume", "team", "gmFloatingButton"];
    // Icons beside some settings and every advanced feature (same icons as the GM tab or the device).
    const ICONS = { team: "fa-user-group", intel: "fa-eye", secure: "fa-shield-halved", jammer: "fa-tower-broadcast", satellite: "fa-satellite" };
    const L = (s) => (s ? game.i18n.localize(s) : "");
    const rows = keys.map((key) => {
      const c = game.settings.settings.get(`${MODULE_ID}.${key}`);
      if (!c) return null;
      const value = game.settings.get(MODULE_ID, key);
      const row = { key, icon: ICONS[key] ?? null, name: L(c.name), hint: L(c.hint), reload: !!c.requiresReload, client: c.scope === "client" };
      if (c.choices) return { ...row, select: true, options: Object.entries(c.choices).map(([v, label]) => ({ value: v, label: L(label), selected: v === value })) };
      if (c.type === Boolean) return { ...row, bool: true, checked: !!value };
      if (c.type === Number && c.range) return { ...row, range: true, value, ...c.range };
      if (c.type === Number) return { ...row, number: true, value };
      return { ...row, text: true, value: value ?? "" };
    }).filter(Boolean);
    const features = FEATURES.filter(featureAvailable).map((k) => ({ key: k, icon: ICONS[k] ?? null, name: t(`Features.${k}`), hint: t(`Features.${k}Hint`), checked: feature(k) }));
    return { rows, features, reloadNeeded: !!this._reloadNeeded };
  },

  /** Settings view: each field saves on change. */
  _bindSettings() {
    // Settings view: each field saves on change.
    for (const el of this.element.querySelectorAll("[data-setting]")) {
      el.addEventListener("change", async () => {
        const key = el.dataset.setting;
        const c = game.settings.settings.get(`${MODULE_ID}.${key}`);
        const value = el.type === "checkbox" ? el.checked : c?.type === Number ? Number(el.value) : el.value;
        if (c?.requiresReload) this._reloadNeeded = true;
        await game.settings.set(MODULE_ID, key, value);
        this.render();
      });
    }
    for (const el of this.element.querySelectorAll("[data-feature]")) {
      el.addEventListener("change", () => setFeature(el.dataset.feature, el.checked));
    }
  }
};
