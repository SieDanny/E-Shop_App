# Simulace zpracování objednávek a expedice

Lokální aplikace v Node.js a Express pro ověření procesu e-shopu. Frontend je vytvořen v čistém HTML, CSS a JavaScriptu bez frameworků.

## Spuštění

```powershell
npm install
npm start

V případě problém us právy
npm.cmd install
npm.cmd start
```

Aplikace běží na `http://localhost:3000`.

## Role

- Zákazník — vytvoření objednávky.
- Banka (simulace) — přijetí nebo zamítnutí platby.
- Logistický pracovník — výběr pracovníka, vychystání, zabalení a předání.
- Log systému — systémové události a fronta avíz.

## Dostupná simulace

- Obnovit ukázková data.
- Posunout čas o 12 hodin.
- Simulovat chybu ukládání.
- Simulovat nedostupné API dopravce.
- Zpozdit vystavení daňového dokladu a vystavit jej ručně.

## Pokrytí procesu

1. Přijetí objednávky a kontrola dostupných zásob.
2. Atomická rezervace dostupného zboží.
3. Potvrzení objednávky a výzva k platbě.
4. Přijetí nebo zamítnutí platby.
5. Upomínka po 12 hodinách a expirace po dalších 12 hodinách.
6. Daňový doklad a výdejka po přijaté platbě.
7. Vychystání, výjimka při chybě zásoby, zabalení a předání.
8. Nedostupné API dopravce, fronta avíz a návrat k přebalení.

## Testy T1–T8

- T1 Happy path — zadané položky, přijatá platba, vychystání, zabalení, předání.
- T2 Nedostupné zboží — žádná rezervace, zrušení nedostupností.
- T3 Zamítnutá platba — rezervace uvolněna.
- T4 Bez platby — upomínka a následná expirace po dvou posunech o 12 hodin.
- T5 Výjimka při vychystání — stav Výjimka a zastavení běžného toku.
- T6 Zpožděný doklad — předání blokované do vystavení dokladu.
- T7 Nedostupné API — potvrzení předání je uloženo a avízo je ve frontě.
- T8 Nepřevzetí dopravcem — zásilka se vrátí ke stavu Čeká na zabalení.

## Přehled zásilek

Záložka „Zásilky“ zobrazí všechny zásilky. Po rozkliknutí zásilky jsou dostupné objednávka, dopravce, trasovací číslo, počet balíků, příjemce, doklad, výdejka, položky a historie objednávky.

Dopravce je také uveden přímo u objednávky logistického pracovníka. Položku fronty avíz vytvoříte zapnutím simulace „Dopravce API nedostupné“ a následným předáním zabalené zásilky.

Data jsou držena pouze v paměti serveru a po restartu aplikace se obnoví výchozí stav. Skutečné e-maily ani externí API nejsou volány.
