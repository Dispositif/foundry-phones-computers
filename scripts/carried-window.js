import { deviceNotice } from "./util.js";
import { t } from "./i18n.js";
import { giveDialog, playerCanGive, playerGiveDialog } from "./dialogs.js";
import { dragByBody, rememberPlace } from "./window-pos.js";

/**
 * What the small carried-device windows (pager, jammer, walkie-talkie) share, as a mixin over
 * ApplicationV2: the device item (this.uuid), "Give…" in the ⋯ menu, the player class (no close
 * button in the bar: the floating button closes it, the GM keeps it), drag by the whole body,
 * the place remembered on close and the window dropped from its class's `windows` map.
 * The subclass sets `this.uuid`, has a static `windows` map, and calls placeOnce at the end of its
 * own _onRender (after its decorations, which change the height).
 */
export const CarriedWindow = (Base) =>
  class extends Base {
    static DEFAULT_OPTIONS = {
      actions: {
        give: function () {
          const item = this.item;
          if (!item) return;
          if (game.user.isGM) return giveDialog(item);
          if (!playerCanGive(item)) return;
          if (!game.users.activeGM) return deviceNotice(t("Net.GmAbsent"), { warn: true });
          playerGiveDialog(item).then((given) => given && this.close({ force: true }));
        }
      }
    };

    /** Class set on the window for a player (the walkie has its own). */
    static PLAYER_CLASS = "spt-device-player";

    get item() {
      return fromUuidSync(this.uuid);
    }

    /** ⋯ menu: "Give…", as on the other carried devices. */
    _getHeaderControls() {
      const controls = super._getHeaderControls();
      controls.push({
        icon: "fas fa-hand-holding-hand",
        label: t("Give.Menu"),
        action: "give",
        visible: function () {
          const item = this.item;
          return !!item && (game.user.isGM || playerCanGive(item));
        }
      });
      return controls;
    }

    _onRender(context, options) {
      super._onRender?.(context, options);
      this.element.classList.toggle(this.constructor.PLAYER_CLASS, !game.user.isGM);
      // The whole device moves the window, except its keys and buttons.
      this.element.classList.add("spt-body-drag");
      dragByBody(this, { screen: true });
    }

    _preClose(options) {
      rememberPlace(this);
      // Forgotten as soon as it starts closing: opening the device again meanwhile (a message coming
      // in) makes a new window instead of rendering this one, which is going away.
      this._forget();
      return super._preClose?.(options);
    }

    _onClose(options) {
      super._onClose?.(options);
      this._forget();
    }

    _forget() {
      const map = this.constructor.windows;
      if (map?.get(this.uuid) === this) map.delete(this.uuid);
    }
  };
