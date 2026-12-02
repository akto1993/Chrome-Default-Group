// Wspólne elementy interfejsu popupu i strony opcji.
import { groupMatches } from './settings.js';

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
  document.documentElement.lang = t('htmlLang');
  document.documentElement.dir = t('@@bidi_dir');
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

// Element „Brak grupy” (grupa domyślna nieustawiona: nowe karty poza grupami zostają bez grupy).
export function noGroupChip() {
  const chip = document.createElement('span');
  chip.className = 'chip';
  const dot = document.createElement('span');
  dot.className = 'dot dot-none';
  const name = document.createElement('span');
  name.className = 'chip-name';
  name.textContent = t('noGroup');
  chip.append(dot, name);
  return chip;
}

// Bieżąca grupa domyślna albo „Brak grupy”.
export function currentDefaultChip(defaultGroup) {
  return defaultGroup ? groupChip(defaultGroup) : noGroupChip();
}

// Wiersze listy wyboru: najpierw „Brak grupy”, potem podane grupy.
// onSelect(groupOrNull) ustawia wybraną pozycję jako domyślną.
export function defaultGroupRows(groups, defaultGroup, onSelect) {
  const row = (chip, isDefault, value) => {
    const li = document.createElement('li');
    li.append(chip);
    if (isDefault) {
      li.classList.add('is-default');
      li.append(Object.assign(document.createElement('span'), { className: 'badge', textContent: t('isDefault') }));
    } else {
      const button = document.createElement('button');
      button.textContent = t('setAsDefault');
      button.addEventListener('click', () => onSelect(value));
      li.append(button);
    }
    return li;
  };
  return [
    Object.assign(row(noGroupChip(), !defaultGroup, null), { id: 'no-group-row' }),
    ...groups.map((g) => row(groupChip(g), groupMatches(g, defaultGroup), { title: g.title, color: g.color })),
  ];
}
