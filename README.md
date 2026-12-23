# Zakgeld

[![Tests](https://github.com/dsgepers/zakgeld/actions/workflows/test.yml/badge.svg)](https://github.com/dsgepers/zakgeld/actions/workflows/test.yml)
[![HACS and Hassfest validation](https://github.com/dsgepers/zakgeld/actions/workflows/validate.yml/badge.svg)](https://github.com/dsgepers/zakgeld/actions/workflows/validate.yml)

Pocket money accounts for children in Home Assistant, with a mobile payment
terminal and NFC support. Requires **Home Assistant 2026.12.3 or newer**. The terminal and integration configuration support English, Dutch, German, Spanish and French. Automatic follows Home Assistant and falls back to English for unsupported languages.

Install as a **custom integration** through HACS / Marketplace. Maintainer
instructions for a later default-catalog submission are in
[the HACS submission guide](docs/hacs-submission.md).

Een eigen pinterminal voor het zakgeld van je kinderen, in Home Assistant. Gebouwd voor een telefoon in portretstand, met rekeningkeuze, saldo, numeriek toetsenbord, bijschrijven, pinnen en NFC.

De repository heet nu **`dsgepers/zakgeld`**. De eerdere GitHub-URL verwijst door; de Home Assistant-integratiedomeinnaam blijft `zakgeld`, zodat rekeningen en NFC-automatiseringen behouden blijven.

## Installeren

Ondersteund vanaf **Home Assistant 2026.12.3**.

### HACS / Marketplace

Voeg `https://github.com/dsgepers/zakgeld` toe als **aangepaste repository**, categorie **Integratie**. Download **Zakgeld**. Herstart Home Assistant als daarom wordt gevraagd.

Ga naar **Instellingen → Apparaten & diensten → Integratie toevoegen → Zakgeld**. Vul de naam, valuta en het beginsaldo in. Herhaal voor ieder kind. De standaardvaluta komt uit Home Assistant, met EUR als terugval.

Na de eerste rekening verschijnt **Zakgeld** automatisch in de zijbalk, op `/zakgeld`. Vernieuw de pagina als de zijbalk nog niet is bijgewerkt. Dit is een eigen dashboardpagina; een Lovelace-kaart of extra frontend-download is niet nodig.

De rekeningen staan onder **Instellingen → Apparaten & diensten → Integraties → Zakgeld**. Herstart Home Assistant na een update om de bijgewerkte integratiecode en het nieuwe dashboard te laden. Een open dashboard haalt de nieuwe paneelversie op wanneer Home Assistant opnieuw verbindt; herlaad de pagina als de app nog de oude versie toont.

### Handmatig

Kopieer `custom_components/zakgeld` naar de map `custom_components` van je Home Assistant-configuratie. Herstart en voeg vervolgens de integratie toe.

## Gebruiken

1. Kies een kind in de terminal.
2. Vul een bedrag in en kies **Afschrijven** of **Bijschrijven**.
3. Druk op **Bedrag pinnen** of **Geld bijschrijven**.

Het scherm speelt bij pinnen een groen vinkje af en bij bijschrijven een opstijgende munt. Bij onvoldoende saldo verschijnt een rood kruis met een korte schudbeweging en blijft het saldo gelijk. Na 2,8 seconden verschijnt het gewone scherm weer. Dit werkt ook voor transacties via NFC. Bij de toegankelijkheidsinstelling voor minder beweging blijft de bevestiging stil staan. De laatste 100 transacties worden per kind bewaard; de geschiedenis-overlay toont ze in een apart venster. Saldo en transacties blijven bewaard na herstart en zitten in een normale Home Assistant-configuratiebackup.

Op een telefoon vult de terminal de beschikbare ruimte onder de bovenbalk. De transactiegeschiedenis open je met het geschiedenisicoon rechtsboven; de lijst verschijnt als overlay en sluit met het kruisje, Escape of een tik erbuiten. Tijdens een klaargezette betaling staat links **Wachten op NFC** met een aftellende klok, en rechts een kruisicoon om te annuleren. De twee knoppen delen de rij in een verhouding van 2:1.

De valuta wordt gekozen bij het aanmaken van een rekening. Deze kan daarna niet worden omgezet: er is geen wisselkoersconversie. EUR heeft twee decimalen; valuta zoals JPY en KWD gebruiken hun eigen precisie.

## Dashboardtaal

Open bij een kind **Instellingen → Apparaten & diensten → Integraties → Zakgeld → Configureren → Dashboardtaal**. Deze instelling geldt voor het **gedeelde dashboard van alle kinderen** en wordt op de Home Assistant-server bewaard.

Kies **English**, **Nederlands**, **Deutsch**, **Español**, **Français** of **Automatisch (Home Assistant)**. Automatisch volgt de taal van de Home Assistant-interface, inclusief regionale varianten zoals `de-DE` en `es-MX`. Is de taal niet ondersteund of niet ingesteld, dan gebruikt het dashboard **Engels**. Een expliciete taalkeuze heeft voorrang op Home Assistant en op de taal van de telefoon.

Bedragen, datums, het decimaalteken, de geschiedenis, knoppen, NFC-status en meldingen gebruiken de gekozen taal. De configuratieschermen, entiteiten en acties volgen de gewone Home Assistant-taal. Een wijziging van de dashboardtaal is binnen enkele seconden zichtbaar en verandert geen saldi of klaargezette betalingen.

## NFC

Stel bij **Instellingen → Tags** een tag in via de Home Assistant Companion-app of gebruik een NFC-lezer die het Home Assistant-event `tag_scanned` verstuurt. Open daarna de opties van de Zakgeld-integratie van het kind en kies de tag bij **NFC-tag**. De dropdown toont de namen uit het Home Assistant-tagoverzicht. Elk kind heeft een eigen tagkeuze; één tag kan aan maximaal één kind tegelijk worden gekoppeld. Kies **Geen tag** om de directe koppeling te wissen. Voeg nieuwe tags toe of wijzig hun naam via **Instellingen → Tags** en open daarna de opties opnieuw. Een eerder ingestelde, niet-geregistreerde tag-ID blijft behouden.

Kies in de terminal dat kind, vul bedrag en richting in en druk op **Klaarzetten voor NFC**. Scan binnen vijf minuten de tag om de transactie uit te voeren. Het bedrag wordt na succes gewist. Een tweede scan kan dezelfde opdracht daardoor niet opnieuw uitvoeren. Zonder klaargezet bedrag kan een scan geen geld boeken. Een afgewezen opname blijft tot de vervaltijd klaarstaan.

### Alleen NFC-betalingen

Open bij het gewenste kind **Instellingen → Apparaten & diensten → Integraties → Zakgeld → Configureren** en schakel **Alleen NFC-betalingen** in. De instelling staat standaard uit en geldt per kind, voor zowel bijschrijven als afschrijven.

De hoofdknop in de terminal heet dan **Bevestig bedrag**. Deze zet het gekozen bedrag klaar zonder het saldo te veranderen. De terminal toont **Wachten op NFC**, met het bevestigde bedrag en de richting. Het bedrag en de richting blijven vaststaan totdat je de NFC-tag scant, op **Annuleren** drukt of de vijf minuten zijn verstreken. Er staat in deze modus geen knop **Nu uitvoeren** in het dashboard.

Met **Annuleren** wis je de klaargezette betaling; het saldo en de transactiegeschiedenis blijven gelijk. Annuleren is ook beschikbaar bij klaargezette betalingen in de gewone modus. Na een geslaagde scan verschijnt de bestaande betaalanimatie en is de opdracht gewist.

Je bestaande NFC-automatisering met de knop **Transactie uitvoeren** of de actie `zakgeld.execute` blijft werken. De instelling stuurt de terminal: gewone Home Assistant-acties voor automatiseringen, zoals automatisch zakgeld bijschrijven, blijven beschikbaar. Je kunt dus ook je eigen NFC-automatisering gebruiken zonder een tag rechtstreeks aan de integratie te koppelen.

Een opdracht hoort bij de rekening en is gedeeld tussen ingelogde apparaten. Een nieuwe opdracht voor hetzelfde kind vervangt de vorige. De terminal toont de klaargezette opdracht en het resultaat ook wanneer de NFC-scan op een ander apparaat plaatsvindt.

### Zelf automatiseren

Elke rekening heeft een saldosensor en een knop **Transactie uitvoeren**. Het `account_id` staat in de attributen van de saldosensor (en is de config-entry-ID). Je kunt de knop gebruiken in een eigen tagautomatisering in plaats van de directe tagkoppeling.

Klaarzetten:

```yaml
action: zakgeld.prepare
data:
  account_id: JOUW_ACCOUNT_ID
  amount: '2.50'
  direction: withdraw
```

Uitvoeren via een automatie of NFC:

```yaml
action: zakgeld.execute
data:
  account_id: JOUW_ACCOUNT_ID
```

Een klaargezette betaling annuleren:

```yaml
action: zakgeld.cancel
data:
  account_id: JOUW_ACCOUNT_ID
```

Voor bijvoorbeeld wekelijks zakgeld:

```yaml
action: zakgeld.transact
data:
  account_id: JOUW_ACCOUNT_ID
  amount: '5.00'
  direction: deposit
  request_id: "zakgeld-{{ now().strftime('%Y-%W') }}"
```

`deposit` schrijft bij, `withdraw` schrijft af. Een `request_id` voorkomt dubbel boeken zolang de transactie in de laatste 100 transacties staat. Het event `zakgeld_transaction` bevat bij succes de rekening, richting, het bedrag en nieuwe saldo in de kleinste valuta-eenheid (centen bij EUR).

## Toegang en gegevens

Dit is een huishoudboekje, geen bankkoppeling. Alle ingelogde Home Assistant-gebruikers kunnen de rekeningen bekijken en transacties uitvoeren. Het kind kiezen of een NFC-tag scannen is geen ouderlijke autorisatie. Gebruik een vertrouwd Home Assistant-account voor de terminal.

Bedragen worden als gehele centen (of de kleinste eenheid van de gekozen valuta) opgeslagen. Boekingen per rekening zijn geserialiseerd en worden opgeslagen voordat succes wordt gemeld. De bestanden staan in `.storage/zakgeld.<entry_id>`. Verwijderen van de integratie van een kind verwijdert ook diens saldo en geschiedenis; maak eerst een backup als je die wilt bewaren.

## Ontwikkeling

```sh
python -m venv .venv
.venv/bin/pip install Babel==2.18.0 homeassistant==2026.12.3 pytest pytest-asyncio
.venv/bin/pytest -q
node --input-type=module --check < custom_components/zakgeld/frontend/zakgeld-panel.js
npm ci
npm run test:frontend
```

Python 3.14 en Home Assistant 2026.12 zijn gebruikt voor de integratiecontrole. Dashboard, configuratie, entiteiten en acties ondersteunen Engels, Nederlands, Duits, Spaans en Frans.

MIT-licentie.
