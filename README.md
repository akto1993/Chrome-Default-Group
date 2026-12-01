# Domyślna grupa kart

Rozszerzenie do przeglądarek opartych na Chromium (Brave, Edge, Chrome, Chromium), które przypisuje nowe karty do grup:

| Sposób otwarcia karty | Aktywna / źródłowa karta w grupie | Aktywna / źródłowa karta bez grupy |
|---|---|---|
| Ctrl+T, przycisk „+” | ta sama grupa | grupa domyślna |
| Link w nowej karcie, „Nowa karta po prawej” | ta sama grupa | bez grupy |
| Nowe okno | – | grupa domyślna |
| Link z innego programu | grupa domyślna | grupa domyślna |
| Przywrócona karta lub sesja | bez zmian | bez zmian |
| Pusta karta po zwinięciu wszystkich grup | – | bez grupy |

Grupa domyślna jest rozpoznawana po nazwie i kolorze. Jeśli nie ma jej w oknie, zostanie tam utworzona. Zwinięta grupa jest rozwijana po dodaniu karty. Karty przypięte i tryb incognito są pomijane.

Grupę domyślną możesz ustawić w popupie pod ikoną rozszerzenia, na stronie opcji albo z menu kontekstowego strony lub ikony („Ustaw grupę tej karty jako domyślną”). Chromium nie pozwala rozszerzeniom dodawać pozycji do menu kontekstowego samej karty.

## Instalacja

1. Otwórz `brave://extensions` (albo `edge://extensions` lub `chrome://extensions`).
2. Włącz tryb dewelopera.
3. Kliknij „Załaduj rozpakowane” i wskaż katalog `src`.

## Testy

Testy uruchamiają systemowy `chromium` w niewidocznym trybie (`--ozone-platform=headless`):

```bash
npm install
npm test
```

Inną ścieżkę do przeglądarki możesz podać w zmiennej `CHROMIUM_PATH`.
