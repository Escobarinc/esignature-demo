# eSignature — demo

Ukázkový web pro elektronické podpisy. Vizuální styl inspirovaný [plant-me.cz](https://plant-me.cz),
obsah i produkt (eSignature) jsou vlastní.

## Obsah
- **`index.html`** — landing page (hero, funkce, jak to funguje, ceník, FAQ)
- **`app.html`** — klientský portál: registrace → ověření SMS → nastavení PIN → dokončení, a přihlášení (e-mail → kód → PIN)
- **`dashboard.html`** — aplikace po přihlášení: přehled dokumentů podle stavu, vyhledávání, detail s auditní stopou,
  podpis (nakreslený nebo napsaný) s potvrzením PINem, nahrání nového dokumentu a přidání podepisujících.
  Stav se ukládá v prohlížeči (localStorage).

## Pozn.
Jde o **frontend demo**. Ověřování je simulované (přijme libovolných 6 číslic), žádný backend,
žádné reálné SMS ani ukládání dat. Pro ostrý provoz by se napojila SMS brána a server pro účty a dokumenty.

## Spuštění
Stačí otevřít `index.html` v prohlížeči, nebo navštívit publikovanou verzi přes GitHub Pages.
