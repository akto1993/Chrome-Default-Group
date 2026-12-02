import { COLORS, getSettings, setEnabled, setDefaultGroup } from '../common/settings.js';
import { applyI18n, currentDefaultChip, defaultGroupRows, colorName, COLOR_HEX } from '../common/ui.js';

const $ = (id) => document.getElementById(id);

function buildColorPicker() {
  $('colors').replaceChildren(...COLORS.map((color, i) => {
    const label = document.createElement('label');
    label.title = colorName(color);
    const input = Object.assign(document.createElement('input'), {
      type: 'radio', name: 'color', value: color, checked: i === 0,
    });
    input.setAttribute('aria-label', colorName(color));
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = COLOR_HEX[color];
    label.append(input, swatch);
    return label;
  }));
}

// Grupy ze wszystkich zwykłych okien, bez powtórzeń nazwa+kolor.
async function openGroups() {
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  const seen = new Set();
  const result = [];
  for (const win of windows) {
    for (const group of await chrome.tabGroups.query({ windowId: win.id })) {
      const key = `${group.color}\u0000${group.title ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(group);
    }
  }
  return result;
}

async function render() {
  const settings = await getSettings();
  $('enabled').checked = settings.enabled;

  $('current-default').replaceChildren(currentDefaultChip(settings.defaultGroup));

  const groups = await openGroups();
  $('groups').replaceChildren(...defaultGroupRows(groups, settings.defaultGroup, setDefaultGroup));
  $('no-groups').hidden = groups.length > 0;
}

async function fillFormFromSettings() {
  const { defaultGroup } = await getSettings();
  if (!defaultGroup) return;
  $('title').value = defaultGroup.title;
  const radio = document.querySelector(`input[name="color"][value="${defaultGroup.color}"]`);
  if (radio) radio.checked = true;
}

applyI18n();
buildColorPicker();
fillFormFromSettings();

$('enabled').addEventListener('change', (e) => setEnabled(e.target.checked));
$('manual').addEventListener('submit', async (e) => {
  e.preventDefault();
  const color = document.querySelector('input[name="color"]:checked')?.value;
  await setDefaultGroup({ title: $('title').value, color });
});

chrome.storage.onChanged.addListener(render);
chrome.tabGroups.onCreated.addListener(render);
chrome.tabGroups.onUpdated.addListener(render);
chrome.tabGroups.onRemoved.addListener(render);
render();
