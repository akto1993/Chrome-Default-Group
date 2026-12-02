import { getSettings, setEnabled, setDefaultGroup } from '../common/settings.js';
import { applyI18n, currentDefaultChip, defaultGroupRows } from '../common/ui.js';

const $ = (id) => document.getElementById(id);

async function render() {
  const settings = await getSettings();
  $('enabled').checked = settings.enabled;
  document.body.classList.toggle('disabled', !settings.enabled);

  $('current-default').replaceChildren(currentDefaultChip(settings.defaultGroup));

  const groups = await chrome.tabGroups.query({ windowId: chrome.windows.WINDOW_ID_CURRENT });
  $('groups').replaceChildren(...defaultGroupRows(groups, settings.defaultGroup, setDefaultGroup));
  $('no-groups').hidden = groups.length > 0;
}

applyI18n();
$('enabled').addEventListener('change', (e) => setEnabled(e.target.checked));
$('open-options').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
  window.close();
});
chrome.storage.onChanged.addListener(render);
chrome.tabGroups.onCreated.addListener(render);
chrome.tabGroups.onUpdated.addListener(render);
chrome.tabGroups.onRemoved.addListener(render);
render();
