# Kings and Sorcerers

Selaimessa pelattava RTS-peli: TypeScript, Vite ja Pixi.js. Simulaatio on deterministinen, verkkopeli ja
tekoäly rakentuvat sen päälle. Koodi, kommentit, testien nimet ja commit-viestit ovat suomeksi.

## Komennot

- `npm run dev` käynnistää kehityspalvelimen, `npm run host` verkkopelin palvelimen.
- `npx vitest run tests/X.test.ts --maxWorkers=1` ajaa yhden testitiedoston.
- `npx vitest run` ajaa koko sarjan (yli 2 000 testiä, vie paljon muistia).
- `npx tsc --noEmit` on tyyppitarkistus. Se kattaa myös `tests`-kansion, mutta ei `dev`-kansiota.

## Rakenne

- `src/sim` on pelin säännöt ja tila. Sama syöte tuottaa aina saman tuloksen: ei `Math.random`ia eikä kelloa.
- `src/ai` on tekoäly. Se pelaa samalla `Game`-rajapinnalla kuin ihminen, näkee vain oman `GameView`nsä
  ja sen, mitä `Game.remembered()` kertoo (itse nähdyt vihollisen rakennukset, joita ei ole pyyhitty kartalta), ja
  saa tuoda `src/sim`-kansiosta vain `types.ts`:n, `data.ts`:n ja `game.ts`:n. Se ei saa käyttää tietoa,
  jota se ei ole itse nähnyt.
- `src/net` ja `src/server` ovat verkkopeli, `src/render` piirto, `src/ui` käyttöliittymä, `src/audio` äänet.
- `tests/ai-match.ts`: `playAis(seed, sides, minuutit, { ffa, mapSize, mapKind, each })` pelaa tekoälyottelun.
- `docs/VAIHE1.md`–`VAIHE6.md` ovat säännöt, suunnitelmat ja mittaukset, `docs/PELAAJAT.md` pelaajien ja
  ottelun rajapinta, `docs/VERKKOPALVELIMET.md` palvelimet ja julkaisu. Juuren `SAARISTO_JA_ILMASOTA.md`,
  `UUDET_JOUKOT.md` ja `KAUDET_JA_PAIVA_YO.md` ovat merisodan, erikoisjoukkojen ja vuodenaikojen säännöt.

## Tiimityö

Tässä projektissa työskentelee usein monta Claude Code -istuntoa rinnakkain (`/tiimi`): lisäykset,
bugijahti, katselmus, testaaja, siistijä, dokumentoija, suorituskykyvahti ja designer. Yleiset säännöt:
`~/.claude/tiimi/SAANNOT.md`. Tämä osio täsmentää ne tälle projektille.

### Haarat ja työpuut

- Päähaara: `main`. Pääkopio (hakemisto `Kings-and-Sorcerers`) pysyy puhtaana, siinä ei tehdä muutoksia.
- Työpuu: `git worktree add ../Kings-and-Sorcerers-<nimi> -b feat/<nimi> origin/main`
- Riippuvuudet työpuuhun: `ln -s ../Kings-and-Sorcerers/node_modules node_modules` (työpuun juuressa).
- Työpuun luonti on jokaisen muutostyön ensimmäinen askel.

### Testit

- Yksi tiedosto: `npx vitest run tests/X.test.ts --maxWorkers=1`
- Koko sarja: `npx vitest run`. Sen ajaa vain tiimin johtaja ennen julkaisua, tai merge-vuorolla
  (`tiimi vuoro ota "<istunnon nimi>" --odota 9`), jos johtajaa ei ole. Kaksi yhtäaikaista koko sarjan ajoa
  kaataa koneen.
- Tyyppitarkistus: `npx tsc --noEmit`
- Suorituskyvyn mittaus: `tiimi hiljaa "<istunnon nimi>" -- npx vitest run tests/speed.test.ts`. Muuritesti vertaa
  askelta vakiotyöhön ja kestää kuormaa. Muut rajat ovat millisekunteja ja voivat ylittyä kuormitetulla koneella:
  aja testi yksin hiljaisena hetkenä ennen kuin pidät sitä rikkinäisenä.
- vitest piilottaa konsolitulosteen: kirjoita mittausten tulokset tiedostoon (`writeFileSync`).

### Sovellus

- Käynnistys: `npm run dev`, osoite `http://localhost:5173`. Verkkopeliä varten lisäksi `npm run host`.
- Kehityssivut yksittäisten näkymien katseluun: `dev/render.html?scene=<nimi>` (kohtaukset on lueteltu
  `dev/render.ts`:n alussa), `dev/ui.html` (pelin paneelit), `dev/valikot.html` (alkuvalikko ja aula) ja
  `dev/sea.html`. Osoitteen valinnat lukevat saman nimisen `.ts`-tiedoston alussa.
- Kuvakaappaukset tallennetaan kansioon `.claude/screenshots/<aihe>/`. Kansio ei ole versionhallinnassa.
- Käyttöliittymän vaatimukset: mikään näkymä ei saa vaatia sivun vierittämistä, kun ikkuna on vähintään
  1366 × 650. Keskustelu ja tapahtumaloki saavat vieriä omassa laatikossaan. Vain työpöytäselain.
- Kuninkaan ja työläisten paneelissa mikään ei liiku (käyttäjän päätös): käytöstila ja komennot ovat aina alareunassa,
  Rakenna-kohta aina ylhäällä, ja jokaisella komennolla on kiinteä paikka (`src/ui/command-grid.ts`).

### Kuorma

- Rinnakkaisia toteuttavia tai metsästäviä aliagentteja enintään 2. Viisi agenttia, jotka ajoivat koko
  testisarjaa, kaatoi koko istunnon kahdesti.
- Vapaata muistia pidetään vähintään 2 500 Mt (`free -m`). Jos se alittuu, vähennä agentteja.

### Push

- Johtaja (`/tiimi`) yhdistää kaikkien istuntojen työt ja pushaa ne mainiin kerralla ilman erillistä lupaa, kun
  koko testisarja ja tyyppitarkistus ovat vihreät. Muut istunnot luovuttavat valmiin haaran johtajalle
  (`~/.claude/tiimi/SAANNOT.md`, kohta 5) eivätkä pushaa.
- Jos johtajaa ei ole, roolit (lisäys, bugijahti ja katselmus) saavat mergeä ja pushata samoilla ehdoilla.
- Jos testi on punainen samalla tavalla myös koskemattomassa mainissa, yritä korjata se ensin.
- Push mainiin julkaisee pelin GitHub Pagesiin (`.github/workflows/deploy.yml`).
- Merge-commitin muoto: `Merge branch 'feat/<nimi>': <mitä muuttui>`.

### Avoimet asiat

- Lista: `docs/KORJAUSOHJEET.txt`. Se on commitoimaton ja on vain pääkopiossa.
- Kun otat kohdan työn alle, merkitse siihen haarasi. Muokkaa vain omia kohtiasi.

### Tarkoitukselliset valinnat

Näitä ei raportoida bugeina eikä muuteta ilman käyttäjän pyyntöä:

- Vihollinen näkee kuljetusaluksen tarkan miehistömäärän (`src/sim/belief.ts`, `labourOf`).
- Tekoälyä voi huijata väärennetyillä silloilla, armeijoilla ja käskyillä samoin kuin ihmistä.

### Sudenkuopat

- **Unit-literaali:** älä lisää kenttiä `addUnit`in `Unit`-literaaliin (`src/sim/world.ts`). Kun kenttiä on
  128 tai enemmän, V8 muuttaa yksiköt hitaiksi hajautustauluiksi ja simulaation askel hidastuu
  kaksinkertaiseksi. Uudet kentät asetetaan literaalin jälkeen tai tehdään valinnaisiksi.
- **Välimuistit ja luojan paluu:** ottelu jatkuu luojan paluussa tallennetusta kuvasta (`src/sim/image.ts`).
  Jos simulaatio tai tekoäly muistaa jotain maailman tai `Mind`in ulkopuolella (moduulin muuttuja, `WeakMap`),
  nollaa se funktiossa `forgetCaches` (`src/sim/dev.ts`) tai tekoälyn `forget`issa (`src/ai/index.ts`).
  Muuten kuvasta jatkettu ottelu erkanee alkuperäisestä.
- **Protokollan versio:** kun näkymään tai viesteihin tulee kenttä, tarkista `src/net/codec.ts`, nosta
  `PROTOCOL_VERSION` (`src/net/protocol.ts`) ja päivitä numero testeihin `naval-war` ja `sea`.
- **Huoneen ja ottelun paikat:** pelaajan numero on verkko-ottelussa eri kuin huoneessa, kun huoneessa on suljettu tai
  tyhjä paikka välissä. Chat-viestissä on huoneen paikka, `start`-viestissä ja näkymässä ottelun paikka.
- **Tekoälytestien siemenet:** tekoälyn muutos voi siirtää yksittäisen siemenen tulosta. Mittaa usealla
  siemenellä ennen ja jälkeen samalta pohjalta. Jos keskiarvo pysyy, vaihda testin siemen ja kirjaa syy
  testin kommenttiin ja `docs/VAIHE6.md`:hen. Tarkista tulos lopuksi siemenillä, joita ei käytetty
  kehityksessä. Älä tee sääntöä, joka auttaa vain yhtä siementä.
- **Mainin liike:** mainiin tulee muutoksia muista istunnoista kesken työn. Yhdistä tuore `origin/main`
  ennen lopullista mittausta ja ennen mergeä.
