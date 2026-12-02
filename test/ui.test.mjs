// Popup i strona opcji: tłumaczenia i ustawianie grupy domyślnej.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, makeProfile, removeProfile, inSW, waitFor } from './helpers.mjs';

async function withBrowser(lang, fn) {
  const profile = await makeProfile();
  const ctx = await launch({ profile, lang });
  try {
    await fn(ctx);
  } finally {
    await ctx.close();
    await removeProfile(profile);
  }
}

async function openExtensionPage(ctx, pagePath, windowId) {
  const url = `chrome-extension://${ctx.extensionId}/${pagePath}`;
  await inSW(ctx.sw, (u, w) => chrome.tabs.create({ url: u, windowId: w, active: true }), url, windowId);
  const page = await waitFor(async () => (await ctx.browser.pages()).find((p) => p.url() === url));
  await page.waitForSelector('h1');
  return page;
}

const settings = (ctx) => inSW(ctx.sw, () => chrome.storage.sync.get(null));

test('popup po polsku: lista grup, ustawianie domyślnej i włącznik', async () => {
  await withBrowser('pl', async (ctx) => {
    const windowId = await inSW(ctx.sw, async () => {
      await chrome.storage.sync.set({ enabled: false });
      const tab = await chrome.tabs.create({ url: 'about:blank' });
      const g = await chrome.tabs.group({ tabIds: [tab.id] });
      await chrome.tabGroups.update(g, { title: 'Praca', color: 'red' });
      await chrome.storage.sync.set({ enabled: true });
      return tab.windowId;
    });
    const page = await openExtensionPage(ctx, 'popup/popup.html', windowId);

    assert.equal(await page.$eval('h1', (e) => e.textContent), 'Domyślna grupa kart');
    assert.equal(await page.$eval('#current-default', (e) => e.textContent), 'Brak grupy');
    assert.equal(await page.$eval('#no-group-row .badge', (e) => e.textContent), 'Domyślna');
    await page.waitForFunction(() => document.querySelector('#groups li:not(#no-group-row)')?.textContent.includes('Praca'));

    const button = await page.$('#groups li:not(#no-group-row) button');
    assert.equal(await button.evaluate((e) => e.textContent), 'Ustaw jako domyślną');
    await button.click();
    await waitFor(async () => (await settings(ctx)).defaultGroup);
    assert.deepEqual((await settings(ctx)).defaultGroup, { title: 'Praca', color: 'red' });
    await page.waitForFunction(() => document.querySelector('#groups li:not(#no-group-row) .badge')?.textContent === 'Domyślna');

    await page.click('.switch');
    await waitFor(async () => (await settings(ctx)).enabled === false);
    assert.equal(await waitFor(() => inSW(ctx.sw, () => chrome.action.getBadgeText({}))), 'OFF');

    await page.click('#no-group-row button');
    await waitFor(async () => (await settings(ctx)).defaultGroup === null);
    await page.waitForFunction(() => document.querySelector('#current-default').textContent === 'Brak grupy');
  });
});

test('strona opcji po angielsku: ręczne ustawienie grupy', async () => {
  await withBrowser('en', async (ctx) => {
    const page = await openExtensionPage(ctx, 'options/options.html');
    assert.equal(await page.$eval('h1', (e) => e.textContent), 'Default Tab Group – settings');
    assert.equal(await page.$eval('#manual button', (e) => e.textContent), 'Save');

    await page.type('#title', '  Manual  ');
    await page.click('input[value="green"] + .swatch');
    await page.click('#manual button');
    await waitFor(async () => (await settings(ctx)).defaultGroup);
    assert.deepEqual((await settings(ctx)).defaultGroup, { title: 'Manual', color: 'green' });
    await page.waitForFunction(() => document.querySelector('#current-default').textContent === 'Manual');
  });
});
