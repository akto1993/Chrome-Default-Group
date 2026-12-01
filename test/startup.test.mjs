// Przywracanie sesji przy starcie przeglądarki: grupy zostają takie jak były.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launch, makeProfile, removeProfile, inSW, startServer, sleep } from './helpers.mjs';

test('przywrócona sesja zachowuje przypisanie kart do grup', async () => {
  const profile = await makeProfile();
  const srv = await startServer();
  // „Otwórz strony, które były otwarte ostatnio”.
  await mkdir(path.join(profile, 'Default'), { recursive: true });
  await writeFile(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ session: { restore_on_startup: 1 } }));
  try {
    let ctx = await launch({ profile });
    await inSW(ctx.sw, async (base) => {
      await chrome.storage.sync.set({ enabled: false, defaultGroup: { title: 'Default', color: 'blue' } });
      await chrome.tabs.create({ url: base + '/restored' });
      const keep = await chrome.tabs.create({ url: base + '/keep' });
      const g = await chrome.tabs.group({ tabIds: [keep.id] });
      await chrome.tabGroups.update(g, { title: 'Keep', color: 'green' });
      await new Promise((r) => setTimeout(r, 800));
      await chrome.storage.sync.set({ enabled: true });
    }, srv.base);
    await sleep(2500); // zapis sesji
    await ctx.close();

    ctx = await launch({ profile });
    await sleep(3000);
    const { tabs, groups } = await inSW(ctx.sw, async () => ({
      tabs: await chrome.tabs.query({}),
      groups: await chrome.tabGroups.query({}),
    }));
    await ctx.close();

    const restored = tabs.find((t) => t.url.includes('/restored'));
    const keep = tabs.find((t) => t.url.includes('/keep'));
    assert.ok(restored && keep, 'karty powinny zostać przywrócone');
    assert.equal(restored.groupId, -1, 'karta bez grupy zostaje bez grupy');
    assert.equal(groups.find((g) => g.id === keep.groupId)?.title, 'Keep');
    assert.equal(groups.filter((g) => g.title === 'Default').length, 0, 'nie powinna powstać grupa domyślna');
  } finally {
    await srv.close();
    await removeProfile(profile);
  }
});
