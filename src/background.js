import { getSettings, setDefaultGroup, groupMatches } from './common/settings.js';

const NO_GROUP = chrome.tabGroups.TAB_GROUP_ID_NONE;

// Strona nowej karty w Chrome, Brave i Edge.
const NEW_TAB_URL = /^(chrome|brave|edge):\/\/(newtab|new-tab-page)\b|^chrome-search:\/\/local-ntp\b/i;

// Ile czekamy przed decyzją. Przeglądarka sama dopisuje część kart do grup
// (link w nowej karcie, „Nowa karta po prawej”, przywracanie sesji), a
// sessions.onChanged przychodzi chwilę po tabs.onCreated.
const NEW_TAB_DELAY_MS = 60;
const OTHER_TAB_DELAY_MS = 400;
// Karty utworzone w tym oknie czasowym wokół przywrócenia sesji są pomijane.
const RESTORE_WINDOW_MS = 2000;
// Po starcie przeglądarki nie ruszamy kart przywróconych z poprzedniej sesji.
const STARTUP_GRACE_MS = 8000;

const MENU_SET_DEFAULT = 'set-default-group';

// ---------------------------------------------------------------------------
// Start przeglądarki
// chrome.storage.session jest czyszczony przy restarcie przeglądarki, więc
// brak znacznika oznacza świeży start (albo przeładowanie rozszerzenia).

const startedAtPromise = (async () => {
  const { startedAt } = await chrome.storage.session.get('startedAt');
  if (startedAt) return startedAt;
  const now = Date.now();
  await chrome.storage.session.set({ startedAt: now });
  return now;
})();

// ---------------------------------------------------------------------------
// Wykrywanie przywracania zamkniętych kart/okien (Ctrl+Shift+T, historia).
// Zamknięcie karty dodaje wpis do listy ostatnio zamkniętych, przywrócenie
// usuwa wpis. Porównujemy więc kolejne migawki listy.

let lastRestoreAt = 0;

function sessionIds(sessions) {
  return sessions.map((s) => s.tab?.sessionId ?? s.window?.sessionId ?? `t${s.lastModified}`);
}

async function readClosedSnapshot() {
  const { closedSnapshot } = await chrome.storage.session.get('closedSnapshot');
  return closedSnapshot ?? null;
}

async function writeClosedSnapshot() {
  const ids = sessionIds(await chrome.sessions.getRecentlyClosed());
  await chrome.storage.session.set({ closedSnapshot: ids });
  return ids;
}

const closedSnapshotReady = readClosedSnapshot().then((s) => s ?? writeClosedSnapshot());

let sessionsQueue = Promise.resolve();
chrome.sessions.onChanged.addListener(() => {
  const changedAt = Date.now();
  sessionsQueue = sessionsQueue.then(async () => {
    await closedSnapshotReady;
    const before = (await readClosedSnapshot()) ?? [];
    const after = await writeClosedSnapshot();
    const removed = before.filter((id) => !after.includes(id));
    // Gdy lista jest pełna, dodanie nowego wpisu wypycha najstarszy – to nie
    // jest przywrócenie.
    const onlyOldestDropped = removed.length === 1 &&
      removed[0] === before[before.length - 1] && after.length >= before.length;
    if (removed.length > 0 && !onlyOldestDropped) lastRestoreAt = changedAt;
  }).catch((e) => console.warn('sessions.onChanged', e));
});

// ---------------------------------------------------------------------------
// Ostatnio aktywna karta w każdym oknie – żeby wiedzieć, w jakiej grupie był
// użytkownik w chwili naciśnięcia Ctrl+T.

const activeByWindow = new Map(); // windowId -> { current, previous }
const activeReady = (async () => {
  const { activeByWindow: stored } = await chrome.storage.session.get('activeByWindow');
  for (const [id, rec] of Object.entries(stored ?? {})) activeByWindow.set(Number(id), rec);
  const tabs = await chrome.tabs.query({ active: true });
  for (const t of tabs) if (!activeByWindow.has(t.windowId)) activeByWindow.set(t.windowId, { current: t.id, previous: null });
  persistActive();
})();

function persistActive() {
  chrome.storage.session.set({ activeByWindow: Object.fromEntries(activeByWindow) });
}

chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  await activeReady;
  const rec = activeByWindow.get(windowId);
  if (rec?.current === tabId) return;
  activeByWindow.set(windowId, { current: tabId, previous: rec?.current ?? null });
  persistActive();
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  await activeReady;
  activeByWindow.delete(windowId);
  persistActive();
});

// ---------------------------------------------------------------------------
// Karty otwarte linkiem ze strony (link w nowej karcie, target=_blank,
// window.open). Przeglądarka ustawia openerTabId także dla linków z innych
// programów, więc tylko to zdarzenie pozwala je odróżnić.

const linkSources = new Map(); // tabId -> sourceTabId

chrome.webNavigation.onCreatedNavigationTarget.addListener(({ tabId, sourceTabId }) => {
  linkSources.set(tabId, sourceTabId);
  setTimeout(() => linkSources.delete(tabId), 10000);
});

// ---------------------------------------------------------------------------
// Główna logika

chrome.tabs.onCreated.addListener((tab) => {
  handleCreatedTab(tab).catch((e) => console.warn('handleCreatedTab', e));
});

async function handleCreatedTab(tab) {
  const createdAt = Date.now();
  if (tab.incognito || tab.pinned) return;

  await activeReady;
  const rec = activeByWindow.get(tab.windowId);
  // tabs.onActivated dla nowej karty mógł już nadpisać wpis.
  const previousActiveId = rec?.current === tab.id ? rec.previous : rec?.current ?? null;

  const settings = await getSettings();
  if (!settings.enabled) return;

  const win = await chrome.windows.get(tab.windowId).catch(() => null);
  if (!win || win.type !== 'normal') return;

  // Karta otwarta linkiem nie ma jeszcze adresu, więc pusty adres nie oznacza
  // strony nowej karty.
  const isNewTabPage = NEW_TAB_URL.test(tab.pendingUrl || tab.url || '');
  await sleep(isNewTabPage ? NEW_TAB_DELAY_MS : OTHER_TAB_DELAY_MS);

  const current = await chrome.tabs.get(tab.id).catch(() => null);
  if (!current || current.pinned) return;
  // Przeglądarka już przypisała kartę do grupy (link w nowej karcie,
  // „Nowa karta po prawej”, przywrócenie, duplikat) – nie ruszamy.
  if (current.groupId !== NO_GROUP) return;

  if (!isNewTabPage) {
    if (Math.abs(lastRestoreAt - createdAt) < RESTORE_WINDOW_MS) return;
    const startedAt = await startedAtPromise;
    if (!linkSources.has(tab.id) && createdAt - startedAt < STARTUP_GRACE_MS) return;
  }

  const target = await chooseTarget(current, linkSources.get(tab.id), previousActiveId, isNewTabPage);
  if (target === DEFAULT_GROUP) {
    if (settings.defaultGroup) await addToDefaultGroup(current, settings.defaultGroup);
  } else if (target !== NO_GROUP) {
    await addToGroup(current.id, target);
  }
}

const DEFAULT_GROUP = Symbol('default-group');

// Decyduje, dokąd trafia nowa karta: identyfikator istniejącej grupy,
// DEFAULT_GROUP albo NO_GROUP (karta zostaje bez grupy).
async function chooseTarget(tab, linkSourceId, previousActiveId, isNewTabPage) {
  const windowTabs = await chrome.tabs.query({ windowId: tab.windowId });

  if (isNewTabPage) {
    // Po zwinięciu wszystkich grup przeglądarka sama tworzy pustą kartę, bo
    // nie ma żadnej widocznej. Przy zwykłym Ctrl+T to niemożliwe, bo aktywna
    // karta zawsze jest widoczna.
    const collapsed = new Set((await chrome.tabGroups.query({ windowId: tab.windowId, collapsed: true })).map((g) => g.id));
    const others = windowTabs.filter((t) => t.id !== tab.id);
    if (others.length > 0 && others.every((t) => collapsed.has(t.groupId))) return NO_GROUP;

    // Karta otwierająca jest ignorowana, bo przeglądarka może ją ustawiać
    // także przy Ctrl+T. Rozstrzyga pozycja nowej karty.
    const isLast = tab.index === windowTabs.length - 1;
    if (!isLast) {
      // „Nowa karta po prawej” – zostaje tam, gdzie karta po lewej (także bez grupy).
      const left = windowTabs.find((t) => t.index === tab.index - 1);
      return left?.groupId ?? NO_GROUP;
    }
    // Ctrl+T / „+” – grupa karty aktywnej przed otwarciem nowej, inaczej domyślna.
    const previous = windowTabs.find((t) => t.id === previousActiveId && t.id !== tab.id);
    return previous && previous.groupId !== NO_GROUP ? previous.groupId : DEFAULT_GROUP;
  }

  if (linkSourceId != null) {
    // Link otwarty w nowej karcie – zostaje tam, gdzie karta-matka.
    const opener = await chrome.tabs.get(linkSourceId).catch(() => null);
    if (!opener || opener.groupId === NO_GROUP) return NO_GROUP;
    // Grupa matki jest w innym oknie (link otwarty w nowym oknie).
    return opener.windowId === tab.windowId ? opener.groupId : DEFAULT_GROUP;
  }

  // Link z innego programu, zakładka otwarta w nowej karcie itp.
  return DEFAULT_GROUP;
}

async function addToGroup(tabId, groupId) {
  await retry(() => chrome.tabs.group({ groupId, tabIds: [tabId] }));
  await expandGroup(groupId);
}

async function expandGroup(groupId) {
  const group = await chrome.tabGroups.get(groupId).catch(() => null);
  if (group?.collapsed) await retry(() => chrome.tabGroups.update(groupId, { collapsed: false }));
}

// Kolejka per okno, żeby kilka kart otwartych naraz nie utworzyło kilku grup.
const windowQueues = new Map();
function inWindowQueue(windowId, fn) {
  const run = (windowQueues.get(windowId) ?? Promise.resolve()).then(fn, fn);
  windowQueues.set(windowId, run.catch(() => {}));
  return run;
}

function addToDefaultGroup(tab, defaultGroup) {
  return inWindowQueue(tab.windowId, async () => {
    const fresh = await chrome.tabs.get(tab.id).catch(() => null);
    if (!fresh || fresh.groupId !== NO_GROUP) return;
    const existing = await findDefaultGroup(tab.windowId, defaultGroup);
    if (existing) {
      await addToGroup(tab.id, existing.id);
      return;
    }
    const groupId = await retry(() => chrome.tabs.group({ tabIds: [tab.id], createProperties: { windowId: tab.windowId } }));
    await retry(() => chrome.tabGroups.update(groupId, {
      title: defaultGroup.title, color: defaultGroup.color, collapsed: false,
    }));
  });
}

async function findDefaultGroup(windowId, defaultGroup) {
  const groups = await chrome.tabGroups.query({ windowId });
  return groups.find((g) => groupMatches(g, defaultGroup)) ?? null;
}

// ---------------------------------------------------------------------------
// Menu kontekstowe: strona i ikona rozszerzenia

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_SET_DEFAULT,
      title: chrome.i18n.getMessage('menuSetDefault'),
      contexts: ['page', 'action'],
    });
  });
}

chrome.runtime.onInstalled.addListener(createMenus);
chrome.runtime.onStartup.addListener(createMenus);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_SET_DEFAULT) return;
  const target = tab ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!target) return;
  // Karta bez grupy ustawia „Brak grupy” jako grupę domyślną.
  if (target.groupId === NO_GROUP) {
    await setDefaultGroup(null);
    flashBadge('✓', '#1e8e3e', chrome.i18n.getMessage('noGroupSet'));
    return;
  }
  const group = await chrome.tabGroups.get(target.groupId);
  await setDefaultGroup({ title: group.title, color: group.color });
  flashBadge('✓', '#1e8e3e', chrome.i18n.getMessage('defaultGroupSet'));
});

// ---------------------------------------------------------------------------
// Plakietka na ikonie: „OFF”, gdy rozszerzenie jest wyłączone.

let flashTimer = null;

async function refreshBadge() {
  if (flashTimer) return;
  const { enabled } = await getSettings();
  await chrome.action.setBadgeBackgroundColor({ color: '#5f6368' });
  await chrome.action.setBadgeText({ text: enabled ? '' : chrome.i18n.getMessage('badgeOff') });
  await chrome.action.setTitle({ title: chrome.i18n.getMessage('extName') });
}

function flashBadge(text, color, title) {
  clearTimeout(flashTimer);
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
  chrome.action.setTitle({ title });
  flashTimer = setTimeout(() => { flashTimer = null; refreshBadge(); }, 2500);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && 'enabled' in changes) refreshBadge();
});
refreshBadge();

// ---------------------------------------------------------------------------

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Operacje na kartach potrafią chwilowo zawodzić (np. gdy użytkownik
// przeciąga kartę), więc ponawiamy je kilka razy.
async function retry(fn, attempts = 5) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= attempts) throw e;
      await sleep(100 * i);
    }
  }
}
