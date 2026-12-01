// Ustawienia rozszerzenia przechowywane w chrome.storage.sync.
//
// defaultGroup: { title: string, color: string } | null
//   Grupa jest identyfikowana nazwą i kolorem, bo identyfikatory grup
//   zmieniają się po restarcie przeglądarki.

export const COLORS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'];

const DEFAULTS = Object.freeze({ enabled: true, defaultGroup: null });

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  return { enabled: stored.enabled !== false, defaultGroup: normalizeGroup(stored.defaultGroup) };
}

export async function setEnabled(enabled) {
  await chrome.storage.sync.set({ enabled: Boolean(enabled) });
}

export async function setDefaultGroup(group) {
  await chrome.storage.sync.set({ defaultGroup: normalizeGroup(group) });
}

export function normalizeGroup(group) {
  if (!group || !COLORS.includes(group.color)) return null;
  return { title: String(group.title ?? '').trim(), color: group.color };
}

export function groupMatches(group, defaultGroup) {
  return Boolean(defaultGroup) &&
    group.color === defaultGroup.color &&
    (group.title ?? '').trim() === defaultGroup.title;
}
