import { getSettings, setEnabled, setDefaultGroup, groupMatches } from '../common/settings.js';
import { applyI18n, groupChip, t } from '../common/ui.js';

const $ = (id) => document.getElementById(id);

async function render() {
  const settings = await getSettings();
  $('enabled').checked = settings.enabled;
  document.body.classList.toggle('disabled', !settings.enabled);

  const current = $('current-default');
  current.replaceChildren(settings.defaultGroup
    ? groupChip(settings.defaultGroup)
    : Object.assign(document.createElement('span'), { className: 'muted', textContent: t('noDefaultGroup') }));
  $('clear').hidden = !settings.defaultGroup;

  const groups = await chrome.tabGroups.query({ windowId: chrome.windows.WINDOW_ID_CURRENT });
  const list = $('groups');
  list.replaceChildren(...groups.map((group) => {
    const li = document.createElement('li');
    li.append(groupChip(group));
    if (groupMatches(group, settings.defaultGroup)) {
      li.classList.add('is-default');
      li.append(Object.assign(document.createElement('span'), { className: 'badge', textContent: t('isDefault') }));
    } else {
      const button = document.createElement('button');
      button.textContent = t('setAsDefault');
      button.addEventListener('click', () => setDefaultGroup({ title: group.title, color: group.color }));
      li.append(button);
    }
    return li;
  }));
  $('no-groups').hidden = groups.length > 0;
}

applyI18n();
$('enabled').addEventListener('change', (e) => setEnabled(e.target.checked));
$('clear').addEventListener('click', () => setDefaultGroup(null));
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
