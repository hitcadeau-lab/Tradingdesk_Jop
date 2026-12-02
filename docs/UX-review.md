# UX-review Tradingdesk

Bekeken met de blik van een ervaren UX-designer: elke pagina op desktop (1440 px) en mobiel (390 px), met voorbeelddata. Uitgangspunt is de werkwijze uit *Range Trading 101*: **zondag voorbereiden, door de week wachten tot de koers bij je levels komt, dan pas handelen, en daarna eerlijk evalueren.** Het platform moet die discipline makkelijker maken, niet afleiden.

## Principes

1. **Volg de werkwijze.** Voorbereiden → handelen → evalueren → leren. De navigatie, de startpagina en de volgorde op elke pagina volgen die lijn.
2. **Eén ding tegelijk.** Per scherm één hoofdvraag ("waar zit de koers in zijn range?", "is deze setup speelbaar?", "verdien ik geld als ik me aan de regels houd?"). Details mogen er zijn, maar ingeklapt.
3. **Minder emotie.** Geen schreeuwende kleuren als het niet hoeft, neutrale candles als optie, waarschuwingen alleen als ze ertoe doen (weekverlies, trades op).
4. **Snel invoeren, rustig beslissen.** Wat je vaak doet (checklist, plan, alerts) kost één tik. Beslissingen krijgen uitleg in gewone taal.
5. **Werkt overal.** Ook op een telefoon: geen horizontaal scrollende pagina, knoppen groot genoeg.

## Bevindingen en wat er is gedaan

| # | Bevinding | Impact | Status |
|---|---|---|---|
| 1 | **Mobiel valt de bovenbalk uit elkaar**: menu-items lopen van het scherm, knoppen staan door elkaar. | Hoog | ✅ Bovenbalk in twee rijen; het menu scrolt opzij; "+ Nieuwe trade" wordt een compacte "+". |
| 2 | **Het menu volgt de werkwijze niet** (Week, Markt, Trades, Portfolio, Leerschool, Notifier, Advise, Backtest door elkaar). | Hoog | ✅ Gegroepeerd en geordend: *Week · Markt* │ *Notifier · Advise · Trades* │ *Portfolio · Backtest* │ *Leerschool*, met uitleg bij hover. |
| 3 | **De leidraad (Week) is niet het startpunt**; de app opende op Markt. | Middel | ✅ De app en het logo openen nu de Week. |
| 4 | **De Week-pagina was te uitgebreid** (vijf stappen, veel tekst). | Hoog | ✅ Eén grote dagchart met de range zoals Camille hem tekent, een watchlist, en per pair alleen plan, focus en alerts. Nieuws en doelen zijn ingeklapt. De week-wissel is weg: je ziet altijd de week waar je mee bezig bent. |
| 5 | **Portfolio: 17 even grote tegels**, vaak met nullen; het belangrijkste valt niet op. | Middel | ✅ Vier hoofdgetallen groot (saldo, net PnL, expectancy, win rate), de rest onder "Alle statistieken". |
| 6 | **De checklist bestaat uit 8 uitklaplijsten**: traag, en je ziet je antwoorden niet in één oogopslag. | Hoog (wordt bij elke trade gebruikt) | ✅ Elke vraag heeft knoppen: één tik per antwoord, groen of rood direct zichtbaar. Nog een keer tikken maakt hem leeg. |
| 7 | **Twee rode tellers** (Notifier en de bel) zonder uitleg. | Laag | ✅ Uitleg bij hover: "Nieuwe setups" en "Ongelezen meldingen". |
| 8 | Groen/rood geeft emotie (TA 101). | Laag | ✅ Instelling: neutrale candles (wit/grijs) in alle grafieken. |

## Op de lijst (nog niet gedaan)

Kleiner of meer werk; dit zijn de logische volgende stappen.

1. **Nieuwe trade in stappen** (checklist → levels → bevestigen), met de grafiek naast de levels in plaats van eronder. Het formulier is nu één lange pagina van ruim 2.600 px.
2. **Notifier-instellingen naar Instellingen.** De pagina gaat nu over meldingen én over configuratie; die laatste gebruik je zelden.
3. **Trades-lijst: snelle filters** (Open / Gesloten / Alles) als knoppen in plaats van uitklaplijsten, en de dubbele "+ Nieuwe trade"-knop weg.
4. **Eén taal per begrip.** Nu wisselt het tussen Engels en Nederlands ("Win rate", "Breakdown per pair", "Journal", "Plan adherence"). Kies per term één woord en gebruik dat overal.
5. **Lege toestanden met een volgende stap.** Bijvoorbeeld "Nog geen gesloten trades" → met een knop naar je open trades of de Notifier.
6. **Toetsenbord.** Sneltoetsen voor de hoofdpagina's (W, M, N, T, P) en Esc om dialogen te sluiten.

## Zo is getest

- Alle pagina's openen zonder fouten in de browser (desktop en 390 px breed); geen horizontale scroll op mobiel.
- Checklist: antwoorden kiezen, wijzigen en leegmaken werkt; de score (x/8) en groen/rood volgen direct; opslaan bewaart dezelfde waarden als voorheen.
- Portfolio: de hoofdgetallen kloppen met de berekening; "Alle statistieken" klapt open.
