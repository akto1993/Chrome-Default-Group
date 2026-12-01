// Wspólne elementy interfejsu popupu i strony opcji.

export const COLOR_HEX = {
  grey: '#5f6368',
  blue: '#1a73e8',
  red: '#d93025',
  yellow: '#f9ab00',
  green: '#1e8e3e',
  pink: '#d01884',
  purple: '#a142f4',
  cyan: '#007b83',
  orange: '#fa903e',
};

export function t(key, substitutions) {
  return chrome.i18n.getMessage(key, substitutions) || key;
}

// Wypełnia elementy z atrybutami data-i18n / data-i18n-title / data-i18n-placeholder.
export function applyI18n(root = document) {
  document.documentElement.lang = chrome.i18n.getUILanguage().startsWith('pl') ? 'pl' : 'en';
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
}

export function colorName(color) {
  return t(`color_${color}`);
}

export function groupLabel(group) {
  return group.title ? group.title : t('untitledGroup');
}

// Element z kolorową kropką i nazwą grupy.
export function groupChip(group) {
  const chip = document.createElement('span');
  chip.className = 'chip';
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.style.background = COLOR_HEX[group.color] ?? COLOR_HEX.grey;
  dot.title = colorName(group.color);
  const name = document.createElement('span');
  name.className = 'chip-name';
  if (!group.title) name.classList.add('muted');
  name.textContent = groupLabel(group);
  chip.append(dot, name);
  return chip;
}
