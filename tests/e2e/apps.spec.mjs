import { expect, test } from "@playwright/test";
import { freshSession } from "./world.mjs";
import { expectPhone, moduleText, openDevice, patchPhone, setModuleSetting } from "./helpers.mjs";

const MOD = "soren-phones-computers";

/**
 * Apps: News (a GM journal, one page = one article, published pages only) and Notes (one note per device).
 */
test.describe.serial("Apps: News and Notes", () => {
  let s;
  let journalId;
  let pages;

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    // A GM-only news journal: a published article with a picture and a secret, an unpublished one.
    ({ journalId, pages } = await s.gm.evaluate(async (MOD) => {
      for (const j of game.journal.filter((j) => j.name === "E2E Herald")) await j.delete();
      const j = await JournalEntry.create({ name: "E2E Herald", ownership: { default: 0 } });
      const created = await j.createEmbeddedDocuments("JournalEntryPage", [
        { name: "Fire at the mill", type: "text", sort: 100, text: { content: '<section class="secret" id="secret-1"><p>GM ONLY <img src="icons/svg/skull.svg"></p></section><p><img src="icons/svg/fire.svg"></p><p>Two missing.</p>' }, flags: { [MOD]: { news: true } } },
        { name: "Not yet", type: "text", sort: 200, text: { content: "<p>Draft</p>" } }
      ]);
      return { journalId: j.id, pages: created.map((p) => p.id) };
    }, MOD));
    await setModuleSetting(s.gm, "newsFeed", { journalId, name: "" }, [s.alice]);
  });

  test.afterAll(async () => {
    await s?.gm.evaluate((MOD) => game.settings.set(MOD, "newsFeed", {}), MOD).catch(() => {});
    await s?.gm.evaluate((MOD) => game.settings.set(MOD, "notesApp", true), MOD).catch(() => {});
    await s?.close();
  });

  const index = (page) => page.evaluate(async () => (await window.spt("newsfeed.js")).newsIndex());

  test("players get the published articles only, with the first image outside secrets", async () => {
    await expect.poll(() => index(s.alice)).toEqual([{ id: pages[0], title: "Fire at the mill", img: "icons/svg/fire.svg" }]);
    expect(await s.alice.evaluate(async () => (await window.spt("newsfeed.js")).newsUnread())).toBe(1);
  });

  test("the article opens inside the device, secrets hidden, and is then read", async () => {
    await openDevice(s.alice, s.aliceDevice.uuid);
    await s.alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance._go("news"));
    const item = s.alice.locator(".spt-news-item").first();
    await expect(item).toContainText("Fire at the mill");
    await expect(s.alice.locator(".spt-news-dot")).toHaveCount(1);
    await item.click();
    const view = s.alice.locator(".spt-news-article");
    await expect(view).toContainText("Two missing.");
    await expect(view).not.toContainText("GM ONLY");
    // The headline reads on the page (Foundry gives headings a theme colour): contrast ratio of at least 4.5.
    const ratio = await view.evaluate((el) => {
      const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const fg = lum(rgb(getComputedStyle(el.querySelector(".spt-news-h")).color));
      const bg = lum(rgb(getComputedStyle(el).backgroundColor));
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    await expect.poll(() => s.alice.evaluate(async () => (await window.spt("newsfeed.js")).newsUnread())).toBe(0);
  });

  test("publishing, unpublishing and the page order follow on the player's side", async () => {
    await s.gm.evaluate(async ({ journalId, id, MOD }) => game.journal.get(journalId).pages.get(id).update({ [`flags.${MOD}.news`]: true, sort: 0 }), { journalId, id: pages[1], MOD });
    await expect.poll(async () => (await index(s.alice)).map((a) => a.title)).toEqual(["Not yet", "Fire at the mill"]);
    expect(await s.alice.evaluate(async () => (await window.spt("newsfeed.js")).newsUnread())).toBe(1);
    await s.gm.evaluate(async ({ journalId, id, MOD }) => game.journal.get(journalId).pages.get(id).setFlag(MOD, "news", false), { journalId, id: pages[1], MOD });
    await expect.poll(async () => (await index(s.alice)).map((a) => a.title)).toEqual(["Fire at the mill"]);
  });

  test("a player asking for an unpublished page gets nothing", async () => {
    const html = await s.alice.evaluate(async (id) => (await window.spt("files.js")).askGm({ type: "newsRequest", pageId: id }), pages[1]);
    expect(html).toBeNull();
  });

  test("nothing published: no News entry in the menu; back with the first published article", async () => {
    const setNews = (on) => s.gm.evaluate(async ({ journalId, id, MOD, on }) => game.journal.get(journalId).pages.get(id).setFlag(MOD, "news", on), { journalId, id: pages[0], MOD, on });
    const entry = s.alice.locator('.spt-menu [data-action="newsApp"]');
    await s.alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance._go("menu"));
    await expect(entry).toHaveCount(1);
    // The entry bears the media name: the default one, then the GM's.
    await expect(entry).toContainText(await moduleText(s.alice, "NewsApp.DefaultName"));
    await setModuleSetting(s.gm, "newsFeed", { journalId, name: "Marlow Herald" }, [s.alice]);
    await expect(entry).toContainText("Marlow Herald");
    await setModuleSetting(s.gm, "newsFeed", { journalId, name: "" }, [s.alice]);
    await setNews(false);
    try {
      await expect.poll(() => index(s.alice)).toEqual([]);
      await expect(entry).toHaveCount(0);
    } finally {
      await setNews(true);
    }
    await expect.poll(async () => (await index(s.alice)).length).toBe(1);
    await expect(entry).toHaveCount(1);
  });

  test("no network: the app shows no connection", async () => {
    await patchPhone(s.gm, s.aliceDevice.uuid, { noSignal: true });
    await expectPhone(s.alice, s.aliceDevice.uuid, { noSignal: true });
    await s.alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance._go("news"));
    await expect(s.alice.locator(".spt-news-off")).toContainText(await moduleText(s.alice, "NewsApp.Offline"));
    await patchPhone(s.gm, s.aliceDevice.uuid, { noSignal: false });
  });

  test("the GM panel's Apps tab lists the journal's pages", async () => {
    await s.gm.evaluate(async () => {
      const { PhonePanel } = await window.spt("gm-panel.js");
      const panel = PhonePanel.instance ?? new PhonePanel();
      await panel._setState({ tab: "apps" });
      if (!panel.rendered) await panel.render(true);
    });
    await expect(s.gm.locator(".spt-gm-apps [data-page]")).toHaveCount(2);
    await expect(s.gm.locator(".spt-gm-apps select[name=newsJournal]")).toHaveValue(journalId);
  });

  test("Vintage: no Apps tab in the GM panel, the panel falls back to Send", async () => {
    // The universe asks for a reload: the panel is drawn again by hand here.
    const redraw = () => s.gm.evaluate(async () => (await window.spt("gm-panel.js")).PhonePanel.instance.render());
    await setModuleSetting(s.gm, "universe", "retro");
    try {
      await redraw();
      await expect(s.gm.locator('#spt-phone-panel [data-action="switchTab"][data-tab="apps"]')).toHaveCount(0);
      await expect(s.gm.locator(".spt-gm-apps")).toHaveCount(0);
      expect(await s.gm.evaluate(async () => (await window.spt("gm-panel.js")).PhonePanel.instance._state.tab)).toBe("send");
    } finally {
      await setModuleSetting(s.gm, "universe", "modern");
      await redraw();
    }
    await expect(s.gm.locator('#spt-phone-panel [data-action="switchTab"][data-tab="apps"]')).toHaveCount(1);
  });

  test("Terminal: News off by default; the GM ticks the option in Edit device, the menu shows them", async () => {
    const uuid = await s.gm.evaluate(async () => (await (await window.spt("devices.js")).createPhone(null, { label: "Office terminal", number: "term-news", model: "desktop" })).uuid);
    const news = (uuid) => s.gm.evaluate(async (uuid) => (await window.spt("newsfeed.js")).hasNews((await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid))), uuid);
    try {
      expect(await news(uuid)).toBe(false);
      // Edit device: the option, unticked; ticked and saved, the terminal has the News.
      const done = s.gm.evaluate(async (uuid) => (await window.spt("dialogs.js")).editPhoneDialog(fromUuidSync(uuid)), uuid);
      const dlg = s.gm.locator(".application").filter({ has: s.gm.locator('input[name="news"]') });
      await expect(dlg.locator('input[name="news"]')).not.toBeChecked();
      await dlg.locator('input[name="news"]').check();
      await dlg.locator('button[data-action="ok"]').click();
      await done;
      await expect.poll(() => news(uuid)).toBe(true);
    } finally {
      await s.gm.evaluate(async (uuid) => fromUuidSync(uuid)?.delete(), uuid).catch(() => {});
    }
  });

  test("Notes: off when unticked; on, the player's note is saved on the device", async () => {
    await setModuleSetting(s.gm, "notesApp", false, [s.alice]);
    expect(await s.alice.evaluate(async (uuid) => (await window.spt("notes.js")).hasNotes((await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid))), s.aliceDevice.uuid)).toBe(false);
    await setModuleSetting(s.gm, "notesApp", true, [s.alice]);
    await s.alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance._go("notes"));
    const area = s.alice.locator("textarea.spt-note");
    await area.fill("Locker 4471");
    await area.blur();
    await expectPhone(s.gm, s.aliceDevice.uuid, { note: "Locker 4471" });
    // Written by the GM: the player sees it.
    await patchPhone(s.gm, s.aliceDevice.uuid, { note: "Call Dunn" });
    await expect(area).toHaveValue("Call Dunn");
  });

  test("Pad Pure: no tabs, a Menu button for the player; News and Notes open from it", async () => {
    await setModuleSetting(s.gm, "notesApp", true, [s.alice]);
    const uuid = await s.gm.evaluate(async () => (await (await window.spt("devices.js")).createPhone(game.actors.getName("Agent Alice"), { label: "Pure pad", number: "pad-pure", model: "pad", theme: "pure" })).uuid);
    try {
      await openDevice(s.alice, uuid);
      const win = s.alice.locator("#spt-player-phone");
      await expect(win.locator(".spt-apptitle")).toBeVisible();
      await expect(win.locator(".spt-dtabs")).toHaveCount(0);
      // The address book is in the menu, not in the list's footer.
      await expect(win.locator(".spt-phone-foot")).toBeVisible();
      await expect(win.locator('.spt-phone-foot [data-action="contacts"]')).toHaveCount(0);
      const menuBtn = win.locator('.spt-phone-top [data-action="menu"]');
      await menuBtn.click();
      await expect(win.locator('.spt-menu [data-action="contacts"]')).toHaveCount(1);
      // The pad's address book keeps its search field (a phone's has none).
      await win.locator('.spt-menu [data-action="contacts"]').click();
      await expect(win.locator(".spt-contact-search input")).toBeVisible();
      await s.alice.evaluate(async (uuid) => {
        const app = (await window.spt("player-phone.js")).PlayerPhone.instance;
        app._state.phoneUuid = uuid;
        app._go("contacts");
      }, s.aliceDevice.uuid);
      await expect(win.locator(".spt-contact-list")).toBeVisible();
      await expect(win.locator(".spt-contact-search")).toHaveCount(0);
      await s.alice.evaluate(async (uuid) => {
        const app = (await window.spt("player-phone.js")).PlayerPhone.instance;
        app._state.phoneUuid = uuid;
        app._go("list");
      }, uuid);
      await menuBtn.click();
      await win.locator('.spt-menu [data-tab="news"]').click();
      await expect(win.locator(".spt-news-item").first()).toContainText("Fire at the mill");
      await expect(win.locator(".spt-apptitle")).toBeVisible();
      await menuBtn.click();
      await win.locator('.spt-menu [data-tab="notes"]').click();
      await expect(win.locator("textarea.spt-note")).toBeVisible();
      await expect(win.locator(".spt-dtabs")).toHaveCount(0);
      // Back to the menu from the screen's title.
      await win.locator('.spt-apptitle [data-action="openMenu"]').click();
      await expect(win.locator(".spt-menu")).toBeVisible();
    } finally {
      await s.gm.evaluate(async (uuid) => fromUuidSync(uuid)?.delete(), uuid).catch(() => {});
    }
  });
});
