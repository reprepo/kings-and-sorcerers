# Vaihe 4: verkkopeli 1 vs. 1

Kohdat merkinnällä *(oletus)* ovat Clauden valintoja. Käyttäjän päätös: palvelin toimii pelaajan omalla koneella, kaverit liittyvät samasta verkosta huonekoodilla, eikä tunnuksia tai nettipalvelua tarvita. Myöhemmin tuli myös peli netin yli: `VERKKOPALVELIMET.md`.

## Pelaajalle

- `npm run host` rakentaa pelin ja käynnistää palvelimen. Se tulostaa osoitteen, jonka voi antaa kaverille (`http://192.168.x.x:8080`), ja avaa pelin samasta osoitteesta.
- Alkuvalikossa on **Verkkopeli**. Yksi luo huoneen ja saa viisikirjaimisen koodin, toinen liittyy koodilla. Huoneen luoja valitsee nopeuden ja seedin, kumpikin oman factioninsa ja nimensä. Huoneen luojan nimen perässä on kruunu. Muut painavat Valmis, ja vain luoja aloittaa ottelun Aloita peli -napista, kun kaikki muut ovat valmiita. Uusintaottelu alkaa, kun kaikki ovat pyytäneet sitä. Ottelun alussa kamera on omassa kuninkaassa.
- Nopeus on kaikilla sama, eikä sitä voi muuttaa ottelun aikana.
- **Tauko:** kumpikin voi pyytää taukoa kolme kertaa. *(oletus)* Tauko päättyy itsestään, kun kukaan ihminen ei enää pelaa.
- **Yhteys katkeaa:** peli pysähtyy enintään 60 sekunniksi ja odottaa. Samalla selaimella pääsee takaisin automaattisesti. Jos pelaaja ei palaa, hän häviää. *(oletus)*
- Pelissä on yksinkertainen tekstichat. *(oletus)*
- Muiden pelaajien kuninkaiden päällä näkyy pelaajan nimi hänen värillään: liittolaisen aina, vihollisen vain, kun kuningas näkyy. Kuljetuksen kyydissä olevan kuninkaan nimen näkevät vain liittolaiset. Nimet saa pois näppäimillä Alt+N, ottelun valikosta ja huoneesta.
- Ottelun voi luovuttaa valikosta.
- Verkkopelin alussa kummankin palaavan scoutin piirros on tosi. *(oletus)*

## Palvelin

- Node ja `ws`-kirjasto, kansio `src/server`. Sama palvelin jakaa valmiin pelin (`dist`).
- **Vain palvelin laskee ottelua.** Selain saa pelkän oman pelaajansa `GameView`n ja lähettää vain käskyjä. Seed, totuus ja toisen pelaajan tiedot eivät koskaan lähde palvelimelta ennen ottelun loppua.
- Viestit: `src/net/protocol.ts`, yhteinen selaimelle ja palvelimelle. Näkymästä lähetetään vain muutokset edelliseen. Isot taulukot (kartta, maasto) lähtevät vain muuttuneilta ruuduilta.
- Kaistaa saa kulua ottelussa enintään noin 100 kt/s pelaajaa kohti.
- Palvelin tarkistaa jokaisen viestin: muoto, koko, omat yksiköt ja luvut. Virheellinen viesti hylätään eikä kaada palvelinta. Viestejä saa tulla enintään 60 sekunnissa. Pitkille käskyjonoille on lisäksi oma raja, joka laskee vaiheet, paikat ja linjojen pituuden (`orderWork`, `hub.ts`).
- Huone poistuu, kun siellä ei ole ollut ketään 5 minuuttiin.

## Selain

- `RemoteGame` toteuttaa saman `Game`-rajapinnan kuin paikallinen ottelu, joten käyttöliittymä toimii molemmissa samalla koodilla. Kyselyt, joihin vastaus tarvitaan heti (`canPlace`, `planRoute`, `canTrain`, `missingFor`), lasketaan selaimessa pelaajan omista tiedoista.
- Liike on sulavaa, vaikka viestit tulisivat epätasaisesti: näkymiä puskuroidaan sen mukaan, kuinka epätasaisesti ne tulevat (`jitter.ts`).
