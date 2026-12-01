// Testy zachowania rozszerzenia w Chromium (puppeteer-core + systemowy chromium).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { launch, makeProfile, removeProfile, inSW, startServer, sleep, waitFor, CHROMIUM } from './helpers.mjs';

const DEFAULT = { title: 'Default', color: 'blue' };
const NONE = -1;
let ctx, srv, profile, launchedAt;

before(async () => {
  profile = await makeProfile();
  srv = await startServer();
  launchedAt = Date.now();
  ctx = await launch({ profile });
  await inSW(ctx.sw, (d) => chrome.storage.sync.set({ enabled: true, defaultGroup: d }), DEFAULT);
});

after(async () => {
  await ctx?.close();
  await srv?.close();
  await removeProfile(profile);
});

// --- pomocnicze -----------------------------------------------------------

const sw = (fn, ...args) => inSW(ctx.sw, fn, ...args);
const setEnabled = (v) => sw((v) => chrome.storage.sync.set({ enabled: v }), v);
const getTab = (id) => sw((id) => chrome.tabs.get(id), id);
const groupsIn = (windowId) => sw((w) => chrome.tabGroups.query({ windowId: w }), windowId);
const getGroup = (id) => sw((id) => chrome.tabGroups.get(id), id);

// Nowe okno z jedną kartą bez grupy (rozszerzenie wyłączone na czas przygotowania).
async function freshWindow(path = '/home') {
  await setEnabled(false);
  const win = await sw((url) => chrome.windows.create({ url, focused: true }), srv.base + path);
  await sleep(700);
  await setEnabled(true);
  return { windowId: win.id, tabId: win.tabs[0].id };
}

// Karta otwarta bez włączonego rozszerzenia.
async function quietTab(props) {
  await setEnabled(false);
  const tab = await sw((p) => chrome.tabs.create(p), props);
  await sleep(700);
  await setEnabled(true);
  return tab;
}

async function makeGroup(tabIds, props) {
  return sw(async (ids, p) => {
    const g = await chrome.tabs.group({ tabIds: ids });
    await chrome.tabGroups.update(g, p);
    return g;
  }, tabIds, props);
}

// Symulacja Ctrl+T / „+”: nowa karta z NTP na końcu paska, bez karty otwierającej.
const ctrlT = (windowId) => sw((w) => chrome.tabs.create({ windowId: w, url: 'chrome://newtab/' }), windowId);

const waitGrouped = (tabId) => waitFor(async () => {
  const t = await getTab(tabId);
  return t.groupId !== NONE ? t : null;
}, { timeout: 4000 });

async function defaultGroupsIn(windowId) {
  return (await groupsIn(windowId)).filter((g) => g.title === DEFAULT.title && g.color === DEFAULT.color);
}

async function pageFor(urlPart) {
  const page = await waitFor(async () => (await ctx.browser.pages()).find((p) => p.url().includes(urlPart)));
  await page.waitForSelector('#link', { visible: true });
  return page;
}

// --- testy ------------------------------------------------------------------

test('Ctrl+T w karcie bez grupy tworzy grupę domyślną', async () => {
  const { windowId } = await freshWindow();
  const tab = await ctrlT(windowId);
  const grouped = await waitGrouped(tab.id);
  assert.ok(grouped, 'karta powinna trafić do grupy');
  const group = await getGroup(grouped.groupId);
  assert.equal(group.title, DEFAULT.title);
  assert.equal(group.color, DEFAULT.color);
  assert.equal(group.collapsed, false);
});

test('kolejne karty trafiają do istniejącej grupy domyślnej, bez duplikatów', async () => {
  const { windowId, tabId } = await freshWindow();
  const first = await waitGrouped((await ctrlT(windowId)).id);
  await sw((id) => chrome.tabs.update(id, { active: true }), tabId);
  await sleep(100);
  const tabs = await Promise.all([ctrlT(windowId), ctrlT(windowId), ctrlT(windowId)]);
  for (const t of tabs) assert.equal((await waitGrouped(t.id))?.groupId, first.groupId);
  assert.equal((await defaultGroupsIn(windowId)).length, 1);
});

test('Ctrl+T w karcie z grupy trafia do tej grupy', async () => {
  const { windowId, tabId } = await freshWindow();
  const work = await makeGroup([tabId], { title: 'Work', color: 'red' });
  const tab = await ctrlT(windowId);
  assert.equal((await waitGrouped(tab.id))?.groupId, work);
  assert.equal((await defaultGroupsIn(windowId)).length, 0);
});

test('zwinięta grupa domyślna jest rozwijana po dodaniu karty', async () => {
  const { windowId, tabId } = await freshWindow();
  const other = await quietTab({ windowId, url: srv.base + '/other', active: false });
  const def = await makeGroup([other.id], { ...DEFAULT, collapsed: true });
  await sw((id) => chrome.tabs.update(id, { active: true }), tabId);
  assert.equal((await getGroup(def)).collapsed, true);
  const tab = await ctrlT(windowId);
  assert.equal((await waitGrouped(tab.id))?.groupId, def);
  assert.equal((await waitFor(async () => !(await getGroup(def)).collapsed)), true);
});

test('link otwarty środkowym przyciskiem w grupie zostaje w tej grupie', async () => {
  const { windowId, tabId } = await freshWindow('/grouped-link');
  const work = await makeGroup([tabId], { title: 'Work', color: 'red' });
  const page = await pageFor('/grouped-link');
  await page.click('#link', { button: 'middle' });
  const opened = await waitFor(async () => (await sw((w) => chrome.tabs.query({ windowId: w }), windowId)).find((t) => t.openerTabId === tabId));
  await sleep(700);
  assert.equal((await getTab(opened.id)).groupId, work);
  assert.equal((await defaultGroupsIn(windowId)).length, 0);
});

test('link otwarty środkowym przyciskiem poza grupą zostaje bez grupy', async () => {
  const { windowId, tabId } = await freshWindow('/plain-link');
  const page = await pageFor('/plain-link');
  await page.click('#link', { button: 'middle' });
  const opened = await waitFor(async () => (await sw((w) => chrome.tabs.query({ windowId: w }), windowId)).find((t) => t.openerTabId === tabId));
  assert.ok(opened);
  await sleep(900);
  assert.equal((await getTab(opened.id)).groupId, NONE);
  assert.equal((await defaultGroupsIn(windowId)).length, 0);
});

test('link target=_blank poza grupą zostaje bez grupy', async () => {
  const { windowId, tabId } = await freshWindow('/blank-link');
  const page = await pageFor('/blank-link');
  await page.click('#blank');
  const opened = await waitFor(async () => (await sw((w) => chrome.tabs.query({ windowId: w }), windowId)).find((t) => t.id !== tabId));
  assert.ok(opened);
  await sleep(900);
  assert.equal((await getTab(opened.id)).groupId, NONE);
  assert.equal((await defaultGroupsIn(windowId)).length, 0);
});

test('„Nowa karta po prawej” karty bez grupy zostaje bez grupy', async () => {
  const { windowId, tabId } = await freshWindow('/left');
  await quietTab({ windowId, url: srv.base + '/right', active: false });
  const tab = await sw((w, o) => chrome.tabs.create({ windowId: w, index: 1, url: 'chrome://newtab/', openerTabId: o }), windowId, tabId);
  await sleep(600);
  assert.equal((await getTab(tab.id)).groupId, NONE);
  assert.equal((await defaultGroupsIn(windowId)).length, 0);
});

test('Ctrl+T w karcie bez grupy trafia do grupy domyślnej także, gdy przeglądarka poda kartę otwierającą', async () => {
  const { windowId, tabId } = await freshWindow();
  const tab = await sw((w, o) => chrome.tabs.create({ windowId: w, url: 'chrome://newtab/', openerTabId: o }), windowId, tabId);
  const grouped = await waitGrouped(tab.id);
  assert.ok(grouped);
  assert.equal((await getGroup(grouped.groupId)).title, DEFAULT.title);
});

test('pusta karta utworzona po zwinięciu wszystkich grup zostaje bez grupy', async () => {
  const { windowId, tabId } = await freshWindow();
  const other = await quietTab({ windowId, url: srv.base + '/other', active: false });
  await makeGroup([tabId], { title: 'Work', color: 'red' });
  await makeGroup([other.id], { ...DEFAULT });
  // Stan po zwinięciu grup w interfejsie: wszystkie karty są w zwiniętych grupach,
  // a przeglądarka dodaje na końcu nową kartę.
  await sw(async (w) => {
    for (const g of await chrome.tabGroups.query({ windowId: w })) await chrome.tabGroups.update(g.id, { collapsed: true });
  }, windowId);
  const tab = await ctrlT(windowId);
  await sleep(600);
  assert.equal((await getTab(tab.id)).groupId, NONE);
  const groups = await groupsIn(windowId);
  assert.ok(groups.every((g) => g.collapsed), 'grupy zostają zwinięte');
});

test('„Nowa karta po prawej” karty z grupy trafia do tej grupy', async () => {
  const { windowId, tabId } = await freshWindow('/left-grouped');
  const right = await quietTab({ windowId, url: srv.base + '/right', active: true });
  const work = await makeGroup([tabId], { title: 'Work', color: 'red' });
  // Aktywna jest karta po prawej (bez grupy) – liczy się karta, przy której otwarto nową.
  assert.equal((await getTab(right.id)).active, true);
  const tab = await sw((w) => chrome.tabs.create({ windowId: w, index: 1, url: 'chrome://newtab/' }), windowId);
  assert.equal((await waitGrouped(tab.id))?.groupId, work);
});

test('przywrócona zamknięta karta zostaje bez grupy', async () => {
  const { windowId } = await freshWindow();
  const tab = await quietTab({ windowId, url: srv.base + '/to-restore' });
  await sw((id) => chrome.tabs.remove(id), tab.id);
  await sleep(500);
  await sw(() => chrome.sessions.restore());
  const restored = await waitFor(async () => (await sw(() => chrome.tabs.query({}))).find((t) => t.url.includes('/to-restore')));
  assert.ok(restored);
  await sleep(1200);
  assert.equal((await getTab(restored.id)).groupId, NONE);
});

test('zamknięcie karty tuż przed Ctrl+T nie blokuje przypisania', async () => {
  const { windowId } = await freshWindow();
  const tab = await quietTab({ windowId, url: srv.base + '/to-close' });
  await sw((id) => chrome.tabs.remove(id), tab.id);
  const created = await ctrlT(windowId);
  assert.ok(await waitGrouped(created.id));
});

test('nowe okno dostaje grupę domyślną', async () => {
  const win = await sw(() => chrome.windows.create({ focused: true }));
  const grouped = await waitGrouped(win.tabs[0].id);
  assert.ok(grouped);
  assert.equal((await defaultGroupsIn(win.id)).length, 1);
});

test('wyłączone rozszerzenie niczego nie zmienia', async () => {
  const { windowId } = await freshWindow();
  await setEnabled(false);
  try {
    const tab = await ctrlT(windowId);
    await sleep(800);
    assert.equal((await getTab(tab.id)).groupId, NONE);
  } finally {
    await setEnabled(true);
  }
});

test('bez ustawionej grupy domyślnej Ctrl+T w grupie nadal działa, poza grupą nic się nie dzieje', async () => {
  await sw(() => chrome.storage.sync.set({ defaultGroup: null }));
  try {
    const { windowId, tabId } = await freshWindow();
    const plain = await ctrlT(windowId);
    await sleep(600);
    assert.equal((await getTab(plain.id)).groupId, NONE);
    const work = await makeGroup([tabId], { title: 'Work', color: 'red' });
    await sw((id) => chrome.tabs.update(id, { active: true }), tabId);
    await sleep(100);
    const inGroup = await ctrlT(windowId);
    assert.equal((await waitGrouped(inGroup.id))?.groupId, work);
  } finally {
    await sw((d) => chrome.storage.sync.set({ defaultGroup: d }), DEFAULT);
  }
});

test('link z innego programu trafia do grupy domyślnej', async () => {
  // Poza okresem ochronnym po starcie przeglądarki.
  const wait = 8500 - (Date.now() - launchedAt);
  if (wait > 0) await sleep(wait);
  const { windowId } = await freshWindow();
  const url = `${srv.base}/external${Date.now()}`;
  const child = spawn(CHROMIUM, [`--user-data-dir=${profile}`, url], { stdio: 'ignore' });
  await new Promise((r) => child.on('exit', r));
  const opened = await waitFor(async () => (await sw(() => chrome.tabs.query({}))).find((t) => (t.url || t.pendingUrl).startsWith(url)), { timeout: 8000 });
  assert.ok(opened, 'karta z innego programu powinna się otworzyć w działającej przeglądarce');
  const grouped = await waitGrouped(opened.id);
  assert.ok(grouped);
  assert.equal((await getGroup(grouped.groupId)).title, DEFAULT.title);
  assert.equal(grouped.windowId, windowId);
});
