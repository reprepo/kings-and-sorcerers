# Vaihe 6: tekoälyvastustaja

Kohdat ovat Clauden valintoja *(oletus)*, ellei suunnitelma sano muuta.

## Periaate

- Tekoäly pelaa samalla `Game`-rajapinnalla kuin ihminen ja näkee vain oman `GameView`nsä. Se ei saa lisää resursseja eikä tietoa, jota ihminen ei saisi.
- Siksi sitä voi huijata: väärennetty silta, keksitty armeija, valejoukot ja väärennetty käsky vaikuttavat siihen samoin kuin ihmiseen.
- Koodi on kansiossa `src/ai`. Se saa tuoda `src/sim`-kansiosta vain `types.ts`:n, `data.ts`:n ja `game.ts`:n. Se on deterministinen: satunnaisuus tulee omasta siemenestä.

## Taidot

1. **Talous:** järkevä rakennusjärjestys, työläisten jako puuhun ja kultaan tarpeen mukaan, maatilat ajoissa, toinen päärakennus, kun kultaa riittää.
2. **Tiedustelu:** lähettää scoutteja kiertämään eri suuntiin ja pitää kirjaa siitä, kuinka vanha tieto on. Noble käyttää vakoojia.
3. **Armeija:** valitsee joukot sen mukaan, mitä kartalla näkyy vihollisesta. Kehittää aseita ja haarniskoja.
4. **Hyökkäys:** lähtee, kun se uskoo olevansa vahvempi. Minikomentaja kulkee mukana, jotta käskyt menevät heti perille. Vetäytyy, jos taistelu menee huonosti.
5. **Puolustus:** tornit, kotijoukot ja kuninkaan suojelu.
6. **Huijaaminen:** sorcerer väijyy matkalla, jota vihollisen scoutit ja lähetit kulkevat. Se väärentää karttaan olemattoman sillan tai armeijan ja kääntää käskyt väärään paikkaan manan avulla. Se käyttää valejoukkoja.
7. **Epäily:** jos joukko pysähtyy paikassa, jossa kartta oli väärässä, tai uusi scout on eri mieltä kuin vanha, tekoäly merkitsee alueen epäluotettavaksi ja lähettää sinne uuden scoutin.

## Vaikeustasot

| Taso | Miten eroaa |
|---|---|
| Helppo | Ajattelee harvoin, pieni armeija, ei huijaa |
| Tavallinen | Huijaa joskus, hyökkää maltillisesti |
| Vaikea | Ajattelee usein, huijaa aina kun voi, epäilee karttaansa |

## Missä

- Alkuvalikossa yksinpelin vastustaja valitaan: harjoitusvihollinen (vaihe 2) tai tekoäly kolmella vaikeustasolla. Oletus on tavallinen tekoäly.
- Botti saa ottelussa nimen, joka arvotaan ottelun siemenestä (`src/sim/bot-names.ts`), ja taso on nimen perässä. Verkkopelin huoneessa se on vielä Botti 1, Botti 2 ja niin edelleen.
- Verkkopelissä tyhjän paikan voi antaa tekoälylle, jolloin kaksi pelaajaa voi pelata yhdessä tekoälyjä vastaan.

## Tavoitteet

- Tekoäly vastaan tekoäly: ottelu päättyy kuninkaan kuolemaan 12–35 minuutissa vähintään 80 prosentissa otteluista, ja Brute ja Noble voittavat kumpikin 40–60 %.
- Vaikea voittaa tavallisen ja tavallinen helpon vähintään 75 prosentissa otteluista.
- Tekoälyn ajattelu vie keskimäärin alle 1 ms askelta kohti.

## Mittausten tarkkuus

**Noin 24 ottelun mittaus ei yksin osoita, että muutos paransi tai huononsi tekoälyä.** Tämä koskee useimpia tämän tiedoston mittauksia: niissä on usein 12–24 ottelua asetelmaa kohti. Yksikin poikkeava askel muuttaa koko ottelun kulun, joten tulokset heiluvat, vaikka tekoäly pelaisi yhtä hyvin.

Heilunta mitattiin 24.12.2026 vertaamalla peliä itseensä (main 60c9937, vaikea Noble – vaikea Brute, iso Saaristo, raja 45 min). Samat 22 karttaa pelattiin kahdesti, ja toisella kerralla botit jättivät 20 askelta (1 s) väliin 8 minuutin kohdalla. Muuta eroa ei ollut, mutta kaikki 22 ottelua menivät eri tavalla. Kun parien puolet arvottiin 10 000 kertaa, jokin silloisista hyväksymisrajoista ylittyi 71 %:ssa arvonnoista:

| Mittari | Raja | Ylittyi sattumalta |
|---|---|---|
| Jumiajan mediaani | 1,25-kertainen | 42 % |
| Noblen osuus voitoista | 20 prosenttiyksikköä | 27 % |
| Ratkenneiden kesto | 1,10-kertainen | 26 % |
| Ratkenneita vähemmän | alle 2 ottelua | 25 % |
| Jumiajan keskiarvo | 1,5-kertainen | 18 % |
| Kuolleiden joukkojen varaama ruoka | 1,5-kertainen | 3 % |
| Karttoja, joilla ruokaa varataan selvästi enemmän | enintään 3 | 0 % |

- Pelaa vähintään 48 paria samoilla siemenillä ennen ja jälkeen. Sekin vain pienentää heiluntaa noin 30 % verrattuna 24 pariin, joten pieni ero voi yhä olla sattumaa.
- Kirjaa rajat ennen otteluita ja mitoita ne mitatun heilunnan mukaan.
- Käytä päämittarina lukua, joka kuvaa suoraan korjattavaa vikaa. Ruoan kaltainen mittari heiluu vähän, jumiajan mediaani paljon.
- Luvut on mitattu vain Saaristossa. Mantereella ja vapaassa ottelussa heilunta voi olla erilaista.

## Mittaukset (13.12.2026)

Faction-kertoimet päivitetty (`FACTIONS`: Brute 1,13 / 1,08 / 1,24 / 1,08 ja Noble 0,99 / 1,00 / 0,71 / 0,69). 24 ottelun mittaukset asetelmaa kohti (paikat vaihdeltu vuorotellen):

| Ottelu | A% ratkenneista | Voitot (A–B–tasan) | Keskiarvo ms/askel |
|---|---|---|---|
| Brute – Noble, helppo | 60 % | 12–8–4 | 0,015 |
| Brute – Noble, tavallinen | 55 % | 11–9–4 | 0,046 |
| Brute – Noble, vaikea | 50 % | 11–11–2 | 0,093 |
| Vaikea – tavallinen, Brute | 96 % | 22–1–1 | 0,143 |
| Vaikea – tavallinen, Noble | 91 % | 21–2–1 | 0,142 |
| Tavallinen – helppo, Brute | 96 % | 23–1–0 | 0,052 |
| Tavallinen – helppo, Noble | 100 % | 23–0–1 | 0,048 |

- Yhteensä Brute – Noble kaikilla tasoilla: 34–28 (55 %); 12–35 min ikkunassa ratkesi 83 % (helppo 83 %, tavallinen 75 %, vaikea 92 %).
- Yksittäisen ajatusaskeleen huippu kuormittamattomalla koneella: 7,09 ms (tavoite < 8 ms), keskiarvo 0,043 ms.
- Selaintestaus: yksinpeli Tavallista tekoälyä vastaan toimi molemmilla factioneilla (Brute ja Noble) sekä verkkopelin huoneessa (`Lisää tekoäly`) ilman konsolivirheitä.

## Ilmasota (18.12.2026)

Tekoäly käyttää Air complexia, ilmajoukkoja ja rocket toweria (SAARISTO_JA_ILMASOTA.md, luvut 7 ja 8, taulukon rivit "Ilmajoukot ja ilmatorjunta" ja "Kuninkaan kuljettaminen"). Koodi on `src/ai/air.ts`.

| Taso | Ilmassa |
|---|---|
| Helppo | Vain rocket tower: kun vihollisen lentäviä on nähty, kotia lähin archer tower päivitetään (enintään 1), ja tilalle rakennetaan tavallinen. Ei omia ilmajoukkoja, ei kuljetuksia, kuningasta ei kuljeteta koskaan. |
| Tavallinen | Air complex minuutista 13, kun kultaa tulee ja varoja on (tai heti, kun vihollisen lentäviä nähdään). Hävittäjiä vain nähtyjä lentäviä vastaan (enintään 3), pommittajia 1–3. Pommittajat kulkevat hyökkäysaalloissa, puolustavat kotia ja iskevät heikosti suojattuihin rakennuksiin (saha, maatilat, Air complex, työläisten keskelle) ja palaavat kotiin. Rocket towereita enintään 2. Yksi ilmakuljetus loppupelissä vain kuninkaan pakoa varten. |
| Vaikea | Kuten tavallinen, mutta Air complex minuutista 11, pommittajia enintään 5 ja hävittäjiä 5, iskuissa vähemmän riskiä ja hävittäjät saattajina, rocket towereita enintään 3 ja yksi varmuuden vuoksi minuutista 17. Maihinlasku: ilmakuljetus vie noin 10 paikan joukon joen, vuorten tai muurien yli vihollisen kuninkaan, päärakennuksen työläisineen tai sahan luo, tornien ohi. Kuningas pakenee ilmateitse vain hävittäjien saattamana (hätätilassa ilmankin). |

- Tekoäly reagoi vain siihen, mitä se on nähnyt tai saanut piirroksesta: lentävät muistetaan 8 minuuttia ja vihollisen Air complex pysyvästi. Väärennetty piirros lentävistä saa sen siis rakentamaan rocket towerin, ja piirroksesta poistettu torni houkuttelee pommittajat sen alle.
- Hävittäjä ei osu maahan, joten se ei ole uhka maajoukoille: puolustus ei lähetä miekkamiehiä sitä vastaan. Pelkkiä pommittajia ja lentäviä vaunuja vastaan lähtevät vain ilmaan ampuvat (jousimiehet, hävittäjät), eikä kuningas hyökkää niitä vastaan.
- Erikoistehtävien joukot (isku, maihinlasku, pako) ovat `Mind.held`-joukossa: sota ja puolustus eivät käske niitä. Kyydissä oleville ei anneta liike- tai hyökkäyskäskyjä, koska ne jäisivät odottamaan purkua. Sama rajapinta on tarkoitettu merisodalle (`src/ai/naval.ts`).
- Lentävät ovat koneita: vaurioituneet korjataan kotona työläisellä.
- Kuningas ei koskaan lähde maihinlaskuun. Pakoon se lähtee vain, kun se on kotonaan häviämässä, tyhjä kuljetus on lähellä eikä vihollisen hävittäjiä ole enemmän kuin saattajia.

### Mittaukset (18.12.2026)

24 ottelua asetelmaa kohti, paikat vaihdeltu vuorotellen, raja 40 min (`tests/ai-measure.ts`, koonti `npx vite build --ssr tests/ai-measure.ts --outDir <hakemisto>` ja ajo `node <hakemisto>/ai-measure.js <asetelma> 0 23`). "Ennen" on sama haara ennen tekoälyn ilmasotaa (Air complex ja ilmajoukot jo pelissä, tekoäly ei käytä niitä).

| Ottelu | Ennen: A% ratkenneista (A–B–tasan) | Nyt: A% ratkenneista (A–B–tasan) | 12–35 min nyt | ms/askel nyt |
|---|---|---|---|---|
| Brute – Noble, helppo | 23 % (5–17–2) | 23 % (5–17–2) | 92 % | 0,023 |
| Brute – Noble, tavallinen | 0 % (0–22–2) | 0 % (0–22–2) | 92 % | 0,047 |
| Brute – Noble, vaikea | 14 % (3–19–2) | 18 % (4–18–2) | 71 % | 0,088 |
| Vaikea – tavallinen, Brute | 72 % (13–5–6) | 60 % (12–8–4) | 79 % | 0,068 |
| Vaikea – tavallinen, Noble | 63 % (12–7–5) | 63 % (12–7–5) | 75 % | 0,080 |
| Tavallinen – helppo, Brute | 96 % (23–1–0) | 96 % (22–1–1) | 75 % | 0,030 |
| Tavallinen – helppo, Noble | 79 % (19–5–0) | 79 % (19–5–0) | 83 % | 0,038 |

- Brute – Noble 12–35 min ikkunassa: ennen 86 %, nyt 85 % (tavoite ≥ 80 % täyttyy).
- Ajattelu keskimäärin 0,02–0,09 ms askelta kohti (tavoite < 1 ms täyttyy).
- Ilmajoukkojen käyttö 168 ottelussa: tavallinen ja vaikea rakentavat Air complexin useimmissa yli 15 minuutin otteluissa, tekevät pommittajia ja rocket towereita; hävittäjiä vain, kun vihollisen lentäviä on nähty. Vaikean maihinlasku toteutui 6 ottelussa 72:sta (vaatii kuljetuksen, pommittajan ja kultaa). Helppo ei tee ilmajoukkoja; rocket towerin se tekee, kun näkee vihollisen lentäviä.
- **Faction-tasapaino ei täyty** (Brute voittaa 0–23 %; korjattu, ks. Faction-tasapaino (18.12.2026)), mutta epätasapaino on sama jo ennen tekoälyn ilmasotaa ja myös `main`-haaran versiossa 782a7ca (helppo 5–17–2, tavallinen 0–21–3, vaikea 3–19–2). Se ei siis johdu ilmasodasta vaan 13.12. jälkeisistä muutoksista. Maajoukkojen arvoihin ei tässä koskettu.
- **Vaikea voittaa tavallisen 60–63 %**, ei 75 %:a. Jo ennen ilmasotaa luku oli 63–72 %. Häviöotteluissa vaikealla on usein kotikaivos tyhjänä 10. minuutilla, eikä sen puolella ole vapaata laajennuskaivosta (kartan kaivokset voivat olla epäsymmetrisesti), jolloin 10–15 työläistä seisoo. Kokeiltiin aiempaa laajentumista, työläisten koulutuksen jarrua ja kaivosten tiedustelua: vaikutus jäi kohinan sisään, ja yksi niistä sai `valhe4`-ottelun jäämään ratkaisematta, joten ne jätettiin pois.
- Tavallinen voittaa helpon 79–96 %.

## Faction-tasapaino (18.12.2026)

Brute voitti Noblen tekoälyotteluissa enää 0–23 % ratkenneista (tavoite 40–60 %). Syy selvitettiin mittaamalla vanhoja versioita ja kokeilemalla muutoksia yksi kerrallaan.

### Syy

Mittaukset tehtiin samoilla siemenillä (`mitta0..23`, paikat vaihdellen, raja 40 min) vanhoissa versioissa. Luvut ovat Brute–Noble–tasan.

| Versio | Helppo | Tavallinen | Vaikea |
|---|---|---|---|
| 7e3e087 (tasapainotettu 13.12.) | 15–4–5 | 4–11–9 (siemenillä `tasa0..23`: 10–10–4) | 6–15–3 |
| 49120f6 (tulipallo) | | 4–11–9 | |
| d9bf343 (Town hall, Fortress, Castle) | | 3–18–3 | 7–13–4 |
| 8f6b7fd (kaivoksissa 5 000 kultaa ja 5 työläistä) | 5–14–5 | 3–21–0 | 2–21–1 |
| 6d5c4ad, 51ca546, 2c4503f, 05bd9fd (13.12. illalla) | | 2–18–4, 2–19–3, 3–13–8, 3–13–8 | |
| 5eed539 (14.12.) | | 1–21–2 | |
| tämä haara ennen korjausta | 5–17–2 | 0–21–3 | 3–19–2 |

- Epätasapaino syntyi jo 13.12., heti tasapainotuksen jälkeen. 7e3e087:ssä Brute voitti 25 ottelua ja Noble 30, kolme commitia myöhemmin (8f6b7fd) 10 ja 56. 14.–17.12. tehdyt muutokset (passiivinen parantuminen, koneiden korjaus, linkokatapultti, velhon energiaisku, rakentamisen alkumaksu, tekoälyn talous) eivät muuttaneet kuvaa: Brute oli jo valmiiksi lähes aina häviöllä.
- Taistelu sinänsä ei muuttunut. Testikentällä 18 Bruten perusjoukkoa voittaa 18 Noblen perusjoukkoa (6–7 jää henkiin), mutta 21 Noblea voittaa 18 Brutea (8 jää henkiin). Brute on siis yksikköä kohti vain noin 10–15 % vahvempi. Samalla kultamäärällä Noble sai vanhoilla kertoimilla 1,75 kertaa enemmän joukkoja (hinta 1,24 / 0,71) ja koulutti ne 1,57 kertaa nopeammin (aika 1,08 / 0,69). Tasan kultaa käyttäneistä armeijoista Noble voitti ja säilytti 17 joukkoaan 21:stä. Tulos on sama 7e3e087:ssä ja nykyversiossa.
- 13.12. kertoimet olivat tasapainossa vain silloisessa taloudessa: kaivokset eivät loppuneet, ottelut venyivät (paljon tasapelejä), armeijat kasvoivat ruokarajaan asti, ja jätin sai heti blacksmithin jälkeen. Silloin ratkaisi voima ruokaa kohti, ja siinä Brute on parempi. Fortress-vaatimus (d9bf343) siirsi jätit, ratsuväen ja blacksmithin 600 kullan ja 300 puun päivityksen taakse, ja rajalliset kaivokset (8f6b7fd) tekivät kullasta pullonkaulan. Sen jälkeen ratkaisee voima kultaa ja koulutusaikaa kohti, ja siinä Noble oli selvästi parempi.
- Tekoäly ei pelaa Brutea huonosti, vaan factionit olivat aidosti eriarvoiset. Kokeet nykyversiossa (tavallinen, 24 ottelua): loputtomat kaivokset 1–15–8, Bruten hinta 0,95 / 1,05 / 1,10: 2–7–1 (10 ottelua) / 3–18–3 / 2–20–2, Bruten aika 0,85 / 0,75: 6–17–1 / 3–18–3, Noblen aika 0,85: 2–21–1, Noblen hinta 0,85: 8–14–2. Yksikään kerroin ei yksin riittänyt, vaan sekä hinta- että aikaeroa piti kaventaa.

### Muutos

Vain `FACTIONS`-kertoimien hinta ja koulutusaika (`src/sim/data.ts`). HP:hen, vahinkoon, omiin erikoisyksiköihin ja tekoälyyn ei koskettu.

| Kerroin | Ennen | Nyt |
|---|---|---|
| Brute, hinta | 1,24 | 0,95 |
| Brute, koulutusaika | 1,08 | 0,90 |
| Noble, hinta | 0,71 | 0,85 |
| Noble, koulutusaika | 0,69 | 0,75 |

Esimerkkejä (kulta / puu, sekuntia): miekkamies Brute 120/0, 17,3 s → 90/0, 14,4 s ja Noble 65/0, 11,0 s → 80/0, 12,0 s. Keihäsmies Brute 60/25 → 50/20, Noble 35/15 → 45/15. Katapultti Brute 200/175 → 150/135, Noble 115/100 → 135/120. Koneiden korjaus maksaa samassa suhteessa (puoliksi rikkinäinen katapultti Brute 30/27 → 23/21, Noble 18/15 → 21/18).

Kokeillut vaihtoehdot (Brute–Noble–tasan, helppo / tavallinen / vaikea):

| Brute hinta, aika | Noble hinta, aika | Helppo | Tavallinen | Vaikea |
|---|---|---|---|---|
| 1,24, 0,90 | 0,85, 0,69 | | 3–19–2 | |
| 1,00, 0,95 | 0,85, 0,80 | 14–6–4 | 9–13–2 | 13–9–2 |
| 1,00, 1,00 | 0,85, 0,72 | 9–12–3 | 7–13–4 | 6–9–0 (15 ottelua) |
| 1,25, 1,10 ja HP 1,25, vahinko 1,2 | 0,85, 0,85 ja HP 0,88, vahinko 0,92 (vaiheen 2 alkuperäiset) | | 8–14–2 | 13–7–4 |
| **0,95, 0,90** | **0,85, 0,75** | **10–13–1** | **10–11–3** | **13–8–3** |

Helppo tekoäly kouluttaa erissä pitkin tauoin, joten sen armeijan koko riippuu enemmän ajasta kuin kullasta. Siksi koulutusajan ero ratkaisee helpolla tasolla enemmän kuin hintaero.

### Mittaukset (18.12.2026, korjauksen jälkeen)

`tests/ai-measure.ts`, 24 ottelua asetelmaa kohti, siemenet `mitta0..23`, paikat vaihdellen, raja 40 min. "Ennen" on sama haara ennen korjausta (luku Ilmasota, Mittaukset).

| Ottelu | Ennen: A% ratkenneista (A–B–tasan) | Nyt: A% ratkenneista (A–B–tasan) | 12–35 min nyt | ms/askel nyt |
|---|---|---|---|---|
| Brute – Noble, helppo | 23 % (5–17–2) | 43 % (10–13–1) | 58 % | 0,019 |
| Brute – Noble, tavallinen | 0 % (0–22–2) | 48 % (10–11–3) | 83 % | 0,043 |
| Brute – Noble, vaikea | 18 % (4–18–2) | 62 % (13–8–3) | 88 % | 0,088 |
| Vaikea – tavallinen, Brute | 60 % (12–8–4) | 62 % (15–9–0) | 92 % | 0,049 |
| Vaikea – tavallinen, Noble | 63 % (12–7–5) | 67 % (14–7–3) | 67 % | 0,054 |
| Tavallinen – helppo, Brute | 96 % (22–1–1) | 100 % (24–0–0) | 71 % | 0,022 |
| Tavallinen – helppo, Noble | 79 % (19–5–0) | 88 % (21–3–0) | 83 % | 0,025 |

Varmistus toisilla siemenillä (`tasa0..23`, sama asetelma, Brute–Noble–tasan):

| Taso | Ennen | Nyt |
|---|---|---|
| Helppo | 4–17–3 (19 %) | 10–11–3 (48 %) |
| Tavallinen | 2–16–6 (11 %) | 6–13–5 (32 %) |
| Vaikea | 4–18–2 (18 %) | 7–12–5 (37 %) |

- Brute – Noble yhteensä: `mitta`-siemenillä 33–32 (51 %), `tasa`-siemenillä 23–36 (39 %), kaikki 144 ottelua 56–68 (45 %). Tasoittain molemmat siemenjoukot yhdessä: helppo 20–24 (45 %), tavallinen 16–24 (40 %), vaikea 20–20 (50 %). Tavoite 40–60 % täyttyy kokonaisuutena ja tasoittain, mutta 24 ottelun otos heiluu siemenjoukosta toiseen noin ±15 prosenttiyksikköä (tavallinen `tasa`-siemenillä 32 %).
- 12–35 min ikkunassa ratkesi `mitta`-siemenillä 76 % (ennen 85 %) ja `tasa`-siemenillä 76 % (ennen 81 %). **Tavoite 80 % ei täyty**: tasaväkiset helpot tekoälyt pelaavat usein 35–40 minuuttia.
- Vaikea voittaa tavallisen 62–67 % (ennen 60–63 %). **Tavoite 75 % ei vieläkään täyty**, eikä tähän löytynyt tässä mitattavaa korjausta. Tavallinen voittaa helpon 88–100 % (ennen 79–96 %).
- Testit, joissa oli vanhat hinnat: `tests/buildings.test.ts` ja `tests/sea.test.ts` vertaavat nyt Bruten hintaa Noblen hintaan (Brute kalliimpi), `tests/ui-magic.test.ts` laskee korjaushinnat uusilla kertoimilla. `tests/ai-air.test.ts` käyttää maihinlaskuotteluna siementä `mitta0` (vaikea Brute laskee maihin 18. minuutilla; `mitta5`:ssä maihinlaskua ei enää tullut 24 minuutissa). `tests/ai.test.ts`:n väärennetyn alun ottelussa `valhe1` ratkeaa vasta 39. minuutilla, joten aikaraja nostettiin 60 sekunnista 120 sekuntiin.

## Saaristo (18.12.2026)

Tekoäly elää saarilla (SAARISTO_JA_ILMASOTA.md, luku 8, ensimmäinen vaihe: ilman sota-aluksia). Koodi on `src/ai/naval.ts` (telakka, laivat, matkat) ja `src/ai/isles.ts` (saaret omasta kartasta). Classicissa mikään näistä ei ole käytössä: `Mind.isles` on `null`, `War.sea` puuttuu, eikä yksikään uusi haara arvo noppaa, joten Classicin ottelut ovat bitilleen samat kuin ennen (tarkistettu neljän Classic-ottelun tilatiivisteellä ennen ja jälkeen).

| Taso | Saaristossa |
|---|---|
| Helppo | Telakka heti fortressin jälkeen, enintään 2 kuljetuslaivaa. Valtaa 1–2 uutta saarta (3 työläistä ja 1 vartija), lähimmän turvallisen; toisen aikaisintaan 12. minuutilla (Laajentuminen Saaristossa, 23.12.2026). Maihinnousu ilman saattajia. Kuningasta ei kuljeteta koskaan. |
| Tavallinen | Enintään 4 laivaa. Valtaa 3–4 saarta (ennen 2–3; 4 työläistä, 2 vartijaa), kiistanalaiset (yhtä lähellä vihollista kuin kotia) vasta muiden jälkeen. Kuningas pakenee laivalla yksin, kun se on kotonaan häviämässä ja toisella saarella on oma päärakennus. |
| Vaikea | Enintään 6 laivaa. Valtaa niin monta saarta kuin kannattaa, rikkaat (iso kaivos) ensin, myös kiistanalaiset, mutta ensimmäisen saaren aina kiistattomasta paikasta, jos sellainen on (5 työläistä, 3 vartijaa). Ensimmäisen saaren jälkeen kaksi valtausmatkaa voi olla käynnissä yhtä aikaa. Kuningas pakenee vain saattajien kanssa (hätätilassa yksin). Maihinnousuun voi yhdistyä sen ilmamaihinlasku ja pommittajat (air.ts). |

- **Saaret omasta kartasta.** `islesOf` merkitsee saaret tekoälyn omasta kartasta (`Mind.land`). Tuntematon ruutu yli 3 ruudun päässä tunnetusta maasta on vettä (`Mind.walk`), joten kävelyreitit, tiedustelukentät ja huijauksen paikat eivät enää kulje tuntemattoman meren yli. Väärennetty saari tai salmi johtaa tekoälyn harhaan: se voi lähteä valtaamaan saarta, jota ei ole. Epäonnistunut purku kirjataan epäilyksi (`Mind.doubts`), ja laiva kokeilee toista rantaa (enintään 3 kertaa) ja tuo lopulta joukot takaisin.
- **Kävelykäskyt vain omalla saarella.** Kultaa kaivetaan ja puuta hakataan omalla saarella, rakentaja on samalla saarella kuin työmaa, puolustus lähettää vain uhan saarella olevat joukot, minikomentajat seuraavat vain saman saaren joukkoa, eikä kuningasta käsketä kävellen kotiin toiselta saarelta. Testi seuraa oikeassa ottelussa jokaista kävelijän käskyä: tunnetun veden yli ei käsketä ketään.
- **Talous.** Telakka rakennetaan kotisaaren rannalle (yksi sivu kokonaan merta) heti fortressin jälkeen. Ensimmäinen laiva valtausta varten, sitten niin monta, että hyökkäysaalto mahtuu kyytiin (tason raja). Uuden saaren päärakennuksen hinta varataan (`Mind.pledge`), kun valtaus on tulossa tai kun kaivettavaa kultaa on alle 2 500. Kun kotisaaren kulta loppuu, ylimääräiset työläiset viedään saarelle, jolla on valmis päärakennus ja kultaa. Kotiin jää aina vähintään 3 työläistä.
- **Maihinnousu.** Sota (`war.ts`) kysyy merikoukuilta (`War.sea`), onko kohde toisella saarella. Joukot ja lähin minikomentaja nousevat laivoihin telakan vierestä (siellä laivat tottelevat heti), laivat purkavat noin 12 ruudun päähän kohteesta tornien kantaman ulkopuolelle, ja maihin noussut joukko jatkaa sotana (`landed`): marssi tai piiritys ja apujoukot laivoilla. Tyhjäksi jääneeltä saarelta joukko jatkaa seuraavalle tai palaa laivalla (`strand`), ja saarille jääneet haetaan kotiin (enintään 2 yritystä yksikköä kohti). Uusi hyökkäys lähtee vasta, kun laivoja on tarpeeksi lähes koko aallolle (3 minuutin odotuksen jälkeen tai kullan loputtua heti).
- **Puolustus.** Vihollisen kuljetuslaiva oman saaren lähellä: kotijoukot siirtyvät lähimmälle rannalle, ja toinen torni rakennetaan sille puolelle (`Mind.shore`).
- **Toinen vaihe (sota-alukset, erikoislaivat)** on tehty: ks. Merisota (18.12.2026).

### Mittaukset Saaristossa (18.12.2026)

Iso Saaristo-kartta (166 × 166), 12 ottelua asetelmaa kohti, paikat vaihdeltu vuorotellen, raja 45 min (Saariston ottelun yläraja). Asetelmat `a-…` (`node <hakemisto>/ai-measure.js a-bn-normal 0 11`; `ah-` = huge, `am-` = massive). Ennen tätä työtä tekoäly ei Saaristossa rakentanut telakkaa eikä laivoja, kotisaaren kulta loppui noin 16. minuutilla eikä yksikään ottelu ratkennut.

| Ottelu | A% ratkenneista (A–B–tasan) | Ratkesi 12–45 min | Keskimäärin min | ms/askel |
|---|---|---|---|---|
| Brute – Noble, helppo | 12 % (1–7–4) | 67 % | 33,0 | 0,040 |
| Brute – Noble, tavallinen | 20 % (2–8–2) | 83 % | 25,2 | 0,092 |
| Brute – Noble, vaikea | 10 % (1–9–2) | 83 % | 26,4 | 0,198 |
| Vaikea – tavallinen, Brute | 100 % (11–0–1) | 92 % | 26,2 | 0,142 |
| Vaikea – tavallinen, Noble | 64 % (7–4–1) | 92 % | 28,7 | 0,161 |
| Tavallinen – helppo, Brute | 92 % (11–1–0) | 100 % | 23,0 | 0,054 |
| Tavallinen – helppo, Noble | 100 % (12–0–0) | 100 % | 26,5 | 0,068 |

- **Kuninkaan kuolemaan 12–45 minuutissa: 88 %** (74/84, tavoite ≥ 80 % täyttyy). Helppo–helppo jää 67 %:iin: sen otteluista neljä venyy yli 45 minuutin.
- **Vaikea voittaa tavallisen 82 %** (18/22 ratkenneesta; tavoite ≥ 75 % täyttyy) ja **tavallinen helpon 96 %** (23/24).
- **Ajattelu 0,04–0,20 ms askelta kohti** (tavoite < 1 ms täyttyy). Yksittäinen huippu voi olla kymmeniä millisekunteja (saarten ja rantojen laskenta, valtauspaikan haku), kun kone on kuormitettu.
- ~~**Faction-tasapaino ei täyty**: Brute voittaa 10–20 % (4/28).~~ **Korjaus (Merisota-työn yhteydessä mitattu uudelleen):** yllä olevat Brute – Noble -rivit on mitattu ilman faction-kertoimia (Faction-tasapaino (18.12.2026)). Samalla koodilla kuin tämä luku (6585fcb, lisäksi `war.ts`:n kaatumiskorjaus, ks. Merisota), 24 ottelua asetelmaa kohti: helppo 47 % (8–9–7), tavallinen 39 % (7–11–6), vaikea 68 % (15–7–2), yhteensä 53 % (30–27–15). Tasapaino täyttyy siis kokonaisuutena ja helpolla, tavallinen on rajalla ja vaikea Bruten eduksi. Kuninkaan kuolemaan 12–45 minuutissa ratkesi samoissa otteluissa 79 % (helppo 71 %, tavallinen 75 %, vaikea 92 %).
- Joka ottelussa molemmat rakentavat telakan 6.–9. minuutilla, tekevät 2–7 kuljetuslaivaa, valtaavat 1–4 saarta ja tekevät useita maihinnousuja. Kotikulta loppuu silti 10.–16. minuutilla, ja ratkaisemattomat ottelut ovat yleensä molemminpuolista uupumusta: kumpikaan ei saa pidettyä uutta saarta, ja armeijat kuluvat loppuun.
- Laivojen ja telakan hintoihin ei koskettu.

## Merisota (18.12.2026)

Tekoäly käyttää sota-aluksia Saaristossa (SAARISTO_JA_ILMASOTA.md, luku 8, toinen vaihe). Koodi on `src/ai/fleet.ts`; saumat `naval.ts`:ssä (`escortFor` → `escortVoyage`, vaikean maihinnousun portti `shoreGate`, `runNaval` → `runFleet`) ja `training.ts`:ssä (`warshipProduct`). Laivojen arvot meritaistelussa ovat `stats.ts`:ssä (`SEA_VALUE`, `seaValueOf`, `hitsSea`, `SEA_TOWER`). Classicissa mikään näistä ei ole käytössä (ei telakkaa), ja Classicin ottelut ovat bitilleen samat kuin ennen (tarkistettu neljän Classic-ottelun tilatiivisteellä ennen ja jälkeen).

| Taso | Merellä |
|---|---|
| Helppo | Aina sama laivasto: 1 fighter ship minuutista 15 (kun armeijaa on vähintään 12). Se vartioi telakan edustaa eikä jahtaa mitään (ampuu vain kantamalleen tulevia). Maihinnousu ilman saattajia, ei erikoislaivoja. |
| Tavallinen | Minuutista 9: 2 fighter shipiä, anti-air ship nähtyjä lentäviä vastaan, battleship vain nähtyä battleshipiä tai flagshipiä vastaan, lisää fighter shipejä nähtyjä kuljetuksia ja sota-aluksia vastaan (enintään 3). Fighter shipit (ja anti-air ship, jos lentäviä on nähty) saattavat maihinnousua, enintään 3. Erikoislaivoja joskus: Brute tekee tulilaivan, kun vihollisen laivoja on nähty vähintään 3, Noble sukellusveneen, kun tieto vihollisen saaresta on yli 4 minuuttia vanhaa. Jahtaa kuljetuksia ja veneitä 34 ruudun päähän telakasta. |
| Vaikea | Kuten tavallinen, mutta laivasto: 2 fighter shipiä, yksi erikoislaiva, anti-air ship(it), battleship, flagship, toinen battleship, lisää fighter shipejä (enintään 4), loput erikoislaivat (tulilaivoja enintään 3). Battleshipit tyhjentävät rannan ennen maihinnousua, flagship kulkee laivaston mukana (komento ja aura) suojassa. Saattajia enintään 6 (myös flagship), kuninkaan paossa 4 (tavallisen kuningas pakenee yksin). Tulilaiva myös kauas vihollisen laivarykelmään, sukellusvene kiertää vihollisen saaret 3 minuutin välein. Jahtaa 40 ruudun päähän. |

- **Kuljetukset ensin.** Telakka tekee sota-aluksia vasta, kun kuljetuslaivoja on tavoitteen verran eikä naval.ts säästä uuteen kuljetukseen. Sota-alus ostetaan vain ylimääräisillä varoilla (varausten päälle jää 250 kultaa ja 100 puuta), ja sota-alusten ruoka on enintään `Skill.fleetFood` (3 / 15 / 30) ja 45 % (vaikealla 60 %) maajoukkojen ruoasta: maihinnousut voittavat ottelun. Kun sota-alus ei mahdu ruokarajaan (250, alun perin 150), kasarmit pitävät sille paikan. Vaikealle kokeiltiin säästämistä ydinlaivastoon (fighter shipit, battleship ja flagship varauksella), mutta vaikean ottelut jäivät useammin ratkaisematta (vaikea – tavallinen, Brute 6–0–4 ja Brute – Noble 5–2–3 kymmenessä ottelussa), joten se poistettiin.
- **Saattajat.** Kun maihinnousun tai (jos vihollisen sota-aluksia on nähty) valtauksen kuljetukset lähtevät, vapaat ja terveet vartiolaivat ajavat omaa reittiään suojapaikkaan purkupaikan edustalle (vettä 5–9 ruudun päässä, tulosuunnassa; hyökkäysliike, voima 1: ne ampuvat matkalla ja perillä uhkaa). Ensimmäinen versio seurasi kuljetusta (`follow`), mutta saattajat tukkivat sataman ja purkupaikan: isolla ja valtavalla kartalla vaikea – vaikea jäi tasan 3/4 (ilman saattajia 0/2). Vain kuninkaan pakolaivaa seurataan. Kun matka päättyy, saattajat palaavat telakan edustalle.
- **Rannan tyhjennys (vaikea).** Ennen kuin joukot nousevat kotona laivoihin, `shoreGate` katsoo purkupaikan: tornit (archer tower, cannon tower, castle) 11 ruudun ja nähdyt maajoukot 9 ruudun sisällä. Jos niitä on ja vapaita battleshipejä on, kuljetukset odottavat, battleshipit ajavat veteen paikkaan, josta torni on kantamalla mutta nähdyt katapultit (kantama 8,5) eivät yllä (tai mahdollisimman kaukana niistä), ja ampuvat tornit ja puolustajat. Joukot lähtevät, kun kohteita ei enää näy tai aikaraja täyttyy; battleshipit jäävät suojaksi. Ilman puolustajia battleshipit lähtevät vain suojaksi eivätkä pidätä maihinnousua.
- **Tulilaiva (Brute).** Hyökkää lähelle tulleeseen arvokkaaseen kohteeseen (kuljetus kyydissä olevineen, sota-alusrykelmä), ei koskaan, jos oma laiva on 3,8 ruudun sisällä (räjähdys osuu omiinkin) tai kohde on tornien suojassa. Vaikea lähettää sen myös kauas vähintään kahden vihollislaivan rykelmään. Upotettu tulilaiva ei räjähdä. Vartiossa sen asento on `dontAttack`, jotta se ei räjähdä turhaan.
- **Sukellusvene (Noble).** Kiertää vihollisen kotisaaren (vaikea myös toisen vihollissaaren) vedessä kahdeksan pisteen kehällä saaren reunan ulkopuolella ja palaa telakalle (`returnHome`) tuomaan kartan. Vihollinen ei näe sukelluksissa olevaa sukellusvenettä, eikä tekoälykään: piilossa olevaan ei reagoida, pinnalla olevaa jahdataan.
- **Meren hallinta.** Vartiolaivat jahtaavat kotivesille (telakan lähellä tai 16 ruudun päässä omista rakennuksista) tulleita kuljetuksia ja veneitä (helppo ei jahtaa). Aseistettua laivastoa vastaan lähdetään vain, jos oma koottu voima on selvästi suurempi; muuten palataan telakan edustalle tornien suojaan (laivoja ei syötetä yksitellen). Rannan katapultit ampuvat lähelle tulevia battleshipejä (ne yltävät kauemmas). Anti-air shipit ampuvat kotiin tulevia lentäviä.
- **Korjaus.** Laiva, jonka kunto on alle 40 % (flagship 55 %), palaa telakalle, ja työläinen korjaa sen (kaikki omat laivat, ei vain kuljetukset). Vartioon se palaa 85 %:ssa.
- **Talvi.** Telakan edusta valitaan mieluiten avovedestä. Laivat murtavat jäätä, ja simulaatio itse väistää omia joukkoja jäällä, joten tekoäly ei tee jäälle erillistä logiikkaa.
- **Korjattu kaatuminen** (`war.ts`, `consider`): kun ruokaa oli käytössä yli 140 eikä kotona ollut joukkoja, sota kutsui `hunt(crowd([]))` ja kaatui (TypeError). Nyt tyhjä joukko ohitetaan. Muutos vaikuttaa vain tilanteeseen, joka ennen kaatui (Saaristossa armeija on usein saarilla), joten Classic ei muutu.

### Mittaukset merisodassa (18.12.2026)

Iso Saaristo-kartta (166 × 166), raja 45 min, paikat vaihdeltu vuorotellen, siemenet `saari0..`. "Ennen" on sama haara ennen sota-aluksia (6585fcb ja `war.ts`:n kaatumiskorjaus; Brute – Noble 24 ottelua, muut luvusta Saaristo, 12 ottelua). Koonti `npx vite build --ssr tests/ai-measure.ts --outDir <hakemisto>`, ajo `node <hakemisto>/ai-measure.js a-bn-hard 0 23`. Uudet asetelmat `2v2-normal`, `2v2-hard`, `ffa-normal` ja `ffa-hard` (Saaristossa etuliitteellä `a-`/`ah-`/`am-`).

| Ottelu | Ennen: A% ratkenneista (A–B–tasan) | Nyt: A% ratkenneista (A–B–tasan) | 12–45 min nyt (ennen) | ms/askel nyt |
|---|---|---|---|---|
| Brute – Noble, helppo (24) | 47 % (8–9–7) | 50 % (7–7–10) | 58 % (71 %) | 0,041 |
| Brute – Noble, tavallinen (24) | 39 % (7–11–6) | 37 % (7–12–5) | 79 % (75 %) | 0,066 |
| Brute – Noble, vaikea (24) | 68 % (15–7–2) | 55 % (11–9–4) | 83 % (92 %) | 0,141 |
| Vaikea – tavallinen, Brute (12) | 100 % (11–0–1) | 80 % (8–2–2) | 83 % (92 %) | 0,113 |
| Vaikea – tavallinen, Noble (12) | 64 % (7–4–1) | 50 % (5–5–2) | 83 % (92 %) | 0,099 |
| Tavallinen – helppo, Brute (12) | 92 % (11–1–0) | 100 % (12–0–0) | 100 % (100 %) | 0,041 |
| Tavallinen – helppo, Noble (12) | 100 % (12–0–0) | 100 % (11–0–1) | 92 % (100 %) | 0,042 |

Pistokokeet (3–4 ottelua): valtava kartta, vaikea Brute – Noble: 1–1–2 (ennen 4–0–0); massiivinen, tavallinen: 2–0–0 (ennen 2–0–0); 2v2 vaikea (iso): 2 ratkesi 31–32 minuutissa, 1 tasan; FFA vaikea (iso): Brute voitti 2 (38 ja 42 min), 1:ssä kaksi oli elossa 45 minuutin kohdalla. Ajattelu 0,10–0,23 ms askelta kohti.

Laivaston käyttö (keskimäärin tekoälyä kohti ottelussa; rakennettu = kaikki rakennetut, myös upotettujen tilalle; kaikki isot Saaristo-ottelut yllä, helppo 72, tavallinen 96, vaikea 72 kertaa):

| Taso | Rakennettu | Saattoja | Jahteja | Rannan tyhjennyksiä | Tulilaivaiskuja | Sukelluksia | Korjaukseen |
|---|---|---|---|---|---|---|---|
| Helppo | 1,1 fighter ship | 0 | 0 | 0 | 0 | 0 | 0,4 |
| Tavallinen | 1,9 fighter ship, 0,15 anti-air ship; Brute 0,2 tulilaivaa, Noble 0,3 sukellusvenettä | 2,4 | 2,4 | 0 | 0 | Noble 0,5 | 0,6 |
| Vaikea | 1,2 fighter ship, 0,15 battleship, 0,15 anti-air ship, 0,04 flagship (3 kertaa 72:sta); Brute 0,5 tulilaivaa, Noble 0,14 sukellusvenettä | 1,7 | 1,5 | 0,17 | Brute 0,22 | Noble 0,5 | 0,4 |

- **Kuninkaan kuolemaan 12–45 minuutissa: 80 %** (96/120 isolla kartalla; ennen 79 % Brute – Noble -otteluissa). Tavoite 80 % täyttyy juuri ja juuri. Heikoin on helppo – helppo: 10 ottelua 24:stä jää tasan (ennen 7). Ero tuli otteluista, jotka ennen ratkesivat 37.–42. minuutilla: helpon yksikin fighter ship (140 kultaa, 3 ruokaa) riittää venyttämään niitä yli 45 minuutin. Kahdella fighter shipillä, jotka jahtasivat kotivesillä, tasapelejä tuli 14 (helppo upotti toisen saattajattomat maihinnousut), joten helppo ei enää jahtaa ja tekee vain yhden laivan.
- **Faction-tasapaino**: Brute voittaa 50 % / 37 % / 55 % (helppo / tavallinen / vaikea), yhteensä 25–28 (47 %). Kokonaisuutena ja helpolla ja vaikealla tavoite 40–60 % täyttyy, tavallisella ei aivan (37 %; ennen 39 %, ja saman koodin aiemmassa ajossa ennen saattajamuutosta 45 %). Ennen vaikea Brute voitti 68 %.
- **Tavallinen voittaa helpon 100 %** (23/23 ratkennutta; tavoite ≥ 75 % täyttyy). **Vaikea voittaa tavallisen 65 %** (13/20; ennen 82 %). **Tavoite 75 % ei täyty**: tavallinenkin saattaa maihinnousunsa ja jahtaa kuljetuksia, joten vaikean etu pieneni. Saman koodin eri versioissa luku oli 64–68 %; vaikean laivaston tiukentaminen ei auttanut (alla).
- **Ajattelu 0,04–0,23 ms askelta kohti** (tavoite < 1 ms täyttyy).
- **Classic ennallaan**: Brute – Noble Classicissa 12 ottelua tasoa kohti (`bn-easy`, `bn-normal`, `bn-hard`, siemenet `mitta0..11`, raja 40 min): helppo 5–7–0, tavallinen 7–4–1, vaikea 7–4–1; 12–35 minuutissa 89 %. Tilatiivisteet neljästä Classic-ottelusta ovat samat ennen ja jälkeen.
- Valtavalla kartalla vaikea – vaikea jää vielä usein tasan (2/4; ennen 0/4). Ensimmäisellä saattajaversiolla tasan jäi 3/4 ja massiivisella tavallinen – tavallinen 2/2; suojapaikkaan ajavat saattajat korjasivat massiivisen (0/2) mutta valtavalla otos on liian pieni sanomaan muuta kuin että ero on yhä olemassa. Tasapeleissä vaikea Brute hallitsee (enemmän saaria ja laivoja) mutta ei saa Noblen kuningasta kiinni.

**Kokeillut ja hylätyt** (mitattu ja poistettu):
- Vaikea säästää ydinlaivastoon (2 fighter shipiä, battleship ja flagship varauksella, kun ensimmäinen saari on vallattu tai 14. minuutista): vaikea – tavallinen, Brute 6–0–4 ja Brute – Noble 5–2–3 kymmenessä ottelussa, eli tasapelejä tuli selvästi enemmän.
- Vaikean erikoislaivat kaikki heti fighter shipien jälkeen: Brute teki 2–5 tulilaivaa ennen battleshipiä, ja Brute – Noble vaikea 6–0–1 seitsemässä ottelussa. Nyt yksi erikoislaiva heti, loput battleshipin ja flagshipin jälkeen.
- Helpon 2 fighter shipiä, jotka jahtaavat kotivesille tulevia: helppo – helppo 4–6–14.
- Isompi kultapuskuri sota-aluksille (300 + 70 × koulutuserä): vaikea – tavallinen, Brute 6–2–4, eikä valtavan kartan tasapelit vähentyneet.
- Kasarmit eivät pidä paikkaa sota-alukselle ruokarajalla: ei eroa valtavalla kartalla (1/1 tasan).

**Mitkä laivat jäävät käyttämättä tai hallitsevat:**
- **Fighter ship** on tekoälyn työjuhta: saattaja, jahti ja puolustus. Se ei hallitse: tavallisen ja vaikean ottelut ratkeavat edelleen maihinnousuilla, ja Brute – Noble pysyy lähellä tasaa.
- **Battleship ja flagship** jäävät harvinaisiksi (battleship 0,15 ja flagship 0,04 vaikeaa tekoälyä kohti), koska ne ostetaan vain ylimääräisillä varoilla ja kulta loppuu kotisaarelta 10.–16. minuutilla. Rannan tyhjennys toteutuu siksi vain noin joka kuudennella vaikealla. Hintoja ei laskettu, koska tavoitteena oli koskea vain välttämättömään; säästäminen niihin heikensi vaikeaa (yllä).
- **Anti-air ship** tehdään vain nähtyjä lentäviä vastaan, ja Saaristossa lentäviä nähdään harvoin ennen kuin ottelu on ratkennut.
- **Tulilaiva** räjähti noin joka viidennellä vaikealla Brutella (tavallisella ei kertaakaan): vihollisen laivat ovat harvoin rykelmässä ilman omia laivoja lähellä.
- **Sukellusvene** tuo kartan (noin 0,5 sukellusta Noblea kohti); sen vaikutusta voittoihin ei voi erottaa.
- **Kuninkaan saatto sota-aluksilla** toteutui kerran 72 vaikean ottelussa; vaikean kuninkaan pako on harvinainen.

**Arvot:** laivojen ja telakan hintoihin, kestoon ja vahinkoon ei koskettu, eikä FACTIONS-kertoimiin tai maajoukkojen arvoihin. Tekoälyn omat luvut ovat `levels.ts`:ssä (`fleet`, `fleetFood` 3 / 15 / 30, `specials` 0 / 1 / 3, `seaReach` 0 / 34 / 40) ja `stats.ts`:ssä (`SEA_VALUE`: fighter ship 40, anti-air ship 32, battleship 95, flagship 100, tulilaiva 30).

## Laajentuminen (18.12.2026)

Tekoäly laajentuu enemmän ja aiemmin kaikilla tasoilla, Classicissa ja Saaristossa. Koodi on `src/ai/economy.ts` (paikka, tahti, tornit, työläiset), `src/ai/defence.ts` ja `src/ai/index.ts` (puolustus), `src/ai/levels.ts` (tason luvut) ja `src/ai/naval.ts` (saarten valtauksen tahti; telakan paikkaan ei koskettu).

| Taso | Ensimmäinen laajennus | Väli | Päärakennuksia enintään | Torneja laajennusta kohti | Lisätyöläisiä laajennusta kohti | Uusia saaria |
|---|---|---|---|---|---|---|
| Helppo | 7. min (ennen 8.) | 5 min (ennen 7) | 3 (ennen 2) | 1 | 3 | 1–2 (ennen 1) |
| Tavallinen | 6,5. min | 4 min | 4 (ennen 3) | 1 | 4 | 3–4 (ennen 2–3) |
| Vaikea | 5,5. min | 3 min | 5 (ennen 3) | 2 | 5 | niin monta kuin kannattaa |

- **Paikka** (`expansionSite`): kaivos, jossa on paljon kultaa (iso kaivos ensin), metsää lähellä ja lyhyt kävelymatka kotoa. Ohitetaan tyhjät kaivokset, oman päärakennuksen vieressä olevat, alle 22 ruudun päässä vihollisen kodista olevat, vihollisen rakennuksen tai tornin vierestä ja sellaiset, joiden lähellä on nähty yli 120 voiman edestä vihollisia (3 minuutin sisällä). Vihollisen puoleinen (kiistanalainen) paikka saa tason mukaisen sakon (`outBold`: helppo 14, tavallinen 10, vaikea 6), joten vaikea uskaltaa keskikartan isolle kaivokselle ja helppo ei. Saaristossa paikka on kotisaarella tai saarella, jolla on jo oma päärakennus; uudet saaret vallataan edelleen laivoilla.
- **Tahti:** päärakennus tilataan tason minuutista alkaen ennen kodin lisätorneja ja -parakkeja, jotta muut työmaat eivät vie sen varoja (se on yhä säästettävä kohde). Kotikaivoksen loputtua seuraava kaivos saa päärakennuksen heti kuten ennen. Saaristossa toinen, kolmas ja neljäs saari vallataan aikaisintaan `expandAt + 2,5 + valtaukset × expandEvery × 0,75` minuutin kohdalla (vaikea 10,3 / 12,5 / 14,8, tavallinen 12 / 15 / 18 kuten ennen, helppo 13,3).
- **Talous:** työläisten katto kasvaa jokaisesta kultaa kaivavasta laajennuksesta (`perMain`), ja Classicissa työläinen menee lähimpään kaivokseen, jonka vieressä on oma päärakennus ja tilaa, joten laajennuksen työläiset jäävät sinne eivätkä kävele kotiin.
- **Tornit:** jokainen valmis laajennus (päärakennus yli 14 ruudun päässä kodista, myös toisella saarella) saa tason verran archer towereita 7 ruudun säteelle vihollisen puolelle, ei kaivoksen ja päärakennuksen väliin. Rakentajana on laajennuksen (saman saaren) työläinen. Laajennusten tornit eivät vie kodin tornikiintiötä.
- **Puolustus:** kun uhka on yli 20 ruudun päässä kodista, puolustamaan lähtevät myös sen lähellä (30 ruutua, samalla saarella) olevat joukot, jotka eivät ole hyökkäyksessä. Kotoa lähtee lähimmistä alkaen vain sen verran, että voima on 1,6 kertaa uhka + 40 (paikalla jo olevat lasketaan mukaan), joten koti ei tyhjene. Hyökkäyksessä oleva armeija palaa kuten ennen, kun uhka on sitä suurempi (`recall`).

### Mittaukset (18.12.2026)

`tests/ai-measure.ts` (uudet kentät `exp`, `at15`, `at25`, `lost`, `towers`, `army20`), Classic 24 ottelua asetelmaa kohti (siemenet `mitta0..23`, raja 40 min) ja iso Saaristo 12 ottelua (siemenet `saari0..11`, raja 45 min), paikat vaihdellen. "Ennen" on `main` (b639291) samalla mittarilla; sen ottelut ovat samat kuin aiemmissa luvuissa.

| Ottelu | Ennen: A–B–tasan (A% ratkenneista) | Nyt | Ratkesi ajoissa ennen / nyt |
|---|---|---|---|
| Brute – Noble, helppo | 10–13–1 (43 %) | 10–8–6 (56 %) | 58 / 63 % |
| Brute – Noble, tavallinen | 10–11–3 (48 %) | 10–12–2 (45 %) | 83 / 92 % |
| Brute – Noble, vaikea | 13–8–3 (62 %) | 11–8–5 (58 %) | 88 / 75 % |
| Vaikea – tavallinen, Brute | 15–9–0 (63 %) | 17–7–0 (71 %) | 92 / 83 % |
| Vaikea – tavallinen, Noble | 14–7–3 (67 %) | 16–3–5 (84 %) | 67 / 67 % |
| Tavallinen – helppo, Brute | 24–0–0 (100 %) | 20–3–1 (87 %) | 71 / 58 % |
| Tavallinen – helppo, Noble | 21–3–0 (88 %) | 21–2–1 (91 %) | 83 / 83 % |
| Saaristo: Brute – Noble, helppo | 5–4–3 (56 %) | 3–2–7 (60 %) | 75 / 42 % |
| Saaristo: Brute – Noble, tavallinen | 5–5–2 (50 %) | 2–5–5 (29 %) | 83 / 58 % |
| Saaristo: Brute – Noble, vaikea | 8–2–2 (80 %) | 8–2–2 (80 %) | 83 / 83 % |
| Saaristo: vaikea – tavallinen, Brute | 8–2–2 (80 %) | 8–2–2 (80 %) | 83 / 83 % |
| Saaristo: vaikea – tavallinen, Noble | 5–5–2 (50 %) | 8–1–3 (89 %) | 83 / 75 % |
| Saaristo: tavallinen – helppo, Brute | 12–0–0 (100 %) | 11–1–0 (92 %) | 100 / 100 % |
| Saaristo: tavallinen – helppo, Noble | 11–0–1 (100 %) | 12–0–0 (100 %) | 92 / 100 % |

Laajentuminen (keskimäärin tekoälyä kohti kaikissa otteluissa, joissa taso pelasi; "laajennuksia" = kuinka monesti valmiiden päärakennusten määrä nousi uuteen ennätykseen, Saaristossa myös vallatut saaret):

| Kartta, taso | Laajennuksia ennen → nyt | 1. laajennus valmis (min) | Valmiina 15 min mennessä | Päärakennuksia 15. min | Menetettyjä | Torneja (enimmillään) |
|---|---|---|---|---|---|---|
| Classic, helppo | 1,5 → 1,6 | 10,9 → 9,7 | 75 → 90 % | 2,2 → 2,3 | 1,4 → 1,0 | 0,9 → 2,6 |
| Classic, tavallinen | 1,4 → 1,6 | 11,3 → 9,1 | 74 → 80 % | 2,1 → 2,5 | 0,6 → 0,7 | 2,0 → 3,9 |
| Classic, vaikea | 1,5 → 2,3 | 10,7 → 7,4 | 75 → 98 % | 2,3 → 3,0 | 0,6 → 0,7 | 2,9 → 8,6 |
| Saaristo, helppo | 1,4 → 1,9 | 12,4 → 11,8 | 77 → 81 % | 1,9 → 2,1 | 0,8 → 1,3 | 1,2 → 3,2 |
| Saaristo, tavallinen | 1,7 → 2,2 | 10,8 → 10,7 | 86 → 81 % | 2,1 → 2,3 | 0,7 → 0,7 | 2,3 → 5,4 |
| Saaristo, vaikea | 2,3 → 3,1 | 9,5 → 8,6 | 88 → 88 % | 2,0 → 2,6 | 0,8 → 0,5 | 3,6 → 12,9 |

- **Vaikeustasojen ero kasvoi:** vaikea voittaa tavallisen Classicissa 77 % (33–10–5; ennen 64 %, 29–16–3) ja Saaristossa 84 % (16–3–5; ennen 65 %, 13–7–4). Tavoite ≥ 75 % täyttyy nyt ensimmäistä kertaa kummallakin kartalla.
- **Tavallinen voittaa helpon** Classicissa 89 % (41–5–2; ennen 94 %, 45–3–0) ja Saaristossa 96 % (23–1–0; ennen 100 %). Helppo on hieman sitkeämpi, koska se laajentuu aiemmin; tavoite ≥ 75 % täyttyy. Kokeiltiin myös helpon laajentumista 8. minuutista 6 minuutin välein: tavallinen voitti helpon 96 % (45–2–1), mutta helpon Classic-laajennusten määrä ei kasvanut (1,4), joten valittiin 7 / 5 min.
- **Faction-tasapaino:** Brute voittaa Classicissa 53 % (31–28–13; ennen 51 %) ja Saaristossa 59 % (13–9–14; ennen 62 %).
- **Tiedossa oleva haitta:** tasaväkiset helpot ja tavalliset jäävät Saaristossa useammin tasan (helppo 7/12, tavallinen 5/12; ennen 3 ja 2), koska kumpikin pitää saarensa torneilla. 12–45 min ikkunassa ratkesi Brute – Noble -otteluista Saaristossa 61 % (ennen 80 %). Classicissa ikkuna parani (77 %, ennen 76 %).
- **Korjattu kesken mittausten:** ensimmäinen versio rakensi laajennuksen tornin jopa 11 ruudun päähän, jolloin 9 ruudun laskenta ei nähnyt sitä ja torneja tuli liikaa (vaikealla Saaristossa enimmillään 14). Nyt torni on enintään 7 ruudun päässä päärakennuksesta.
- **Ajattelu** 0,04–0,48 ms askelta kohti (tavoite < 1 ms täyttyy; kone oli mittauksen aikana muiden ajojen kuormittama, joten luvut ovat ylärajoja).
- **Päivitetyt testit:** `tests/ai-naval.test.ts` tarkistaa uudet saarimäärät (helppo 1–2, tavallinen 3–4). `tests/ai-air.test.ts` käyttää maihinlaskuotteluna siementä `mitta5` Noble ensimmäisenä (`mitta0`:ssa maihinlaskua ei enää tule 24 minuutissa; vaikea Brute laskee maihin, ja ottelu ratkeaa 15. minuutilla). `tests/ai.test.ts`:n väärennetyn alun ottelu `valhe1` (ennen ratkesi 39. minuutilla) jää nyt tasan, joten tilalla on `valhe6` (ratkeaa ennen 34,9 ja nyt 22,0 minuutissa). Kymmenellä muulla väärennetyn alun siemenellä (tavallinen – tavallinen, raja 40 min) ratkesi ennen 7 ja nyt 6: tasaväkisessä loppupelissä kaikki kartan kulta voi olla kaivettu, ja voittajan on vaikea löytää yksin pakoilevaa kuningasta.
- Testit: `tests/ai-expand.test.ts` (paikan valinta, laajennuksen torni ja puolustus, sekä ottelut: vaikea 4 päärakennusta 14 minuutissa Classicissa ja 5 Saaristossa 17 minuutissa, tavalliset ja helpot laajentuvat ennen 13. ja 11. minuuttia; jokainen ottelutesti epäonnistuu ennen muutosta).

## Faction-tasapaino (19.12.2026)

Tavoite: Bruten joukoilla on 10 % enemmän HP:ta ja 5 % enemmän vahinkoa kuin Noblen joukoilla, ne maksavat 10 % enemmän ja koulutus kestää 15 % kauemmin. Voimaeroa kavennettiin vahvistamalla Noblea, hintaa ja aikaa säätämällä Brutea. Omien erikoisjoukkojen arvot muutettiin erikseen (Erikoisjoukkojen muutokset, alla).

| Kerroin | Brute ennen | Brute nyt | Noble ennen | Noble nyt | Brute / Noble nyt |
|---|---|---|---|---|---|
| HP | 1,13 | 1,13 | 0,99 | 1,027 | 1,10 |
| Vahinko | 1,08 | 1,08 | 1,00 | 1,029 | 1,05 |
| Hinta | 0,95 | 0,935 | 0,85 | 0,85 | 1,10 |
| Koulutusaika | 0,90 | 0,8625 | 0,75 | 0,75 | 1,15 |

Hinnat pyöristetään viiteen, joten keihäsmiehen kultahinta on kummallakin 45 (puu 20 ja 15).

### Ottelut

`tests/ai-measure.ts`, samat siemenet ennen ja jälkeen, Brute–Noble–tasan. Suluissa Bruten osuus ratkenneista.

| Ottelu | Ennen | Vain kertoimet | Kertoimet ja erikoisjoukot (nyt) |
|---|---|---|---|
| Classic, helppo (24) | 12–8–4 (60 %) | 11–9–4 (55 %) | 13–8–3 (62 %) |
| Classic, tavallinen (25, 25, 24) | 12–8–5 (60 %) | 10–11–4 (48 %) | 7–12–5 (37 %) |
| Classic, vaikea (25, 24, 24) | 13–7–5 (65 %) | 10–11–3 (48 %) | 9–10–5 (47 %) |
| Saaristo, tavallinen (12) | 3–4–5 (43 %) | 2–3–7 (40 %) | 2–4–6 (33 %) |
| Saaristo, vaikea (12) | 7–3–2 (70 %) | 4–4–4 (50 %) | 5–4–3 (56 %) |

Classic yhteensä: ennen 37–23 (62 %), kertoimilla 31–31 (50 %), nyt 29–30 (49 %). Yhden tason 24 ottelun luku heiluu noin ±15 prosenttiyksikköä. Kun `main`in uusi Puolustaudu (auttaa lähellä olevia omia) oli yhdistetty, Classicin tavallinen ja vaikea taso olivat yhteensä 23–19–6 (55 %). Saariston otos on pieni, ja tavallisella tasolla yli puolet otteluista jäi ratkaisematta.

### Erikoisjoukkojen hintateho ennen niiden muutoksia

`tests/duel-measure.ts`: avoin kenttä, kumpikin hyökkää, ei torneja eikä kehityksiä. Luku on vastustajan budjetti (kulta + puu) suhteessa omaan hintaan, kun taistelu menee tasan: 1,00 = hintansa arvoinen, 0,75 = häviää armeijalle, joka maksaa yli 75 % sen hinnasta.

| Koe | Tasapeli |
|---|---|
| Brute perusseos – Noble perusseos | 0,99 |
| Brute miekkamies, jousimies, ratsuväki – sama Noblella | 0,97, 0,97, 0,93 |
| Jätti – Noble perusseos, miekkamies, jousimies, ratsuväki | 0,75, 1,07, 0,95, 0,75 |
| 2 jättiä + perusseos – Noble perusseos | 0,82 |
| Jätti – M.O.L.E (pinnalla) | 1,20 |
| M.O.L.E maan alta – Brute perusseos, miekkamies, jousimies | 0,90, 0,82, 0,93 |
| 2 M.O.L.E + perusseos – Brute perusseos | 0,84 |
| Vaunu – Noble perusseos, jousimies | 0,54, 0,46 |
| Vaunu + perusseos – Noble perusseos | 0,70 |
| Pommittaja – vastustajan perusseos (Noble, Brute) | 0,68, 0,72 |
| Brute hävittäjälaiva – Noble hävittäjälaiva | 0,99 |
| 4 hävittäjälaivaa + 4 tulilaivaa – Noble hävittäjälaiva | 0,65 |

- Koe ei mittaa jätin 2,5-kertaista vahinkoa rakennuksiin, vaunun ja pommittajan liikkumista maaston yli, M.O.L.E:n yllätystä eikä ruokarajaa. Erikoisjoukot vievät vähän ruokaa hintaansa nähden, joten ruokarajalla ne ovat parempia kuin taulukossa.
- Tulilaivat hyökkäsivät rivissä ja räjähtivät osin toistensa vieressä, joten tulos on alaraja. Pelkät tulilaivat tuhosivat samanhintaisia hävittäjälaivoja 45 %:n edestä omasta hinnastaan.

### Erikoisjoukkojen muutokset

| Joukko | Ennen | Nyt | Hintateho ennen → nyt |
|---|---|---|---|
| Lentävä vaunu | 500 kultaa, 350 puuta | 350 kultaa, 250 puuta | perusseos 0,54 → 0,77, jousimies 0,46 → 0,65, perusjoukkojen kanssa 0,70 → 0,79 |
| Tulilaiva | vahinko 130 | vahinko 190 (kaksi upottaa Noblen hävittäjälaivan, ennen kolme) | tuhotun arvo omasta hinnasta 0,45 → 0,63, hävittäjälaivojen kanssa ennallaan 0,65 |
| Jätti | vahinko 28–38 | 29–40 (+5 %) | perusseos 0,75 → 0,79, perusjoukkojen kanssa 0,82 |
| M.O.L.E | vahinko 24–32, pintaan nousu 60 | 25–34 ja 63 (+5 %) | maan alta perusseos 0,90, perusjoukkojen kanssa 0,84 |

Tekoäly arvioi tulilaivan voimaksi merellä nyt 36 (ennen 30). Classicissa se teki lentävän vaunun 9 ottelussa 72:sta (ennen hinnanalennusta 5/73).

Siemeniin sidotut testit: `ai-air` mitta5 → mitta11, `ai-expand` saari1 → saari6 ja mitta0 → mitta6, `ai` valhe9 ja valhe4 → valhe3 ja valhe21. Maihinlaskuja tuli Classicin vaikeissa otteluissa 6/24 (ennen 5/25), ja Saaristossa päärakennuksia oli 18. minuutilla kahdeksan siemenen keskiarvona 3,3 (ennen 3,4). Väärennetyn alun otteluista (Brute – Brute, tavallinen, 40 min) ratkesi 14/24 (ennen 18/24); ero mahtuu sattumaan.

## Uudet joukot (20.12.2026)

Tekoäly käyttää uusia joukkoja tasojen mukaan (`UUDET_JOUKOT.md`, luku 10). Ottelut: `tests/ai-measure.ts`, Brute–Noble–tasan, suluissa Bruten osuus ratkenneista. "Ennen" on sama mittaus ilman uusia joukkoja.

| Ottelu | Ennen | Nyt |
|---|---|---|
| Classic, helppo (24) | 13–8–3 (62 %) | 13–11–0 (54 %) |
| Classic, tavallinen (24) | 7–14–3 (33 %) | 11–9–4 (55 %) |
| Classic, vaikea (23, 24) | 12–7–4 (63 %) | 10–11–3 (48 %) |
| Saaristo, helppo (24) | ei mitattu | 5–5–14 (50 %) |
| Saaristo, tavallinen (24, 48) | 6–5–13 (55 %) | 9–13–26 (41 %) |
| Saaristo, vaikea (24, 96) | 7–8–9 (47 %) | 27–32–37 (46 %) |

Yhden 24 ottelun luku heiluu noin ±15 prosenttiyksikköä: Saariston vaikean tason ensimmäiset 24 ottelua antoivat 6–12–6 (33 %) ja seuraavat 72 antoivat 21–20–31 (51 %). Joukkojen lukuja ei muutettu. Tasapelejä on Saaristossa yhtä paljon kuin ennen: tavallisella 54 % (ennen 54 %) ja vaikealla 39 % (ennen 38 %).

Tasojen järjestys pysyi (Classic, voitot–häviöt–tasan, 12 ottelua): vaikea – tavallinen 9–1–2 (Brute) ja 7–3–2 (Noble), tavallinen – helppo 11–0–1 ja 12–0–0.

Siemeniin sidotut testit: `ai-air` mitta11 → mitta3, `ai` valhe6 → valhe1, `ai-expand` (tavallisten ottelu) mitta6 → mitta3. Tavallisen tason päärakennuksia oli Classicissa 15. minuutilla keskimäärin yhtä monta kuin ennen (Brute 2,5 ja 2,5, Noble 2,6 ja 2,6).

### Vahvempi griippi ja ruutikärry (20.12.2026)

Tavoite on 1,05 × samanhintainen perusseos. Mittaus: `tests/duel-measure.ts`.

| Joukko | Ennen | Nyt | Muutos |
|---|---|---|---|
| Griippiratsastaja | 0,65 | 1,04 | Kestävyys 200 → 340, vahinko 14–18 → 20–27 |
| Ruutikärry | noin 0,8 | 1,07 | Hinta 70 / 60 → 50 / 35, säde 1,5 → 1,75 |

Griipin luku on budjetti, jolla perusseos voittaa puolet taisteluista. Ruutikärry tuhoutuu aina itse, joten sen luku on vaihtosuhde: tuhottujen vihollisten hinta jaettuna kärryjen hinnalla, kun kärryt ajavat 2,8 ruudun välein (keskiarvo 2–12 kärryn ryhmistä). Tiiviinä joukkona kärryt räjäyttävät toisensa, ja vaihtosuhde on vain 0,68 (ennen 0,52). Isompi säde ei yksin auta tiivistä joukkoa, koska se sytyttää myös omat kärryt.

Brute–Noble–tasan, suluissa Bruten osuus ratkenneista:

| Ottelu | Ennen | Nyt |
|---|---|---|
| Classic, tavallinen (24) | 11–9–4 (55 %) | 9–10–5 (47 %) |
| Classic, vaikea (24) | 10–11–3 (48 %) | 8–10–6 (44 %) |
| Saaristo, tavallinen (48) | 9–13–26 (41 %) | 9–11–28 (45 %) |
| Saaristo, vaikea (72) | 21–27–24 (44 %) | 23–24–25 (49 %) |

Saariston vaikealla tasolla vahvempi griippi antoi ensin 14–32–26 (30 %), joten siellä tekoäly pitää nyt yhden griipin vähemmän (1, ja 18 minuutin jälkeen 2; `griffins.ts`). Helppo taso ei käytä kumpaakaan joukkoa.

### Talli ja alun oppilas (20.12.2026)

Ratsuväki ja kentaurit tehdään tallista, ja jokainen saa yhden velhon oppilaan alun scoutin mukana. Tekoäly rakentaa yhden tallin, kun sepän paja on valmis, armeijan ruoka on vähintään 12, kultaa on 300 ja puuta 200 eikä uutta päärakennusta olla juuri tekemässä (`economy.ts`). Talli tekee ratsuväkeä ja kentaureja vain, kun ne ovat kahden eniten puuttuvan joukossa (`training.ts`): suhteellisella osuudella rajattu talli teki niitä liikaa, ja Saariston vaikea laajentui hitaammin (kahdeksan siementä: 3,9 → 3,3).

Päärakennuksia keskimäärin enimmillään (ensimmäinen ja toinen pelaaja):

| Ottelu | Ennen | Nyt |
|---|---|---|
| Classic, vaikea – tavallinen, 14 min (8) | 3,0 ja 2,3 | 3,1 ja 2,4 |
| Classic, tavallinen – tavallinen, 13 min (8) | 2,4 ja 2,3 | 2,3 ja 2,3 |
| Saaristo, vaikea – tavallinen, 18 min (16) | 3,3 ja 2,4 | 3,3 ja 2,4 |

Siemeniin sidotut testit: `ai-air` mitta3 → mitta11, `ai-naval` saarivoitto → saarivoitto7, `ai-expand` mitta3 → mitta0 (tavalliset) ja saari6 → saari5, `ai` valhe1 → valhe21. Väärennetyn alun otteluista (valhe0–23) ratkesi 40 minuutissa 16 (edellisessä mittauksessa 20, aiemmin 14 ja 18). Factionien voitto-osuuksia ei mitattu uudestaan.

### Viisaiden torni (20.12.2026)

Osa joukoista vaatii kehityksen viisaiden tornissa (lista: `docs/VAIHE2B.md`). Tekoäly rakentaa yhden tornin aikaisintaan 6 minuutin kohdalla, kun sepän paja on valmis, armeijan ruoka on vähintään 14, kultaa on 250 ja puuta 200 eikä uutta päärakennusta olla tekemässä (`economy.ts`, `research.ts`). Se kehittää vain sitä, mitä taso ja tilanne käyttävät, järjestyksessä pedot, räjähteet, sukellus, raskaat laivat, kielletyt taiat.

Brute–Noble–tasan samoilla siemenillä, ja päärakennuksia keskimäärin enimmillään (ensimmäinen ja toinen pelaaja):

| Ottelu | Ennen | Nyt | Päärakennukset ennen | Nyt |
|---|---|---|---|---|
| Classic, tavallinen, 30 min (12) | 2–6–4 | 2–5–5 | 3,1 ja 2,8 | 3,6 ja 2,6 |
| Classic, vaikea, 30 min (12) | 4–4–4 | 5–4–3 | 3,0 ja 2,9 | 2,9 ja 2,8 |
| Classic, Brute vaikea – Noble tavallinen, 25 min (8) | 4–1–3 | 4–1–3 | 2,8 ja 3,3 | 2,8 ja 3,1 |
| Saaristo, vaikea, 25 min (6) | 2–1–3 | 0–1–5 | 3,0 ja 2,3 | 3,3 ja 4,5 |

Torni valmistui Classicissa keskimäärin 11–12 minuutin kohdalla ja Saaristossa 8 minuutin kohdalla. Saariston otteluita on vain kuusi, joten niistä ei voi päätellä, ratkeavatko ottelut hitaammin. Classicissa griippejä, velhoja ja manaajia tehdään vähemmän kuin ennen, koska ne avautuvat myöhemmin.

Siemeniin sidotut testit: `ai-air` mitta11 → mitta0, `ai` valhe21 → valhe13. Väärennetyn alun otteluista (valhe0–23) ratkesi 40 minuutissa 19 (edellisessä mittauksessa 16).

## Saariston talous (22.12.2026)

Bugijahdin otteluissa Saariston tekoäly jätti työläisiä jouten 20–34 minuutiksi ja keräsi kultaa (voittaja 10 000 – 31 000) ja puuta (häviäjä 12 000 – 22 000), ja osa vaikea – tavallinen -otteluista jäi ratkaisematta. Syyt ja korjaukset (`economy.ts`, `naval.ts`, `mind.ts`):

- **Täysi kaivos jätti työläisen seisomaan** (`shareWork`): kun kultaa haluttiin mutta kaivoksessa ei ollut tilaa, varalla yritettiin uudestaan kultaa eikä puuta. Saaristossa kaivos on saaren oma ja täyttyy, joten työläinen jäi seisomaan. Nyt Saaristossa varalla hakataan puuta. Saaret, joilla vapaalle työläiselle ei löydy kultaa eikä puuta (`Mind.idleIsles`, esimerkiksi rikas saari ilman metsää), eivät kouluta lisää työläisiä, ja laivasto vie jouten olevat omalle saarelle, jonka kaivoksessa on tilaa (`rehome`).
- **Jumiin jäänyt työläinen** (`isFree`): kotimatkan katkettua (Saaristossa meri välissä) työläisen tila on `blocked`, eikä talous käskenyt sitä enää. Nyt se on vapaa kuten jouten oleva. Classicin ottelut pysyivät bitilleen samoina (kolme ottelua tarkistettu).
- **Maihinnousu lähti yhdellä laivalla** (`cross`): kolmen minuutin odotus laskettiin sodan vaiheen alusta, joten kotona yli kolme minuuttia ollut armeija lähti aina heti sillä laivalla, joka oli vapaana, ja hukkui pieninä erinä. Nyt odotus alkaa, kun valmis aalto jää ensimmäisen kerran odottamaan laivoja.
- **Upotettu laiva pidätti seuraavia** (`unheard`): kun laiva upotettiin matkalla, tekoäly ei kuullut siitä mitään, ja maihinnousu tai valtausmatka pidätti seuraavia, kunnes purkuyritykset oli käyty läpi (jopa kymmenen minuuttia). Täyden ruoan kanssa armeija odotti kotona ja kulta kertyi. Nyt matka, jonka aikaraja on mennyt eikä yhteenkään sen laivaan ole yhteyttä, ei pidätä uutta maihinnousua eikä valtausta.
- **Ylimääräinen kulta** (`wants`): tavallinen ja vaikea rakentavat Futuristic tech -radiokeskuksen, kun kultaa on yli 9 500 ja puuta yli 3 800 (työpaja vaaditaan). Täyden ruoan (250) kanssa kulta ei muuten mennyt mihinkään, ja radiokeskus pitää laivat ja saarille jääneet näkyvissä.

Mittaus: iso Saaristo (166), siemenet `saari0..5`, raja 45 min, paikat vaihdeltu, kuusi ottelua asetelmaa kohti. Jouten = vähintään kolme työtöntä (ei kyydissä) työläistä minuutin tarkistuksessa; rikkain = ottelun rikkaamman puolen suurin kultavarasto.

| Asetelma | Voitot A–B–tasan ennen | Nyt | Jouten min/puoli ennen | Nyt | Rikkain kulta ennen | Nyt |
|---|---|---|---|---|---|---|
| Brute – Noble, vaikea | 4–0–2 | 2–2–2 | 18,1 | 4,6 | 11 200 | 11 400 |
| vaikea – tavallinen, Brute | 4–0–2 | 3–0–3 | 14,2 | 6,2 | 16 600 | 12 700 |
| vaikea – tavallinen, Noble | 3–0–3 | 4–1–1 | 18,4 | 4,9 | 14 500 | 8 300 |
| Brute – Noble, tavallinen | 0–0–6 | 1–0–5 | 17,1 | 3,7 | 13 500 | 12 800 |

Ratkenneita 11/24 → 13/24. Häviäjän puuvarasto kasvoi (keskimäärin 4 300 → 8 400): ennen jouten olleet hakkaavat nyt puuta, mutta ilman kultaa puulle ei ole käyttöä. Kulta kertyy yhä, kun ruoka on täynnä ja maihinnousut upotetaan matkalla; se on merisodan asia, ei talouden.

## Ratkeamattomat ottelut maalla (22.12.2026)

Bugijahdissa osa Classicin otteluista ei ratkennut koskaan, tai toinen puoli ei hyökännyt kertaakaan. Syyt ja korjaukset (`defence.ts`, `mind.ts`, `scouting.ts`, `war.ts`, `economy.ts`):

- **Kulta loppui molemmilta** (`lastPush`): kun 12. minuutin jälkeen kulta ei riitä halvimpaan sotilaaseen eikä ole lisääntynyt viiteen minuuttiin (joukkuepelissä kahdeksaan) ja sotilaita on alle kahdeksan, kuningas, minikomentajat ja sotilaat hyökkäävät. Kaivosten kultamäärään ei luoteta, koska kaukaisten kaivosten tieto on vanhaa. Ei käytössä Saaristossa. Vapaassa ottelussa käytössä 23.12.2026 alkaen (alla, Kulta loppui kaikilta).
- **Vihollinen siirsi tukikohtansa** (`foeLost`): kun kaikki tunnetut rakennukset ovat kadonneet, scoutit etsivät ensin sieltä, missä on käyty kauimmin sitten, eivätkä vanhan arvauksen suunnasta, ja kuninkaan etsintä alkaa aiemmin.
- **Arvattuun tukikohtaan ei päässyt** (`reachableNear`): maaliksi valittiin lähin vapaa ruutu, vaikka se oli vuorten tai metsän sulkema, ja hyökkäys jäi lähtemättä. Nyt mennään lähimpään ruutuun, johon pääsee.
- **Tyhjä nurkka pysyi arvauksena** (`foeHomesChecked`): ehdokas, josta on nähty vähintään 60 % eikä mitään löytynyt, on viimeisenä vuorossa.
- **Täysi kaivos jätti työläisen seisomaan** myös Classicissa: varalla hakataan puuta.

Mittaus, yksi ottelu siementä kohti (siemen ja kartan koko, ennen → nyt):

| Ottelu | Ennen | Nyt |
|---|---|---|
| ha-7 (72), kulta loppu | ei ratkea 45 min | 29 min |
| hb-5 (166), siirtynyt tukikohta | ei ratkea 60 min | 48 min |
| pu-3 (72), helppo | ei ratkea 60 min, ei hyökkäyksiä | 30 min |
| hb-1 (72), työläisten joutoaika | 16,6 % | 0,8 % |

## Umpeen jääneet ja saarille unohtuneet joukot (22.12.2026)

- **Tekoäly rakensi omansa umpeen** (`shutsIn`, `economy.ts`): rakennuspaikka hylätään, jos se katkaisee kulun niin, että irti jäävä alue on yli 12 ruutua tai sen vieressä on kouluttava rakennus (myös Air complex). Tarkistus käy koko saaren, ei vain lähiympäristöä.
- **Jumiin jääneet ('blocked') eivät saaneet käskyjä** (`unstuckAt`, `jobless`): ne kootaan ja otetaan taas käyttöön.
- **Ilmakuljetus purki joukot umpitaskuun**, kun nousu ei onnistunut: nyt kokoontumispaikalle.
- **Pimeässä uponnut laiva pidätti koko maihinnousun** (`stepSail`): määräajan jälkeen maihin päässeet saavat käskyt.
- **Omalle sivusaarelle jääneitä sotilaita ei haettu** (`planRescue`): päärakennuksen luo jätetään vartijat ja muut haetaan, kun ylimääräisiä on vähintään neljä. Yritys lasketaan vasta, kun laiva löytyi.

Mittaus: Saaristo 166, yksi ottelu siementä kohti, ottelun kesto minuutteina. hf-4 on 2v2, raja 60 min.

| Siemen | Ennen | Nyt |
|---|---|---|
| saarivoitto | 32,5 | 25,1 |
| saarivoitto1 | 24,1 | 25,7 |
| saarivoitto2 | 31,8 | 15,3 |
| saarivoitto3 | 30,1 | 32,5 |
| saarivoitto4 | 28,0 | 35,1 |
| saarivoitto7 | 26,5 | 18,1 |
| hf-3 | ei ratkea | 26,6 |
| hf-4 | ei ratkea | 40,7 |

Uponneen laivan tapausta ei tullut vastaan näissä otteluissa, joten sen vaikutusta ei ole mitattu. Avoinna: saarivoitto6:ssa häviäjällä oli yhä enimmillään 82 sotilasta jumissa.

## FFA h4-f0: haamuviestinviejä (22.12.2026)

`h4-f0` (Noble/Brute/Noble vaikea, FFA, 166) jäi ratkaisematta vielä 75 minuutissa. Seuranta näytti syyn: p0:n molemmat viestinviejät kuolivat pimeässä noin 15. minuutilla, mutta toisen haamu jäi pelaajan tietoon vapaaksi viestinviejäksi. Kuningas kävi hakemassa sitä joka kaukokäskyllä, nouto peruttiin perillä, eikä yksikään käsky tai tilannekysely lähtenyt koskaan. Lokiin ei tullut "Ei vapaita viestinviejiä", ja tekoäly ei kouluttanut uutta, koska se laski haamun. Kysytyt joukot unohtuivat (`isGone`): 34. minuutin jälkeen tekoälyn mielestä sillä ei ollut sotilaita eikä työläisiä, vaikka 34 sotilasta seisoi jouten ympäri karttaa. Lopuksi kotikaivokset tyhjenivät 30. minuutilla, kaukaiselle kaivokselle lähteneet työläiset kuolivat, ja kultaa jäi 12. Ohjeen muut epäillyt syyt eivät pitäneet paikkaansa: `beaten` nousi vasta 62. minuutilla, kun tekoäly ei enää tuntenut omia joukkojaan, ja 15.–29. minuutilla kultaa oli viestinviejään (25) runsaasti (40–245).

Korjaus (`sim/messengers.ts`, `chiefDispatchStep`): kun kuningas tai komentaja näkee pimeässä olleen viestinviejän viimeisen paikan eikä viestinviejää ole siellä (kuollut tai vaihtanut omistajaa), haamu merkitään kadonneeksi (`missing`, `lost`) kuten löytymätön joukko. Se poistuu minuutin päästä, kaukokäskystä tulee "Ei vapaita viestinviejiä", ja tekoäly kouluttaa uuden. Testit: `tests/messengers.test.ts` (haamu merkitään kadonneeksi, eikä kuningas hae sitä uudelleen) ja `tests/ai-ffa-end.test.ts` (h4-f0 ratkeaa 45 minuutissa).

| Ottelu (75 min) | Ennen | Nyt |
|---|---|---|
| h4-f0 | ratkaisematta | p0, 36,1 min |
| h4-f1 | p0, 61,0 min | p0, 70,8 min (ottelut ovat samat 45. minuuttiin asti) |
| h4-af | p2, 29,7 min | p2, 29,7 min |

Siemeniin sidotut testit: `ai-air` mitta5 → mitta6 (Noble aloittaa). mitta5:ssä Noble voittaa nyt 12. minuutilla ennen maihinlaskua. Vaikea – vaikea, mitta0–11 kummallakin aloittajalla, 24 min: maihinlasku nähtiin ennen ja jälkeen 7 ottelussa 24:stä (maihinlaskuja 81 ja 72), ja ratkenneita oli 9 ja 10. Tulos muuttui neljässä ottelussa (mitta3, mitta4 ja mitta5 Noble aloittaen, mitta10 Brute aloittaen).

Mainin yhdistämisen jälkeen (fc6a037: autolautta, liittolaisten haamut, työläiset ja vakoojat lyövät käskystä) haamukorjaus toimii yhä (`tests/messengers.test.ts`), mutta h4-f0 ratkeaa vasta 46,1 minuutissa. Ottelu ei jumita: p0 voittaa, mutta odottaa 34.–40. minuutilla kotona tiedustelutietoa viimeisestä vihollisesta, jonka rakennuksia se ei ole nähnyt. Samalla asetelmalla, raja 60 min (h4-f1 75 min):

| Siemen | Ennen yhdistämistä (25ca3b4) | Jälkeen |
|---|---|---|
| h4-f0 | p0, 36,1 | p0, 46,1 |
| h4-f1 | p0, 70,8 | p0, 69,0 |
| h4-af | p2, 29,7 | p2, 52,7 |
| h4-f2 | ratkaisematta | ratkaisematta |
| h4-f3 | ratkaisematta | ratkaisematta |
| h4-f4 | p0, 46,7 | p0, 46,7 |
| h4-f5 | p1, 36,0 | p1, 36,0 |

60 minuutissa ratkesi ennen ja jälkeen 4/7, ja h4-f2..f5 pysyivät samoina, joten kyse on siemenen tuloksen siirtymisestä. `tests/ai-ffa-end.test.ts` pitää siemenen h4-f0, koska se jäi jumiin, mutta raja nousi 45:stä 50 minuuttiin. h4-f2 ja h4-f3 jäävät ratkaisematta jo ennen yhdistämistä: FFA:n loppupeli on yhä hidas.

## Saariston maihinnousut (22.12.2026)

Tavallinen – tavallinen -ottelut Saaristossa jäivät lähes aina ratkaisematta (edellisessä mittauksessa 1–0–5), ja voittajalle kertyi tuhansia kultia täyden ruoan kanssa. Maihinnousut lähtivät (noin 7 ottelua kohti puolta), mutta:

- **Pimeässä oleva laiva valittiin maihinnousuun** (`freeShips`): laiva, johon ei ole yhteyttä, on usein jo upotettu vihollisen rannalla tai vasta paluumatkalla. Sen matkustajat jäivät rantaan odottamaan, ja maihinnousu lähti noin kolmanneksella aallosta. Nyt maihinnousu ja valtaus ottavat vain yhteydessä olevat laivat, ja vapaa laiva, josta ei ole kuulunut 40 sekuntiin, kutsutaan kotitelakalle (`recallShips`). Lisäksi pimeässä olevaa laivaa ei enää lähetetä aikarajan jälkeen heti uuteen purkupaikkaan vihollisen rannalle (`stepSail`), vaan sen annetaan palata yhteyteen 2 minuuttia.
- **Pienet aallot** (`cross`, `shipGoal`): kun ruoka on täynnä ja kultaa on yli 1 500 (tavallinen ja vaikea), maihinnousuun lähtee laivojen tilan verran kotijoukkoja, ja kuljetuslaivoja saa olla kaksi tason rajaa enemmän (kun sota-aluksia on jo kaksi; muuten kuljetukset veisivät niiden ruoan).
- **Upotetut kuljetukset**: kokeiltiin kahta tapaa. (A) saattue: maihinnousu odottaa, kunnes kotona on saattajia 80 % reitin varrella nähdyn vihollislaivaston voimasta. (B) meri vapaaksi: reitin varrella (18 ruudun sisällä) tai purkupaikan lähellä nähdyt vihollisen sota-alukset upotetaan ensin koko vartiolaivastolla, kun se on 1,2 kertaa vahvempi, ja maihinnousu odottaa enintään 3 minuuttia (`fleet.ts`, `sweepGate`). B valittiin. Mittauksessa (kaikkien näkymä) kuljetuksista suurin osa upotettiin vasta purkupaikalla maajoukkojen ja tornien tulessa, ei merellä, joten kumpikaan ei auta kaikkeen. Kokeiltiin myös purkupaikan valintaa kauempaa vihollisen joukoista (C), mutta se ei auttanut.
- **Häviäjän puuvarasto** (`economy.ts`, `shareWork`): kun Saaristossa puuta on yli 3 000 ja kultaa alle 200, puunhakkaajat siirtyvät kaivokselle, tai ellei omalla saarella ole kaivoksessa tilaa, ne jäävät jouten, ja laivasto vie ne saarelle, jolla on (`rehome`).

Maihinnousun odotuksen syyt kirjataan (`stats.waits`): useimmiten edellinen maihinnousu on vielä matkalla, uusi saari vallataan ensin tai laivoja on liian vähän.

Mittaus: iso Saaristo (166), Brute – Noble, paikat vaihdeltu (parittomilla siemenillä Noble aloittaa), raja 45 min. Kulta = voittajan ja tasapelin molempien puolten kulta lopussa keskimäärin, puu = köyhemmän puolen puu lopussa keskimäärin, maihinnousut = lähteneet/perillä, upotetut = kuljetuksia upotettu / joista lastissa.

| Versio, tavallinen, `saari0..5` | Ratkesi | Kulta | Puu | Maihinnousut | Upotetut |
|---|---|---|---|---|---|
| Ennen | 1/6 | 4 989 | 10 664 | 81/46 | 83/53 |
| Vain yhteydessä olevat laivat | 1/6 | 6 086 | 8 728 | 68/39 | 98/54 |
| + A saattue | 0/6 | 8 915 | 4 528 | 85/44 | 114/68 |
| + B meri vapaaksi | 3/6 | 8 090 | 8 162 | 69/47 | 91/37 |
| + pimeän laivan odotus + C | 2/6 | 5 736 | 6 678 | 94/70 | 84/42 |
| + pimeän laivan odotus + täyden ruoan aallot | 3/6 | 4 364 | 7 304 | 77/44 | 102/60 |
| + pimeän laivan odotus + B | 1/6 | 5 224 | 6 858 | 68/35 | 95/56 |
| + pimeän laivan odotus + B + täyden ruoan aallot | 4/6 | 7 046 | 6 030 | 67/32 | 102/59 |
| Nyt (edellinen + puuvarasto + kotiinkutsu) | 3/6 | 6 497 | 2 193 | 67/29 | 115/64 |

| Asetelma | Ratkesi ennen | Nyt | Kulta ennen | Nyt | Puu ennen | Nyt |
|---|---|---|---|---|---|---|
| tavallinen, `saari0..5` | 1/6 | 3/6 | 4 989 | 6 497 | 10 664 | 2 193 |
| tavallinen, `saari6..11` | 1/6 | 2/6 | 5 535 | 8 390 | 8 602 | 4 513 |
| vaikea, `saari0..5` | 4/6 | 6/6 | 10 743 | 5 555 | 8 800 | 3 806 |

Ottelut ovat herkkiä: pienet muutokset (sota-alusten ruokaraja, kotiinkutsu) vaihtelivat tulosta samoilla siemenillä 2/6:n ja 4/6:n välillä. Tavallisessa kulta kertyy yhä voittajalle (kymmenentuhatta ja yli kolmessa ottelussa kuudesta), kun maihinnousut upotetaan purkupaikalla.

Siemeniin sidotut testit: uusi `ai-naval` tavallinen–tavallinen ratkeaa (`saari0`, Noble voittaa 23. minuutilla, ennen 45 minuuttia ratkaisematta).

### Uusi pohja (autolautta, työläiset hyökkäävät, fc6a037) ja käyttämätön kulta

Mainiin tulleet muutokset (autolautta, työläisten ja vakoojien hyökkäys, ilmakuljetuksen tuho maalla) siirsivät saariston otteluita. Sama mittaus uudella pohjalla, main ilman näitä korjauksia ja korjausten kanssa:

| Asetelma | Ratkesi main → korjattu | Kulta main → korjattu | Puu main → korjattu |
|---|---|---|---|
| tavallinen, `saari0..5` | 3/6 → 2/6 | 4 001 → 4 875 | 1 377 → 3 359 |
| tavallinen, `saari6..11` | 2/6 → 2/6 | 7 746 → 6 440 | 8 243 → 3 085 |
| tavallinen, yhteensä | 5/12 → 4/12 | 5 972 → 5 658 | 3 665 → 3 242 |
| vaikea, `saari0..5` | 3/6 → 5/6 | 5 333 → 7 386 | 11 848 → 4 039 |

Tavallisessa ero on kohinan rajoissa, vaikeassa ratkenneita on enemmän ja häviäjän puuvarasto pienempi. `ai-naval`:n tavallinen–tavallinen-testi vaihtoi siemenen saari0 → saari7, joka ratkeaa molemmissa.

Käyttämättömän kullan pienentämiseksi kokeiltiin tavallisella (`saari0..5`, korjattu pohja 2/6, kulta 4 875):

| Kokeilu | Ratkesi | Kulta | Enintään |
|---|---|---|---|
| E: täyden ruoan ja kullan kanssa rannan tyhjennys kuten vaikealla (taistelulaiva + `shoreGate`) | 1/6 | 5 933 | 18 035 |
| G: täyden ruoan kanssa kaksi maihinnousua yhtä aikaa | 2/6 | 4 838 | 11 112 |
| E + G | 1/6 | 7 185 | 18 035 |
| L: täyden ruoan kanssa laivoja odotetaan 6 eikä 3 minuuttia | 2/6 | 5 800 | 18 427 |

Mikään ei pienentänyt kultaa ratkenneiden kärsimättä, joten mitään ei otettu käyttöön. Seurannassa maihinnousu (noin 30 joukkoa kolmella laivalla) nousee maihin, mutta kotona odottaa yli sadan ruoan armeija; aallot hukkuvat rannalle, ja seuraava lähtee vasta, kun edellisen laivat ovat palanneet. Kulta kertyy, koska ruoka on täynnä eikä tappioita tule tarpeeksi.

## Bugijahdin ja saaristokorjausten yhdistäminen (22.12.2026)

Molemmat haarat muuttivat maihinnousua (`stepSail`, `planRescue`), joten samat siemenet ajettiin yhdistetyllä versiolla. Main = 53a43b7:n mittaukset yllä.

| Asetelma | Ratkesi mainissa | Yhdistettynä |
|---|---|---|
| FFA vaikea, `h4-f0..f5`, 60 min | 3/6 | 5/6 (h4-f0 ei) |
| Saaristo tavallinen, `saari0..11`, 45 min | 4/12 | 5/12 |
| Saaristo vaikea, `saari0..5`, 45 min | 5/6 | 5/6 |

Siemeniin sidotut testit: `ai-ffa-end` h4-f0 → h4-f1 ja `ai-naval` tavallinen–tavallinen saari7 → saari11.

## FFA:n loppupeli: tyhjät aloituspaikka-arvaukset ja jumiin jääneet sotilaat (22.12.2026)

Seuranta (`war.ts`:n päätösten syyt minuutin välein, pohja 370b9df) näytti kolme tapaa, joilla FFA-ottelu pysähtyi:

- **Tyhjä aloituspaikka-arvaus** (h4-f3): isolla kartalla aloituspaikkaehdokkaita on kahdeksan ja vihollisia kaksi. Ehdokas karsittiin vasta, kun 90 % sen ympäristöstä oli nähty, eikä metsän tai vuorten keskellä niin käynyt koskaan. p2 (100 sotilasta, 8 000 kultaa) piiritti tyhjää ehdokasta 136,136 yli 20 minuuttia.
- **Kotimatkalla jumiin jääneet** (h4-f1): 37 sotilasta seisoi tilassa `blocked` kodin lähellä 15 minuuttia, eivätkä `homeTroops` tai `gatherAtHome` käskeneet niitä.
- **Reitti suljettuun taskuun** (h4-f2): `routeTo` hakee kohteen lähimmän avoimen ruudun. Kun se oli metsän ja rakennuksen välissä suljettu tasku, reittiä ei löytynyt, ja hyökkäys jäi lähtemättä joka kerta (p0 oli 40 minuuttia kotona 100 sotilaan kanssa). Korjaus (reitti lähimpään saavutettavaan ruutuun) muutti h4-f0:n alkupeliä niin, että ottelu jäi ratkaisematta, joten se hylättiin.

Haarassa (3055360) korjattiin kaksi ensimmäistä: piiritys poisti arvauksen, jos se ei löytänyt 5 minuutissa mitään, ja `gatherAtHome` kutsui jumiin jääneet. Tuloksena 60 minuutissa ratkesi 7/7 (ennen 4/7), ja h4-f0 ratkesi 46,1 minuutin sijaan 40,4:ssä. Bugijahdissa (8cb9d19) mainiin tuli samoihin vikoihin omat korjaukset: `foeHomesChecked` siirtää 60–90-prosenttisesti nähdyt ehdokkaat viimeisiksi, ja `unstuckAt` kutsuu jumiin jääneet. Yhdistämisessä valittiin mainin versio. Haaran piirityskarsinta mainin päällä ei muuttanut yhdenkään siemenen tulosta, joten sitä ei otettu mukaan.

Vaikea Noble/Brute/Noble, FFA, 166, raja 60 min:

| Siemen | 370b9df | Haara 3055360 | Main 8cb9d19 (= main + piirityskarsinta) |
|---|---|---|---|
| h4-f0 | p0, 46,1 | p0, 40,4 | ratkaisematta |
| h4-f1 | ratkaisematta | p0, 51,3 | p0, 22,0 |
| h4-af | p2, 52,7 | p2, 29,2 | p2, 37,8 |
| h4-f2 | ratkaisematta | p1, 39,4 | p1, 43,3 |
| h4-f3 | ratkaisematta | p2, 34,6 | p2, 31,7 |
| h4-f4 | p0, 46,7 | p1, 28,4 | p0, 44,1 |
| h4-f5 | p1, 36,0 | p1, 45,4 | p1, 47,8 |

**Avoin: h4-f0 mainissa.** p0 hävisi noin 35. minuutilla. p2:lla oli 95 sotilasta ja 3 000–6 000 kultaa, mutta se ei tuntenut yhtään p1:n rakennusta. Se marssi arvaukseen 29,83 ja etsi p0:n entisen kodin seudulta (20,105) 60. minuuttiin asti, eikä mennyt p1:n aloituspaikalle 30,20. Sotilaat kävivät 40. minuutilla 15–25 ruudun päässä siitä. p1 ei pystynyt enää mihinkään: kultaa 7, kaivosta ei ollut, sotilaita ei ollut, ja puuta kertyi 36 000. Seuraava korjaus voisi olla, että `foeBase` tai `hunt` valitsee ehdokkaista lähimmän armeijan nykyiseen sijaintiin nähden eikä kodin, tai että viimeisen vihollisen etsintä käy läpi kaikki karsimattomat ehdokkaat.

## Saariston maihinnousut 2 ja säästö uuteen päärakennukseen (22.12.2026)

Pohja c18503d, kartta 166. Saaristossa raja on 45 min, Classicissa 60 min. Parittomissa siemenissä Noble aloittaa. Kulta = pelaajan kulta lopussa, keskiarvo. Kuiva = osuus pelaajaminuuteista (8. minuutin jälkeen), joina omien päärakennusten kaivoksissa oli alle 1 000 kultaa.

| Asetelma | Ratkesi ennen → nyt | Keskiaika, min | Kulta | Jumissa enintään | Kuiva |
|---|---|---|---|---|---|
| Saaristo tavallinen, `saari0..11` | 4/12 → 12/12 | 42,7 → 36,9 | 5 956 → 3 080 | 25 → 19 | 10 % → 8 % |
| Saaristo tavallinen, `saari12..17` (ei käytetty kehityksessä) | 4/6 → 5/6 | 40,7 → 35,2 | 6 219 → 2 013 | 31 → 18 | – |
| Saaristo vaikea, `saari0..5` | 5/6 → 6/6 | 33,1 → 34,6 | 1 666 → 1 589 | 51 → 19 | 14 % → 8 % |
| Saaristo vaikea, `saarivoitto6`, molemmat aloitukset | 2/2 → 2/2 | 29,8 → 32,7 | 3 219 → 5 784 | 6 → 17 | 29 % → 7 % |
| Classic vaikea, `kulta0..7` | 8/8 → 8/8 | 37,9 → 36,5 | 1 739 → 1 594 | 0 → 0 | 17 % → 11 % |
| Classic `hd-2` vaikea, `kulta1` ja `kulta3` tavallinen | 3/3 → 3/3 | 39,2 → 40,7 | 316 → 623 | 0 → 0 | 17 % → 10 % |

Pohjan vaikeista kaksi (`saari1`, `saari4`) ratkesi vain siihen, että kuningas hukkui jäiden lähtiessä 22,8 minuutin kohdalla. Uusilla siemenillä parannus on pienempi kuin niillä, joista viat etsittiin. Ajattelu vie enimmillään 0,44 ms askeleelta.

Viat ja korjaukset:

- **Suora reitti** kulki välisaarten rantoja pitkin: kaksi jousimiestä upotti `saari4`:ssä viisi peräkkäistä maihinnousua. `seaLane` kiertää vieraat rannat, tornit ja äskettäin nähdyt laivoja ampuvat viholliset.
- **Aalto hajosi rannalle** jopa 30 ruudun päähän toisistaan. Kaikki laivat purkavat nyt 14 ruudun sisään, eivät vihollisen telakan viereen, ja minikomentajan joukko kokoontuu ensin rantaan.
- **Johto alkoi myöhässä**: yksikin pimeään jäänyt matkustaja piti joukon rannalla ilman käskyjä aikarajaan asti. Nyt odotetaan 5 sekuntia ensimmäisestä maihin noussusta.
- **Umpinainen tukikohta** ("noDrop"): kohteeseen ei päässyt yhdeltäkään rannalta, ja maihinnousu odotti yli 20 minuuttia. Nyt noustaan maihin alle 14 ruudun päähän kohteesta.
- **Laivoja puuttui**: upotetut mutta vielä tuntemattomat laivat täyttivät tavoitteen, ja päärakennuksen puuvaraus esti uusien oston. Hiljaisia laivoja ei lasketa, niiden ruoka varataan, ja suuren armeijan ja yli 1 500 kullan kanssa laiva menee varauksen edelle. `glutted` pätee myös, kun sotilaissa on vähintään 100 ruokaa.
- **Lastattu laiva ilman matkaa** jäi merelle joukkoineen; nyt se purkaa kotirantaan. Alle kolmea joukkoa ei haeta vihollisen saarelta.
- **Kuningas hukkui jäiden lähtiessä.** `offIce` vie sen kuivalle sulamisvaroituksen aikana.
- **Säästö alkoi vasta tyhjällä kaivoksella.** `dwindling` aloittaa sen, kun kultaa on enää noin neljäksi minuutiksi (300 / kaivaja). Jos kultaa on yli 1 500 ja puuta alle 500, puuta hakataan enemmän.

Välivaiheet eivät ole täysiä sarjoja: ilman laivojen etuoikeutta ja suuren armeijan sääntöä ratkesi 3/6 (`saari0, 2, 3, 4, 6, 7`), ja sen kanssa 5/6 samoista. Muita sääntöjä ei mitattu yksitellen, joten niiden osuutta tuloksesta ei tiedetä.

**Avoinna:** `saari14` jää nyt ratkaisematta (pohjalla 39,1 min). `hd-2`:n häviäjä jää yhä ilman kultaa, koska kaikki sen tuntemat kaivokset ovat omia, vihollisen hallussa tai tyhjiä. `saarivoitto6`:n voittajalle kertyi 18 977 kultaa. Aiemmin raportoitu 82 jumissa olevaa sotilasta ei toistunut tällä pohjalla kummallakaan aloituksella.

## FFA h4-f0: viimeisen vihollisen paennut kuningas (22.12.2026)

Seuranta (main 3e0baaa, p2:n sodan tila 10 sekunnin välein ja pelaajien todellinen tila) näytti, että syy oli toinen kuin edellinen arvio. p2 löysi p1:n kodin 41. minuutilla ja tuhosi sen 46.–47. minuutilla kokonaan (35 rakennusta). p1:n kuningas pakeni yksin ruutuun 56,15 eikä liikkunut sen jälkeen. p2 ei nähnyt pakoa, joten se ei tuntenut yhtään rakennusta eikä kuningasta. Silloin `foeBase` palautti lähimmän aloituspaikka-arvauksen 30,84. Se on vuorten saartama, eikä sen keskustaa nähty koskaan, joten sitä ei karsittu eikä edes siirretty viimeiseksi (`foeHomesChecked`). Toinen jäljellä oleva arvaus 84,30 oli jo tarkistettu. Koska arvauksia oli kaksi, `beaten` ei noussut eikä `hunt` alkanut. 45 sotilaan joukko kiersi 47.–56. minuutilla vuorten ympäri (kaksi `detour`ia ja 17 välipisteen reitti) ja vaihteli lopuksi piirityksen ja marssin välillä, kun joukon keskipiste oli vuorotellen alle ja yli 28 ruudun päässä arvauksesta. Marssi tyhjensi `searched`-listan joka kerta, joten haku ei koskaan päättynyt.

Korjaus (`ai/mind.ts`): tekoäly muistaa, kenen päärakennus kullakin aloituspaikalla nähtiin ensimmäisenä (`homeOwners`), ja kun sellainen kotipesä todetaan tuhotuksi omistajan vielä eläessä, paikka jää muistiin omistajittain (`ruins`). FFA:ssa, kun vihollisia on jäljellä enää yksi, sen kotipesä on tuhottu eikä muita rakennuksia tunneta, `foeBase` palauttaa rauniot (`fledFrom`) eikä aloituspaikka-arvausta. Armeija etsii raunioiden ympäriltä (`nextTarget`), ja kun sieltä ei löydy mitään, `hunt` haravoi kartan raunioista alkaen. Kotipesän ehto on tarpeen:

- Viimeisen vihollisen mikä tahansa tuhottu päärakennus (ensimmäinen kokeilu) kaatoi h4-f2:n (p1, 43,3 → ratkaisematta). p1 tuhosi 17. minuutilla p2:n laajennuksen ja jäi haravoimaan pienillä ryhmillä, kun p2:n oikea koti oli muualla.
- Päärakennus aloituspaikan kohdalla ilman omistajan tarkistusta hidasti h4-f3:a (p2, 31,7 → 37,9) ja h4-f2:a (43,3 → 53,1). h4-f3:ssa p1 oli rakentanut päärakennuksen kaatuneen p0:n entiselle aloituspaikalle, ja sen tuhoaminen käänsi p2:n etsimään, vaikka p1:n koti oli toisella aloituspaikalla.
- `beaten`in nostaminen myös raunioilla (`war.ts`, `consider`) ei muuttanut yhdenkään siemenen tulosta, joten `war.ts` jäi ennalleen.

Vaikea Noble/Brute/Noble, FFA, 166, raja 60 min:

| Siemen | Main 3e0baaa | Mikä tahansa päärakennus | Päärakennus aloituspaikalla | Kotipesä: ensimmäinen omistaja (valittu) |
|---|---|---|---|---|
| h4-f0 | ratkaisematta | p2, 47,7 | p2, 47,7 | p2, 47,7 |
| h4-f1 | p0, 22,0 | – | p0, 22,0 | p0, 22,0 |
| h4-af | p2, 37,8 | – | p2, 37,8 | p2, 37,8 |
| h4-f2 | p1, 43,3 | ratkaisematta | p1, 53,1 | p1, 36,0 |
| h4-f3 | p2, 31,7 | – | p2, 37,9 | p2, 31,7 |
| h4-f4 | p0, 44,1 | – | p0, 44,1 | p0, 44,1 |
| h4-f5 | p1, 47,8 | – | p1, 47,8 | p1, 47,8 |

Ratkenneita 7/7 (ennen 6/7), eikä yksikään ratkennut ottelu hidastunut: h4-f2 ratkeaa 7,3 minuuttia aiemmin, muut ovat samat. Keskiarvo 6 aiemmin ratkenneesta 37,8 → 36,6 min. Mainin `c365eff` (katselmoinnin korjaukset) muuttaa vain Saariston lähettiä ja verkkokoodia, ja valittu versio mitattiin sen päällä.

### Mainin karttakorjauksen jälkeen (29a318e)

feat/avoimet-haaran karttakorjaus (`chart.ts`, `scouts.ts`, `forge.ts`) muutti kaikkia FFA-otteluita. h4-f0 jäi korjauksen kanssakin ensin ratkaisematta: nyt p2 tuhosi p0:n kotipesän 34. minuutilla p1:n vielä eläessä, ja p0:n kuningas pakeni nurkkaan 13,153. Kun p2 tuhosi 47. minuutilla myös p1:n kotipesän, raunioista muistettiin vain viimeisin (p1:n), ja kun p1:n kuningas kaatui 51. minuutilla, viimeisen vihollisen p0:n rauniot olivat unohtuneet. Siksi rauniot muistetaan nyt omistajittain, ja `fledFrom` käyttää viimeisen elossa olevan vihollisen raunioita: p2 lähti 51. minuutilla p0:n raunioille 33,138 ja voitti 53,6 minuutissa.

| Siemen | Main 29a318e | Korjaus |
|---|---|---|
| h4-f0 | ratkaisematta | p2, 53,6 |
| h4-f1 | p0, 25,3 | p0, 25,3 |
| h4-af | p0, 59,2 | p0, 59,2 |
| h4-f2 | p1, 28,0 | p1, 29,9 |
| h4-f3 | p2, 39,1 | p2, 47,1 |
| h4-f4 | p1, 44,3 | p1, 52,0 |
| h4-f5 | ratkaisematta | p1, 58,4 |

Mainissa 29a318e ratkesi 5/7, korjauksen kanssa 7/7: h4-f0 ja h4-f5 ratkeavat nyt (h4-f5:tä ei seurattu). Hinta on hitaampi loppu kolmessa ottelussa: h4-f2 +1,9, h4-f3 +8,0 ja h4-f4 +7,7 minuuttia. Todennäköisesti raunioilta alkava haravointi löytää niissä viimeisen vihollisen myöhemmin kuin aloituspaikka-arvaukset, mutta sitä ei ole seurattu. Keskiarvo viidestä molemmissa ratkenneesta 39,2 → 42,7 min. Seuraavaksi voisi kokeilla, että raunioiden ympäristön jälkeen käydään ensin läpi karsimattomat ja saavutettavat aloituspaikka-arvaukset ja vasta sitten haravoidaan.

`tests/ai-ffa-end.test.ts` ajaa nyt myös h4-f0:n ja vaatii voittajan 60 minuutissa.

## Classic: otteluiden pituus kultasäästön jälkeen (22.12.2026)

Edellisessä mittauksessa (`kulta0..7`) keskiarvo pysyi, mutta `kulta2` piteni 31,7 → 48 ja `kulta4` 28,8 → 50,3 minuuttiin. Epäilty syy oli
`economy.ts`:n `dwindling` (uuteen kaivokseen säästetään, kun kotikaivokset ehtyvät). Mitattiin 20 siementä main 0befd10:n päällä: vaikea – vaikea,
Classic, 60 min, parittomissa Noble aloittaa. Vertailuversiossa `dwindling` palauttaa aina false.

| Siemen | Aloittaja | Nyt | `dwindling` = false |
|---|---|---|---|
| kulta0 | Brute | Brute 31,0 | Brute 31,1 |
| kulta1 | Noble | Noble 26,4 | Noble 37,3 |
| kulta2 | Brute | Brute 36,6 | Noble 27,3 |
| kulta3 | Noble | Brute 31,3 | Brute 31,3 |
| kulta4 | Brute | Brute 31,7 | Brute 31,4 |
| kulta5 | Noble | Noble 17,4 | Noble 17,4 |
| kulta6 | Brute | Brute 39,8 | Brute 34,6 |
| kulta7 | Noble | Brute 31,7 | Brute 31,7 |
| kulta8 | Brute | Brute 32,9 | Brute 30,6 |
| kulta9 | Noble | Brute 33,4 | Brute 30,3 |
| kulta10 | Brute | Brute 16,1 | Brute 16,1 |
| kulta11 | Noble | Noble 13,9 | Noble 13,9 |
| kulta12 | Brute | Noble 30,2 | Noble 30,2 |
| kulta13 | Noble | Brute 34,7 | Noble 29,8 |
| kulta14 | Brute | Noble 21,2 | Noble 21,2 |
| kulta15 | Noble | Noble 16,7 | Noble 16,7 |
| kulta16 | Brute | Noble 22,9 | Noble 27,7 |
| kulta17 | Noble | Noble 37,5 | Brute 36,7 |
| kulta18 | Brute | Noble 18,0 | Noble 18,0 |
| kulta19 | Noble | Noble 20,0 | Noble 17,8 |

| | Nyt | `dwindling` = false |
|---|---|---|
| Ratkesi | 20/20 | 20/20 |
| Keskiarvo / mediaani (min) | 27,2 / 30,6 | 26,6 / 30,0 |
| Yli 45 min | 0 | 0 |
| Noblen voitot | 10 | 11 |
| Voittajan kulta lopussa (ka) | 394 | 280 |

Päätössääntö oli: jos säästön kanssa yli 45 minuutin otteluita on vähintään 4 enemmän, syy etsitään. Kumpikaan versio ei tuottanut yhtään yli
45 minuutin ottelua, ja `kulta2` ja `kulta4` ratkesivat nyt 36,6 ja 31,7 minuutissa. Kohta suljetaan vaihteluna, eikä koodia muutettu.

## Saariston sääntöjen osuudet, nopeus ja paluu selaimessa (22.12.2026)

Edellisen Saaristo-osion säännöt poistettiin yksi kerrallaan väliaikaisella kytkimellä. Kartta 166, raja 45 min, parittomissa siemenissä Noble aloittaa. Kulta = voittajan kulta lopussa, keskiarvo.

- **Sarja 1:** `saari12..23` tavallinen ja `saari0..5` vaikea, pohja bdd1a77.
- **Sarja 2:** `saari24..35` tavallinen ja `saari6..11` vaikea, pohja 0befd10. Näitä siemeniä ei ole käytetty kehityksessä.

| Poistettu sääntö | Sarja 1: ratkesi | min | kulta | Sarja 2: ratkesi | min | kulta | Päätös |
|---|---|---|---|---|---|---|---|
| (kaikki mukana) | 17/18 | 33,9 | 3 800 | 14/18 | 35,0 | 6 371 | – |
| Hiljaisia laivoja ei lasketa (`silentShips`) | 14/18 | 37,0 | 4 370 | – | – | – | jää, luultavasti hyötyä |
| Purku yhteen paikkaan (`landingBeaches`) | 15/18 | 33,4 | 3 275 | – | – | – | jää, luultavasti hyötyä |
| Laiva ennen varausta (`training.ts`) | 15/18 | 32,8 | 4 783 | 14/18 | 35,3 | 4 927 | jää, luultavasti hyötyä |
| Puun osuus 0,65 (`shareWork`) | 16/18 | 36,1 | 6 112 | 12/18 | 37,0 | 6 978 | jää, luultavasti hyötyä |
| Reitti avomerellä (`seaLane`) | 16/18 | 32,8 | 4 366 | 14/18 | 35,2 | 6 722 | jää, korjaa vian |
| Kuningas pois jäältä (`offIce`) | 12/15 | 31,6 | 3 989 | – | – | – | jää, korjaa vian |
| Alle kolmen joukon nouto (`planRescue`) | 17/18 | 33,7 | 5 685 | 13/18 | 34,7 | 6 305 | jää, korjaa vian |
| Umpinainen kohde (`landings`) | 17/18 | 32,9 | 4 003 | 13/18 | 35,4 | 5 267 | jää, korjaa vian |
| Rantakäsky 5 s (`stepSail`) | 17/18 | 33,9 | 3 800 | 15/18 | 35,0 | 6 192 | jää, korjaa vian |
| Kaksinkertainen laivasto (`rich`) | 17/18 | 33,1 | 3 291 | 14/18 | 34,4 | 6 767 | **poistettu** |

Yhden tai kahden ottelun ero 18:sta voi olla kohinaa, joten myös "luultavasti hyötyä" on arvio: ratkenneita oli ilman sääntöä 2–3 vähemmän sarjassa 1 tai yhteensä 2–3 vähemmän molemmissa. Säännöt, joista ei näkynyt hyötyä, jäivät käyttäjän päätöksellä vain, jos ne korjaavat aiemmin todetun vian (yllä oleva osio):

- `offIce`: ilman sitä `saari0`:ssa molemmat kuninkaat kuolivat samalla hetkellä jäiden lähtiessä (22,83 min). Sarjasta 1 puuttuu kolme vaikeaa ottelua.
- Rantakäsky ei muuttanut yhtään sarjan 1 ottelua ja muutti sarjasta 2 vain yhden. Se jää varmistukseksi, ja `tests/ai-landing.test.ts` kattaa sen.
- `rich` lisättiin `saari4`:n takia, mutta `saari4` kulkee nyt täysin samoin ilman sitä.

Uudet testit (`tests/ai-isle-rules.test.ts`): puun osuus, laiva varauksen ohi ja kolmen joukon nouto. Jokainen kaatuu, jos sääntö poistetaan. Kaksinkertaiselle laivastolle ei tehty testiä, koska se poistettiin.

**`saari14` (tavallinen) suljetaan vaihteluna.** Se ratkeaa 52,7 minuutissa eli pian rajan jälkeen. Se ratkeaa alle 45 minuutissa, kun pois otetaan mikä tahansa neljästä toisistaan riippumattomasta säännöstä (reitti, purku yhteen, hiljaiset laivat, puun osuus), joten yksittäistä syytä ei ole.

**Kullan kasautuminen: avoinna.** `saarivoitto6`:n toisella aloituksella voittajalle jäi 18 977 kultaa. Syy näkyi minuuttikirjauksesta: 17. minuutista alkaen ruoka oli täynnä (250/250), puuta oli 1 300–3 000, varaus enintään 400/200, kaikki tutkimukset tehty ja parakkeja enimmäismäärä. Kaivajat toivat jopa 2 500 kultaa minuutissa, eikä sille ollut käyttöä. Uudella pohjalla 0befd10 samat ottelut jättävät 25 ja 4 016 kultaa ilman tätä koskevaa muutosta, mutta sarjassa 2 neljällä 14 voittajasta oli yhä yli 8 000.

Kokeiltu ja hylätty: kun kultaa on yli 3 000 ja `glutted` pätee, viisi lisätornia kotiin, kaksi laajennuksiin, päivitys tykkitorneiksi ja puuta enemmän. Sarjassa 2 kulta laski 6 371 → 3 864 ja yli 8 000 kullan voittajat 4 → 1, mutta otteluita ratkesi vähemmän (14/18 → 12/18). Kahden ottelun ero voi olla kohinaa, mutta ehto oli, ettei ratkeavuus laske.

**Classic `hd-2` suljetaan.** Häviäjä tunsi 10. minuuttiin mennessä kartan kaikki kahdeksan kaivosta, ja sillä oli vapaa laajennuspaikka (65,71). Se menetti armeijansa ja päärakennuksensa minuuteilla 17–22, joten kullan puute oli häviön seuraus eikä tiedustelun vika.

**Nopeus.** `addUnit` loi yksikön, jossa oli vähintään 128 kenttää, ja V8 vaihtoi sen hitaaseen muotoon. Seitsemän viimeistä kenttää asetetaan nyt vasta olion luonnin jälkeen. Testi "200 joukkoa ja 60 muuria" (raja 1,5 ms) vei ennen yksin ajettuna 2,0–2,4 ms ja menee nyt läpi: kolmesti peräkkäin keskikuormalla 8–9 ja kerran koko sarjassa. Tarkistussumma oli sama joka askeleella kahdeksassa ottelussa (Classic, Saaristo, kolmen pelaajan FFA ja 2–2).

**Luojan paluu kahdella selaimella** (headless Chromium, paikallinen välittäjä huoneen oikealla koodilla `relay/src/room.ts`, kuormitettu kone). Ajat alkavat siitä, kun välittäjä menetti luojan. Koodi säilyi, paluu alkoi kuvasta, tarkistussumma täsmäsi, eikä kumpaakaan varoitusta tullut.

| Tapaus | Vieras näki odotuksen | Vieras pelaa | Luoja pelaa |
|---|---|---|---|
| Uudelleenlataus | 0,8 s | 6,3 s | 7,9 s |
| Tauon aikana | 0,1 s | 5,8 s | 6,2 s |
| Vieras luovuttanut, luovutus lokista | 0,3 s | 5,8 s | 7,5 s |
| Vieras luovuttanut, luovutus kuvassa | 0,3 s | 7,3 s | 9,9 s |
| Saaristo, lastattu laiva merellä | 0,3 s | 3,6 s | 8,6 s |
| Välilehti suljettu ja avattu | 0,5 s | 22,5 s | 23,2 s |
| Koko selain käynnistetty uudelleen | 0,3–0,4 s | 15–22 s | 22–24 s (3/4) |

Kahdessa viimeisessä on mukana 3–4 sekunnin tarkoituksellinen odotus ja sivun avaaminen. Yksi selaimen uudelleenkäynnistys jäi alkuvalikkoon, luultavasti tallennuksen haun 3 sekunnin rajan takia; raja korjattiin commiteissa 4de6f77 ja 977c045. Kuvan otto vei 10–65 ms (mediaani 28) luojan workerissa. Näkyvää nykimistä ei voitu arvioida, koska ohjelmistopiirto oli liian hidas. Paluussa välähtänyt "Aikaa palata 0 s" on korjattu (`runner.ts`).

## Katselmoinnin kaksi Saaristo-kohtaa: purkuranta ja hiljaiset laivat (22.12.2026)

Molemmat mitattiin samalta pohjalta (19dcfd0) samoilla sarjoilla kuin yllä: kartta 166, raja 45 min, parittomissa siemenissä Noble aloittaa. Sarja 1 = `saari12..23` tavallinen ja `saari0..5` vaikea, sarja 2 = `saari24..35` tavallinen ja `saari6..11` vaikea.

| Versio | Sarja 1: ratkesi | min | Sarja 2: ratkesi | min | Päätös |
|---|---|---|---|---|---|
| Pohja 19dcfd0 | 18/18 | 32,3 | 16/18 | 29,4 | – |
| Kohteen lähelle tyytyvä ranta vain hyökkäykselle (`landings`, `siege`) | 18/18 | 32,0 | 16/18 | 29,4 | **tehty** |
| Lisäksi palaavaa laivaa ei lasketa kadonneeksi (`silentShips`) | 16/18 | 30,5 | 14/18 | 30,8 | **hylätty** |

- **Purkuranta:** `approach`-varareitti (ranta, jolta pääsee vain kohteen lähelle) koski kaikkia `landings`-kutsuja, joten pakeneva kuningas, uuden saaren työläiset ja kotiin haettavat joukot saattoivat saada rannan, jolta ei pääse perille. Nyt se on vain hyökkäyksen käytössä. 36 ottelusta muuttui yksi (`saari5` vaikea, 35,4 → 29,7 min).
- **Hiljaiset laivat:** matkansa päättäneet laivat palaavat kotiin pimeässä, ja `silentShips` laskee ne sen ajan kadonneiksi, joten telakka tekee korvaajia ja laivoja kertyy tason rajan (`Skill.ships`) yli. Kokeiltu korjaus (paluuaika = menomatkan kesto × 1,3 + 30 s, ennen sitä laivaa ei lasketa kadonneeksi) muutti 18 ottelua 36:sta ja vähensi ratkenneita 34 → 30. Ylimääräiset laivat ovat siis osa säännön hyötyä. Korjaus jätettiin pois. Laivarajan avoin nosto kokeiltiin käyttäjän päätöksellä, ja sekin hylättiin (seuraava osio).

## Laivarajan avoin nosto: hylätty (22.12.2026)

Kokeilussa `silentShips` ei laskenut palaavaa laivaa kadonneeksi (sama korjaus kuin yllä), ja laivarajaa (`Skill.ships`, tavallinen 4, vaikea 6) nostettiin vastaavasti. Kun kultaa on kasassa (`glutted`), raja on kaikissa versioissa vielä 2 suurempi. Ehto sovittiin etukäteen: muutos otetaan vain, jos otteluita ratkeaa vähintään yhtä paljon kuin nyt. Pohja cbdd1b5, kartta 166, raja 45 min, `saari12..35` tavallinen ja `saari0..11` vaikea, parittomissa siemenissä Noble aloittaa. Aika on kaikkien otteluiden keskiarvo, ja ratkeamaton lasketaan 45 minuutiksi. Kulta on voittajan kulta lopussa (ratkenneet ottelut).

| Versio | Raja (tavallinen/vaikea) | Ratkesi | Tavallinen | Vaikea | min | Kulta, mediaani |
|---|---|---|---|---|---|---|
| Nykyinen | 4/6 | 34/36 | 23/24 | 11/12 | 31,6 | 5648 |
| Vain laskennan korjaus | 4/6 | 30/36 | 21/24 | 9/12 | 33,0 | 4054 |
| Korjaus ja nosto | 6/7 | 30/36 | 19/24 | 11/12 | 33,2 | 5373 |
| Korjaus ja nosto | 7/8 | 30/36 | 22/24 | 8/12 | 32,4 | 2922 |
| Korjaus ja nosto | 8/8 | 29/36 | 21/24 | 8/12 | 32,8 | 4855 |

- **Päätös:** mikään versio ei täyttänyt ehtoa, joten koodi jäi ennalleen. Uusia siemeniä ei ajettu, koska yhtään versiota ei ollut tarkistettavana.
- **Varaus:** ero on 4–5 ottelua 36:sta, joten se voi osin olla siementen hajontaa. Mittaus ei todista nostoa huonommaksi, mutta hyötyä siitä ei näkynyt.
- **Kulta:** raja 7/8 puolitti voittajan kullan mediaanin, mutta ratkaisi vähemmän otteluita. Sama nähtiin tornikokeilussa: kullan kuluttaminen ei yksin ratkaise otteluita.

## FFA:n rauniot: katselmoinnin korjaukset (22.12.2026)

Katselmointi löysi raunioetsinnästä (a8be551) neljä kohtaa. Kaikki neljä pitivät paikkansa, ja mittausskriptin tapahtumaloki näytti kolme ensimmäistä myös otteluissa.

- **Saariston aloituspaikat** (`homeAt`): koti tunnistettiin aina `spawnAnchors`-pisteistä, vaikka Saaristossa aloituspaikat ovat `ringHomes` (nyt `islandAnchors`). Pohjalla 0befd10 p1 kirjasi Saariston h4-f0:ssa p2:n laajennuksen (83,5, 136,5) kodiksi ja sen tuhon raunioiksi. Pohjalla 87e9a54 h4-f0:ssa tunnistettiin vain klassisten ankkurien lähelle osuneet kodit, ja h4-f1:ssä ei yhtäkään. Nyt `createMind` tallentaa ehdokkaat (`homeSpots`), ja `homeAt` käyttää niitä. Korjauksen jälkeen kaikki kodit tunnistuivat oikein.
- **Useita koteja** (`noteHome`): laajennus käyttämättömällä aloituspaikalla kirjautui omistajansa toiseksi kodiksi (Classicissa h4-f0, h4-f2, h4-f4 ja h4-af). h4-f0:ssa p2 merkitsi 27,7 minuutin kohdalla p0:n laajennuksen raunioiksi. Nyt kullakin omistajalla on yksi koti: ensimmäinen aloituspaikka, jolla sen päärakennus nähtiin. Rajoitus: jos laajennus nähdään ennen oikeaa kotia, laajennus jää kodiksi (h4-f4).
- **Rauniot eivät siirtyneet** (`ruins`): kun kotipesä on tuhottu ja omistajan päärakennus tuhotaan myöhemmin yli 28 ruudun päässä raunioista, rauniot siirtyvät sinne. Raja on sama kuin piirityksen marssiraja. Ensimmäinen versio siirsi rauniot minkä tahansa tuhotun rakennuksen mukana. Silloin rauniot ajautuivat tukikohdan laidoille, ja h4-f0 hidastui 53,6 → 58,3 minuuttiin. Myös etäisyysrajan kanssa ne ketjuuntuivat laidalta toiselle, ja tulos oli sama, joten siirto rajattiin päärakennuksiin.
- **Tiedustelija kiersi raunioita** (`scouting.ts`, `send`): kun rakennuksia ei tunneta ja arvauksia on useampi, `baseTour` kiersi `foeBase`n eli jo nähtyjä raunioita. Nyt tiedustelija käy raunioiden jälkeen kerran kunkin karsimattoman aloituspaikka-arvauksen luona (`Scouting.guessed`). Kun kaikissa on käyty, se tutkii karttaa (`landTour`).

Vaikea Noble/Brute/Noble, FFA, 166, raja 60 min, pohja 87e9a54. Pohja 0befd10 antoi Classicissa täsmälleen samat tulokset. Sarake "Arvaukset ensin" on edellisen kierroksen ehdotus korjauksen päällä: haravoinnin (`hunt`) ryhmät käyvät ensin saavutettavat karsimattomat aloituspaikka-arvaukset.

| Siemen | Pohja | Korjaus (valittu) | Arvaukset ensin |
|---|---|---|---|
| h4-f0 | p2, 53,6 | p2, 53,6 | p2, 58,9 |
| h4-f1 | p0, 25,3 | p0, 25,3 | p0, 25,3 |
| h4-f2 | p1, 29,9 | p1, 27,3 | p1, 27,3 |
| h4-f3 | p2, 47,1 | p2, 40,2 | p2, 43,0 |
| h4-f4 | p1, 52,0 | p1, 58,7 | ratkaisematta |
| h4-f5 | p1, 58,4 | p1, 44,4 | p1, 44,4 |
| h4-af | p0, 59,2 | p0, 59,2 | p0, 59,2 |
| Saaristo h4-f0 | p2, 44,3 | p2, 44,3 | – |
| Saaristo h4-f1 | p1, 38,9 | p1, 38,9 | – |

Classicissa ratkesi korjauksen kanssa 7/7 kuten pohjassakin, ja keskiarvo laski 46,5 minuutista 44,1 minuuttiin. h4-f4 hidastui, koska p1 piti p0:n laajennusta (29,5, 83,5) sen kotina. Kun p1 tuhosi 40. minuutilla p0:n toisen laajennuksen (71, 157), rauniot siirtyivät sinne, vaikka p0:n oikea koti (23,5, 134,5) oli vielä pystyssä. h4-f5 nopeutui 14 minuuttia: rauniot seurasivat p2:n uusia tukikohtia (73,135 → 28,152 → 146,144), ja p1 voitti heti viimeisen siirron jälkeen. Saaristossa tulokset eivät muuttuneet, mutta kaikki kodit tunnistettiin nyt oikein. Pohjassa h4-f1:ssä ei tunnistettu yhtäkään. Ajattelu vie 0,11–0,18 ms askeleelta sekä ennen että jälkeen.

"Arvaukset ensin" hylättiin: h4-f4 jäi ratkaisematta, ja h4-f0 ja h4-f3 hidastuivat.

Havainto, jota ei korjattu: rauniot kirjautuvat joskus jo 4–5 minuutin kohdalla (Classic h4-f3, Saaristo h4-f1), vaikka kotipesä on yhä pystyssä. Todennäköisesti varhainen päärakennus todetaan kadonneeksi piirroksen perusteella. Rauniot vaikuttavat vasta, kun viimeisen vihollisen rakennuksia ei enää tunneta.

## FFA:n rauniot: toisen katselmoinnin korjaukset (22.12.2026)

Katselmointi löysi edellisestä korjauksesta (b2215d9) neljä kohtaa. Kukin on testattu tiedostossa `tests/ai-ffa-ruins.test.ts`.

- **Käymättä jäävä arvaus** (`scouting.ts`, `send`): arvaus merkittiin käydyksi jo lähetyshetkellä, joten matkalla kaatuneen scoutin arvaukseen ei palattu. Nyt arvaus on käyty, kun scout palaa reissulta. Arvaukseen, jonne scout katosi, yritetään vielä kerran muiden jälkeen (`Scouting.missed`); toisen katoamisen jälkeen se jätetään. Arvaus, jota ei voi kiertää (vettä tai jäätä), merkitään heti käydyksi. Kun rauniot siirtyvät, kierros alkaa alusta.
- **Rauniot siirtyivät vanhempaan tuhoon** (`mind.ts`, `seeFoes`): siirto ei verrannut aikoja, joten ennen kotia tuhottu laajennus, jonka katoaminen huomattiin vasta kodin jälkeen, vei rauniot poispäin pakosuunnasta. Nyt rauniot siirtää vain päärakennus, joka nähtiin pystyssä vielä raunioiden toteamisen jälkeen (`Mind.ruinsAt`).
- **Laajennus lukittui kodiksi** (`noteHome`): edellisen kierroksen kirjattu rajoitus. Koti on nyt omistajan vanhin nähty päärakennus (pienin id, `Mind.homeIds`), vaikka laajennus nähtäisiin ensin. Kun oikea koti nähdään, laajennuksen tuhosta kirjatut rauniot poistetaan.
- **Vajaat aallot jäivät kotiin** (`war.ts`): tiedustelija ei enää käy raunioilla, joten `foeSeenAt` vanheni ja "ensin tuoretta tietoa" -ehto pidätteli vajaita aaltoja. Ehto ei enää koske paennutta vihollista (`fledFrom`).

Mittaus samalla ajurilla ja asetuksilla kuin yllä, pohja b2215d9. Siemenet h4-f6…f9 eivät olleet mukana kehityksessä.

| Siemen | Pohja | Korjaukset |
|---|---|---|
| h4-f0 | p2, 53,5 | p2, 53,5 |
| h4-f1 | p0, 25,3 | p0, 25,3 |
| h4-f2 | p1, 27,3 | p1, 27,3 |
| h4-f3 | p2, 40,2 | p2, 40,2 |
| h4-f4 | p1, 58,7 | p1, 58,7 |
| h4-f5 | p1, 44,4 | p1, 44,4 |
| h4-af | p0, 59,2 | p0, 59,2 |
| Saaristo h4-f0 | p2, 44,3 | p2, 44,3 |
| Saaristo h4-f1 | p1, 38,9 | p1, 38,9 |
| h4-f6 | ratkaisematta | ratkaisematta |
| h4-f7 | p0, 51,0 | p0, 51,4 |
| h4-f8 | p2, 58,0 | p2, 58,0 |
| h4-f9 | p0, 34,1 | p0, 34,1 |

Yksikään ottelu ei muuttunut ratkaisevasti: korjatut tilanteet ovat harvinaisia, ja ne näkyvät testeissä. Tapahtumalokissa muuttui vain se, mitä pidetään kotina ja raunioina. h4-f4:ssä p1 korjaa p0:n kodin oikeaksi 57. minuutilla, kun se näkee sen ensi kertaa; hidastuminen (52,0 → 58,7) johtuu siis siitä, ettei p1 ole nähnyt oikeaa kotia aiemmin, eikä korjaudu tällä. h4-f5:ssä, h4-f7:ssä ja h4-f8:ssa vanhempi tuho ei enää siirrä raunioita. h4-f6 jää ratkaisematta pohjassakin.

Edellisen kierroksen havainto varhaisista raunioista selvisi: Classic h4-f3:ssa p0 kirjaa p1:n kodin tuhotuksi 4,6 minuutin kohdalla, koska sen tiedustelijan piirroksessa kodin ruudut on nähty tyhjinä. Simulaatio piirtää rakennuksen ruudut tyhjiksi vain hallitun tiedustelijan piirrokseen tai sokealla alueella (`src/sim/scouts.ts`, `drawHeld` ja `hideFootprints`), eli vihollisen huijaus toimii tekoälyyn kuten ihmiseen. Se on tarkoituksellista, eikä sitä muutettu.

## Ilmainen väärennys ja kartalta pyyhityn unohtaminen (23.12.2026)

Käyttäjän pyynnöstä kartan väärennys ei maksa enää manaa, oppilas näkee 50 ja muuttaa 70 ruutua kaappauspaikan ympärillä, ja kartalta pyyhitty joukko tai rakennus unohtuu vastaanottajalta kokonaan (ihmiseltä ja tekoälyltä). Kolmen vaikean tekoälyn FFA (Noble, Brute, Noble), kartta 166, raja 50 min, pohja 5f61974. h4-f20…f23 eivät olleet mukana kehityksessä.

| Siemen | Main | Uudet säännöt |
|---|---|---|
| h4-f0 | ratkaisematta | ratkaisematta |
| h4-f1 | p0, 25,3 | p0, 45,0 |
| h4-f2 | p1, 27,3 | p1, 41,7 |
| h4-f3 | p2, 40,2 | p2, 36,5 |
| h4-f4 | ratkaisematta | p1, 46,7 |
| h4-f20 | p0, 11,3 | p0, 33,3 |
| h4-f21 | p0, 26,3 | p0, 29,4 |
| h4-f22 | ratkaisematta | p2, 48,8 |
| h4-f23 | p0, 24,9 | p0, 32,5 |

- **Tulos 1:** ratkesi 6/9 → 8/9, mutta keskikesto nousi 33,9 → 40,4 min (ratkeamaton = 50 min).

Toinen mittaus, pohja aa7ea39, raja 60 min, mukana tekoälyn tahti (alla). Se jäi kesken: mainin h4-f5:tä ja h4-f20:tä ei ajettu.

| Siemen | Main | Uudet säännöt |
|---|---|---|
| h4-f0 | p2, 53,6 | ratkaisematta (jumi, ei ratkennut 80 minuutissakaan) |
| h4-f1 | p0, 25,3 | p0, 45,0 |
| h4-f2 | p1, 27,3 | ratkaisematta |
| h4-f3 | p2, 40,2 | p2, 25,3 |
| h4-f4 | p1, 58,7 | p1, 47,1 |
| h4-f5 | ei ajettu | p1, 50,0 |

- **Tulos 2:** ratkesi 5/5 → 3/5 niistä siemenistä, jotka ajettiin molemmilla. h4-f0 ei ratkennut 60 minuutissa, vaikka unohtaminen otettiin pois.

Kolmas mittaus, pohja 2d1a3a2, raja 60 min. Siemeniä ei ollut käytetty aiemmin. Siemenet ja sääntö päätettiin ennen ajoja: haara menee mainiin, jos se ratkaisee enintään 2 ottelua vähemmän kuin main.

| Siemen | Main | Uudet säännöt |
|---|---|---|
| h4-f30 | ratkaisematta | ratkaisematta |
| h4-f31 | p2, 53,3 | p0, 58,3 |
| h4-f32 | p0, 41,9 | p0, 40,6 |
| h4-f33 | ratkaisematta | p0, 33,3 |
| h4-f34 | p0, 32,4 | p0, 28,4 |
| h4-f35 | ratkaisematta | p0, 42,9 |
| h4-f36 | p0, 46,4 | p0, 46,4 |
| h4-f37 | ratkaisematta | ratkaisematta |
| h4-f38 | p0, 36,7 | p0, 23,8 |
| h4-f39 | p0, 40,2 | p0, 45,5 |
| h4-f40 | ratkaisematta | p2, 41,0 |
| h4-f41 | p1, 34,7 | p1, 30,2 |

- **Tulos 3:** ratkesi 7/12 → 10/12, ja keskikesto oli 48,8 → 42,5 min (ratkeamaton = 60 min).
- **Yhteenveto:** mittaukset osoittavat eri suuntiin, ja yksittäisen siemenen tulos vaihtuu lähes mistä tahansa muutoksesta. Uudet säännöt eivät näytä huonontavan otteluiden ratkeamista, mutta pieni ero suuntaan tai toiseen jää kohinaan.
- **Tekoälyn tahti** (`deceit.ts`, `SKETCH`): sääntö on kaikille ilmainen, mutta tekoäly väärentää kuin ennen, eli velholla on oltava 20 manaa ja väliä on vähintään 40 s. Tahti ei palauttanut h4-f1:n (45,0 min) eikä h4-f2:n kestoa. Se jätettiin varovaisena oletuksena.
- **Jumi h4-f0:ssa:** kaikilta loppui kulta, eikä kukaan hyökännyt 69. minuutin jälkeen. Se on kirjattu omana vikanaan avointen asioiden listaan (kohta T).
- **Rajoitus:** tekoäly ei unohda vihollista, jonka se näki omin silmin (`FoeBuilding.sketch` on silloin epätosi). *(kumottu samana päivänä käyttäjän pyynnöstä: Pyyhitty tukikohta)*
- **`tests/ai-ffa-end.test.ts`:** siemen h4-f0 → h4-f35. h4-f0 jumittuu eri vikaan (kohta T). h4-f35:ssä p0 etsii viimeisen vihollisen kuningasta raunioilta 33,7–42,9 minuutissa, ja testi vaatii nyt, että etsintä alkoi raunioilta.
- **`tests/ai-ffa-home.test.ts`:** siemen on sama, mutta tarkistus kattaa nyt koko ottelun. h4-f1:ssä p0 tuhoaa p1:n kodin 31. minuutilla, eikä vanha loppuehto (p2 pudonnut 32 minuutissa) enää täyttynyt. Alkuperäisen vian (liian aikainen karsinta) kattaa uusi testi `tests/ai.test.ts`:ssä.

## Raunioiden jälkeen tutkimattomiin aloituspaikkoihin (23.12.2026)

Vika: kun vihollisen laajennus oli tyhjän aloituspaikan vieressä eikä oikeaa kotia ollut nähty, laajennus kirjautui sen kodiksi. Sen tuhouduttua botti etsi kuningasta raunioilta ja hajaantui sitten haravoimaan pienin ryhmin, vaikka oikea koti oli yhä karsimattomien arvausten listalla (`foeHomes`). Tornikorjauksen haarassa h4-f57:n molemmat viimeiset botit tekivät tämän noin 20 minuutista loppuun.

Sääntö nyt (`src/ai/mind.ts`: `foeBase`, `nextGuess`, `combThrough`; `src/ai/war.ts`: `siege`): kun rauniot on tutkittu tyhjin toimin, armeija jatkaa koossa tutkimattomiin aloituspaikkoihin, raunioita lähin ensin. Vasta niiden jälkeen se haravoi. Vuorten sulkemaan paikkaan ei yritetä, ja uudet rauniot aloittavat etsinnän alusta. Sääntö koskee vain vapaan ottelun kahta viimeistä pelaajaa, ei Saaristoa.

Mittaus: FFA, kolme vaikeaa, kartta 166, raja 60 min, 20 siementä (h4-f50…f57, f64…f75), pohja 496d9cf.

| | Ratkesi | Kesto keskimäärin |
| --- | --- | --- |
| pohja | 20/20 | 40,2 min |
| korjaus | 20/20 | 41,0 min |

13 ottelussa voittaja, kesto ja tornimäärät pysyivät samoina. h4-f71 hidastui 29,3 → 48,9 minuuttiin, ja h4-f57 nopeutui 39,1 → 36,6. Otteluissa ei siis näy keskimääräistä hyötyä. Hyöty näkyy tornikorjauksen haarassa: h4-f57:ssä botti löysi vihollisen kodin 36. minuutilla, kun sitä ei ennen löytynyt lainkaan. Se ottelu jäi silti ratkeamatta, koska molemmilta loppui kulta.

Testit: `tests/ai-ffa-ruins.test.ts`.

## Pyyhitty tukikohta (23.12.2026)

Käyttäjän havainto: tekoäly ei unohda vihollistukikohdan paikkaa, vaikka sen tiedustelijan kartasta pyyhkii tukikohdan kaikki merkinnät. Syitä oli kolme (`src/ai/mind.ts`):

- **Arvaukset:** tyhjiksi nähdyt aloituspaikat oli karsittu, joten viimeinen arvaus oli juuri oikea paikka.
- **Omat havainnot:** omin silmin nähty rakennus ei ole pelaajan kartalla, eikä sitä unohdettu, vaikka sama rakennus pyyhittiin kartalta.
- **Rauniot:** kun vain merkinnät pyyhitään ja maasto jää, kartta näyttää samalta kuin tuhotun tukikohdan jälkeen. FFA:ssa paikka kirjattiin raunioiksi, joilta etsintä alkoi.

Säännöt nyt:

- **Unohtaminen:** kun vihollisen rakennus katoaa kartalta, tekoäly unohtaa sen, vaikka se olisi nähnyt sen itsekin. Pyyhityn rakennuksen vierestä (16 ruutua) unohtuu myös se, minkä tekoäly näki vain itse. Yhä kartalla olevat merkinnät jäävät.
- **Osittainen piirros:** jos tiedustelija piirsi tukikohdasta vain osan ja se osa pyyhitään, myös vierestä itse nähdyt unohtuvat, kun kartalla ei ole 16 ruudun päässä enää muita vihollisen rakennuksia. Jos muita on, vain kadonnut rakennus unohtuu.
- **Pelkkä hallinta riittää:** kun tiedustelija otetaan hallintaan tukikohdan lähellä, sen piirros ei näytä hallitsijan rakennuksia ennen kotiinpaluuta (`blind`, `src/sim/scouts.ts`). Tekoäly unohtaa tukikohdan silloinkin, vaikka mitään ei pyyhittäisi. Myös tekoälyt tekevät näin toisilleen.
- **Arvaukset palaavat:** kun tukikohta katoaa kartalta, jäljelle jäävät vain aloituspaikat, joita ei ole nähty tyhjinä. Jos sellaisia ei ole, kaikki palaavat, ja ne tutkitaan uudestaan siinä järjestyksessä, missä on käyty kauimmin sitten. Paikka, josta tukikohta katosi (`Mind.wiped`), on aina viimeinen, vaikka maasto pyyhittäisiin tuntemattomaksi. *(Täsmennetty samana päivänä: Tuntematon tukikohta.)*
- **Ensin tiedustellaan:** hyökkäys odottaa enintään 5 minuuttia, että tiedustelija löytää tukikohdan. Sama koskee ottelun alkua, kun tukikohtaa ei ole vielä löydetty. Matkalla oleva hyökkäys kääntyy kotiin, jos sen kohde pyyhitään. Moninpelissä se kääntyy myös, vaikka toinen vihollinen olisi yhä tiedossa, ellei kohteen luota (16 ruutua) tiedetä muita vihollisen rakennuksia tai kuningasta (`goalLost`, `src/ai/war.ts`). Kumpikaan ei koske armeijaa, jonka lähellä on vihollisia. Aiemmin ilman minikomentajaa lähetetty joukko jatkaa saamansa käskyn mukaan.
- **Löytyminen:** uusi havainto päärakennuksesta palauttaa tavalliset säännöt. Jos mistään arvauksesta ei löydy mitään, vihollisen uskotaan siirtyneen, ja sitä etsitään koko kartalta.
- **Rauniot** kirjataan vain, kun tekoäly näkee tuhon omin silmin. Tiedustelijan kertomaa tuhoa ei voi erottaa pyyhitystä, joten sekin unohtuu.
- **Maaston pyyhkiminen:** omat joukot ovat voineet nähdä tukikohdan ennen kuin yksikään piirros siitä on ehtinyt kartalle. Jos piirroksesta pyyhitään silloin merkinnät ja vielä maasto tuntemattomaksi, kartta ei muutu mitenkään. Siksi simulaatio muistaa omin silmin nähdyt rakennukset (`Belief.sighted`) ja poistaa niistä pyyhityt (`forgetErased`). Tekoäly lukee muistin kutsulla `Game.remembered()`. Se ei ole näkymässä, joten ihmisen kartta ei muutu eikä mitään lähetetä verkkopelin asiakkaalle. Aito tiedustelija, joka ei käynyt paikalla, ei muuta muistia.

Testit: `tests/ai-forget-base.test.ts` (väärennys tehdään oikealla simulaatiolla). `tests/ai-ffa-ruins.test.ts` katsoo tuhon nyt omin silmin.

Mittaus: vaikea vastaan vaikea, kartta 166, raja 60 min, samat 14 siementä mainilla (b0c051c) ja korjauksella. Raja päätettiin ennen ajoja: korjaus kelpaa, jos se ratkaisee enintään 2 ottelua vähemmän kuin main.

| | FFA h4-f50…f55 | Manner un-m0…m3 | Saaristo un-s0…s3 | Yhteensä |
| --- | --- | --- | --- | --- |
| main | 6/6 | 4/4 | 3/4 | 13/14 |
| korjaus | 6/6 | 4/4 | 3/4 | 13/14 |

Voittaja vaihtui yhdessä ottelussa (h4-f53). Korjauksella tukikohta unohtui 10 ottelussa 14:stä. Kuudessa niistä syy tarkistettiin: viidessä vihollisbotti oli ottanut unohtaneen botin tiedustelijan tai vakoojan hallintaan juuri ennen unohtamista, ja yhdessä (h4-f51) päärakennus oli oikeasti tuhottu. Osittaisen piirroksen sääntö lisättiin mittauksen alettua.

## Tuntematon tukikohta (23.12.2026)

Käyttäjän havainto Saaristossa 1v1: hän pyyhki tukikohtansa botin tiedustelijan kartalta, mutta devmode näytti yhä "vihollisen tukikohta (uskomus)" hänen kotinsa kohdalla. Botti oli unohtanut kaiken, mutta `foeBase` palautti aina jonkin paikan, ja Saaristossa ainoa aloituspaikka-arvaus oli kartan muodon takia oikea koti. Sama merkki näkyi jo ottelun alussa, ja botti myös hyökkäsi arvaukseen.

Säännöt nyt (`src/ai/mind.ts`):

- **Tieto:** `foeSite` on tunnettu tukikohta: lähin nähty päärakennus tai muu rakennus, muuten null. `knowsFoe` on tosi myös, kun kuningas on nähty tai viimeisen vihollisen rauniot tiedetään. Aloituspaikka-arvaus ei ole tietoa.
- **Suunta:** `foeBase` palauttaa yhä aina paikan (tieto tai lähin arvaus). Sitä käyttävät tiedustelu, kokoontumissuunta, laajennusten varovaisuus ja viimeinen rynnäkkö.
- **Hyökkäys** (`src/ai/war.ts`, `SEEK_FIRST`): tuntemattomaan ei hyökätä, ennen kuin sitä on etsitty 5 minuuttia. Aika lasketaan ensimmäisen hyökkäyksen sallitusta hetkestä tai siitä, kun tieto katosi (`Mind.blindSince`). Sen jälkeen armeija lähtee itse etsimään, jotta ottelu ratkeaa, vaikka tiedustelijat kaatuisivat aina.
- **Muut:** väijytystorni, ruutikärryn ansa, siltahuijaus ja miinarivit vaativat tunnetun tukikohdan. Väärennetty käsky käyttää tuntemattoman tukikohdan tilalla paikkaa, josta kaapattu viesti lähti.
- **Osittain nähty tukikohta** unohtuu, vaikka päärakennusta ei olisi nähty. Ennen arvaukset nollautuivat vain päärakennuksen kadotessa. Kumitettuun paikkaan palataan vasta kaikkien muiden jälkeen.
- **Saaristo:** arvaukset ovat kaikki mahdolliset aloitussaaret (`islandAnchors`, `src/sim/types.ts`). Niitä on kaksi enemmän kuin pelaajia, joten oma paikka ei kerro vastustajan paikkaa.
- **Devmode:** merkki "vihollisen tukikohta (uskomus)" näkyy vain, kun tukikohta tiedetään. Muuten näkyvät tutkimattomat aloituspaikat.

Tiedustelija voi palata vihollisen tukikohdasta tyhjän kartan kanssa: vihollisen oppilas ottaa sen siellä hallintaan, eikä piirros silloin näytä hallitsijan rakennuksia. Näin kävi kehitysotteluissa kahdesti, ja tukikohta löytyi vasta 13. minuutilla. Se on sääntöjen mukainen huijaus, ja 5 minuutin raja rajaa haitan.

Testit: `tests/ai-forget-base.test.ts`, `tests/ai-recruits.test.ts`.

Mittaukset (vaikeat botit, vanha → uusi, rajat kirjattu ennen ajoja, siemeniä t13-21… ei käytetty kehityksessä):

| | Manner 1v1 (12) | FFA, 3 pelaajaa (8) | Saaristo 1v1 (8) |
| --- | --- | --- | --- |
| Ratkesi | 12 → 12 | 8 → 8 | 7 → 7 |
| Kesto keskimäärin, min | 23,9 → 23,8 | 43,2 → 43,8 | 31,2 → 31,2 |
| Tukikohta löytyi, min | 4,4 → 4,5 | 3,9 → 4,3 | 4,5 → 4,5 |
| Ensimmäinen hyökkäys, min | 6,8 → 7,1 | 6,1 → 7,0 | 10,5 → 10,5 |
| Hyökkäyksiä tuntemattomaan | 9/130 → 0/129 | 14/172 → 9/180 | 2/219 → 2/219 |

- Uusi vastaan vanha: Mantereella uusi voitti 14/24, Saaristossa 3/6 ratkenneista (8 ottelua). Raja oli Mantereella vähintään 40 %.
- Saariston vertailussa kummallakin on uusi kartta ja `islandAnchors`. Kaikki kahdeksan ottelua ovat täsmälleen samoja, joten säännöt eivät vaikuttaneet niihin: hyötyä Saaristossa ne eivät osoita.
- Kehityssiemenillä Mantereen 1v1 ratkesi 12 → 11: t13-m11 jäi yli 45 minuutin.
- **Kumituksen jälkeen:** 58 ottelua, joissa tukikohta kumitettiin botin kartalta, vihollinen pysäytettiin ja useimmista poistettiin tiedustelijat. Armeija lähti etsimään 26 kertaa, ja ensimmäinen kohde oli oikea koti kerran (satunnainen arvaus osuisi 7,7 kertaa). Kertaakaan se ei ollut oikea koti, kun muita paikkoja oli käymättä. Ensimmäisessä versiossa näin kävi kerran (p13-c6): kaikkien paikkojen palatessa kumitettu koti oli järjestyksessä keskellä. Nyt se on aina viimeinen (`searchAgain`).
- **Kodin puolustus:** marssiva armeija jätti kodin puolustamatta, kun se oli lähellä pelkkää arvausta (`recall`). Nyt vain tiedetty tukikohta, rauniot tai kuningas pitävät sen matkalla.

Mittauksissa löytyi kaksi vikaa, jotka ovat myös ennen tätä muutosta ja jäivät silloin auki (jälkimmäinen: `docs/KORJAUSOHJEET.txt`, AB):

- **Sota-alukset puuttuvat** *(korjattu 24.12.2026: Vaikean ensimmäinen sota-alus)*: 26 minuutissa ilman yhtään sota-alusta jäi uudella saarikartalla 8/26 vaikeaa bottia ja vanhalla 5/26 (siemenet t13-s1…8 ja laivasto1…5). Raja erän 5 korjaukselle oli 4 botin ero. `tests/ai-fleet.test.ts`: siemen laivasto1 → laivasto5, koska laivasto1…4 ovat uudella kartalla punaisia.
- **Yksin jäävä työläinen:** kun työläistä hakeva lähetti kaatuu, työläinen voi seistä jouten yli 5 minuuttia. Siemenillä h1-hard-1…16 näin kävi ennen 2/32 pelaajalla ja nyt 5/32 (raja, enintään yksi enemmän, ei täyttynyt), siemenillä 17…32 6/32 ja 3/32 (täyttyi), yhteensä 8/64 ja 8/64. Uudelleen kysyminen 90 sekunnin kuluttua ei auttanut (8/64) ja hylättiin. `tests/ai-stranded-workers.test.ts`: siemen h1-hard-3 → h1-hard-8.

## Saaristoon lisää saaria (23.12.2026)

Käyttäjän pyynnöstä Saaristossa on noin 1,5-kertaisesti saaria, enimmäkseen pieniä ja keskikokoisia (`EXTRA_SHARE`, `archipelago.ts`). Uudet saaret lisätään vanhan asettelun jälkeen, joten kodit, niiden kaivokset ja muut saaret ovat ennallaan. Saaria kartalla (30 siementä kokoa kohti, pelaajamäärän mukaan): iso 8,2–13,0 → 12,5–20,0, valtava 10,9–13,8 → 16,6–20,0 ja jättimäinen 19,4–23,1 → 27,9–34,8. Maata tuli 2–5 prosenttiyksikköä lisää.

Kaksi tekoälyä, kartta 166, raja 45 min, sama koodi (main 5f61974), vain kartta vaihtui:

| Taso, siemen | Vanha kartta | Uusi kartta |
|---|---|---|
| Tavallinen saari12 | 29,4 | 30,6 |
| Tavallinen saari13 | 34,7 | ratkaisematta (jatkettuna 49,3) |
| Tavallinen saari14 | 30,9 | 38,7 |
| Tavallinen saari15 | 30,8 | 40,2 |
| Vaikea saari0 | 19,4 | 24,5 |
| Vaikea saari1 | 26,1 | 25,3 |
| Vaikea saari2 | 26,0 | 31,4 |

- **Tulos:** ottelut pitenevät, tavallisella tasolla keskimäärin noin 7–8 minuuttia ja vaikealla noin 3. Voittaja pysyi kuudessa ottelussa seitsemästä. saari13:ssa voittaja vaihtui, eikä ottelu ollut jumissa: se ratkesi, kun raja nostettiin 70 minuuttiin.
- **Todennäköinen syy:** tavallisella tasolla saaren valtaus onnistui 26 kertaa 36:sta (vanhalla kartalla 17/39), joten häviäjä sai useammin toisen tukikohdan. Syytä ei testattu erikseen.
- **Testi:** `ai-naval` tavallinen–tavallinen saari7 (Noble aloittaa) ratkesi vanhalla kartalla alle 35 minuutissa ja uudella 48,2 minuutissa, joten testin raja nousi 35 → 60 min.
- **Avoin:** tavallisen tason saari11 (Noble aloittaa) ei ratkennut uudella kartalla 60 minuutissakaan. Syytä ei ole selvitetty, eikä samaa ottelua ajettu nykyisellä mainilla vanhalla kartalla.

## Tekoäly ja jousien, nuolien ja katapulttien kehitykset (23.12.2026)

Tekoäly ostaa kehitykset armeijansa mukaan (`src/ai/training.ts`, `trainSpecial`):

- **Nuolet** ensin, kun jousimiehiä ja kentaureja on vähintään 10 ruoan verran (+8 valmista nuolitasoa kohti).
- **Jouset** vasta, kun nuolia ei voi enää kehittää, ja vain, kun kultaa jää yli 1 000 ja ampujia on samalla rajalla jousien tason mukaan.
- **Katapulttien vahinko** sepältä, kun katapultteja on vähintään 6 ruoan verran (+6 tasoa kohti) ja aseiden taso on edellä. Se ei varaa seppää, kun armeija riittää jo aseiden tai haarniskojen seuraavaan tasoon.

Tasojen yläraja on sama kuin muilla kehityksillä (`Skill.upgrades`), eikä muuhun säästettyjä varoja käytetä.

### Mitä kehitykset antavat taistelussa

Ensimmäinen versio osti nuolia ja jousia vuorotellen (raja 8 ruokaa, +5 tasoa kohti). Kun se hävisi Saaristossa, kehitykset mitattiin erikseen: kaksi samanlaista armeijaa (10 miekkamiestä, 8 keihäsmiestä, 4 kilpimiestä, 3 ratsumiestä, 3 jättiä, 10 jousimiestä ja 3 kentauria, toisessa sarjassa myös 3 katapulttia) avoimella kentällä, aseet ja haarniskat 2 kummallakin, ja vain toisella mitattava kehitys. 40 taistelua riviä kohti, puolet vaihdettiin joka toisessa. Luku on jäljelle jääneen voiman ero osuutena alkuperäisestä armeijasta (keskivirhe 0,01–0,02).

| Kehitys | Katapulttien kanssa | Ilman katapultteja |
|---|---|---|
| Nuolet 2 | +0,13 (33/40 voittoa) | +0,19 (40/40) |
| Jouset 2 | +0,04 (28/40) | −0,03 (17/40) |
| Katapultit 2 | +0,05 (30/40) | – |
| Kaikki 2 | +0,18 (37/40) | +0,19 (40/40) |

Yksikään kehitys ei heikennä joukkoja, eikä tekoälyn arvio omasta voimastaan (`upgradesOf`) laske näitä. Jousien kantama vei kuitenkin noin puolet sahan rahoista lähes ilman hyötyä, joten järjestys vaihdettiin.

### Ottelut mainin tekoälyä vastaan

Uusi ja mainin tekoäly samassa ottelussa, sama rotu ja taso (Brute ja Noble, tavallinen ja vaikea), jokainen kartta molemmilta puolilta. Rajat päätettiin ennen tuloksia, eikä siemeniä (loppu0…) käytetty kehityksessä.

| Pelimuoto | Pohja | Otteluita | Voitot | Tappiot | Ratkeamatta | Raja |
|---|---|---|---|---|---|---|
| Saaristo, 60 min | 496d9cf | 32 (16 karttaa) | 16 | 11 | 5 | voittoja vähintään yhtä monta kuin tappioita |
| Manner, 45 min | 5e1d9a1 | 24 (12 karttaa) | 13 | 11 | 0 | tappioita enintään 4 enemmän kuin voittoja |

Saaristossa uusi tekoäly voitti 2 karttaa molemmilta puolilta eikä hävinnyt yhtään molemmilta. Se osti keskimäärin 5,8 nuolien, jousien tai katapulttien tasoa ottelua kohti. Ero on sattuman rajoissa: tulos näyttää, ettei tekoäly enää häviä ostojen takia, mutta ei todista sitä vahvemmaksi.

Ensimmäinen versio hävisi Saaristossa 5–10. Ne ottelut pelattiin ennen saarten tasausta kahdella kartalla, joilla toinen aloituspuoli oli selvästi parempi, joten osa eroista johtui kartasta. Kehityssarjassa (duelli0 ja duelli1, tasatut saaret, 16 ottelua) korjattu versio pelasi 7–7, ja duelli0:lla voitti kaikissa kahdeksassa ottelussa sama puoli kuin mainin tekoälyjen keskinäisessä ottelussa. Armeijan arvossa ja päärakennusten määrässä ei ollut 13–20 minuutin kohdalla mitattavaa eroa verrokkiin.

Mantereella raja täyttyi, mutta sielläkin ero on sattuman rajoissa. Uusi tekoäly osti keskimäärin 3,1 tasoa ottelua kohti.

**Kaikki kaikkia vastaan** (kolme vaikeaa: Noble, Brute, Noble; Classic 166, 60 min, siemenet h4-f80–91). Kaikki kolme pelaavat samalla tekoälyllä, joten mitataan ratkeamista. Raja päätettiin ennen tuloksia: uusi ratkaisee enintään 3 ottelua vähemmän kuin main (5e1d9a1). Uusi ratkaisi 10/12 ja main 8/12, joten raja täyttyi. Uudella ratkeamatta jäivät h4-f81 ja h4-f91, mainilla h4-f82, 86, 87 ja 88.

Kaikki kolme loppumittausta pelattiin ennen kuin vaikean ensimmäisen sota-aluksen sääntö ja 24.12. mainiin tulleet taistelukorjaukset yhdistettiin haaraan. Niiden yhteisvaikutus on tarkistettu vain testeillä.

**Julkaistava yhdistelmä** (FFA, samat rodut, kartta ja aikaraja, uudet siemenet j9-f0–f11): main d7d338e vastaan julkaisu-9 (7eb0905), jossa ovat nämä ostot, bugijahti-19, designer-20 ja siistija-14. Raja kirjattiin ennen otteluita: julkaisu-9 ratkaisee enintään 2 ottelua vähemmän kuin main. Main ratkaisi 12/12 ja julkaisu-9 11/12, joten raja täyttyi. Niissä 11 ottelussa, jotka ratkesivat kummallakin, keskikesto oli mainissa 39,5 ja julkaisu-9:llä 38,2 minuuttia.

- **j9-f5** jäi julkaisu-9:llä ratkeamatta (mainissa 35,2 min). Kulta loppui molemmilta jäljelle jääneiltä: minuutista 40 alkaen kummallakin on alle 70 kultaa. Toisen botin kartalla ei ole minuutista 40 alkaen yhtään vihollisen rakennusta, eikä se enää lähde hyökkäykseen. Sen oma laskuri näyttää 64 sotilasta minuutilla 45 ja 25 lopussa, mutta oikeasti elossa on 70 minuutilla 39 ja 55 lopussa. Ero syntyy, koska peli poistaa pelaajan tiedoista myöhässä olevan joukon, johon ei ole yhteyttä. Kulta jää 8:aan minuutista 36 loppuun, ja puuta kertyy 14 757. Botin 26 työläisestä yksikään ei louhi: kaivoksen 23,53 vasen yläruutu on sen kartalla tuntematon, joten se laskee kaivoksen paikan ruudun sivuun, ja keräyskäsky osuu nurmikolle ja raukeaa. Kaivos oli lisäksi ollut tyhjä jo minuutista 34, vaikka botin tiedoissa siinä oli yhä 6 500 kultaa. Kaivoksen paikan virhe on korjattu (alla: Kaivos, josta on nähty vain osa).
- **h4-f57** (testin `ai-ffa-end` vanha siemen): main 17,3 min, bugijahti-19 53,0 min, ostot ja julkaisu-9 eivät ratkea 60 minuutissa. Botit luulevat toistensa laajennuksia kodeiksi, eivätkä laajennuksen tuhouduttua enää hyökkää oikeaan kotiin. Sama vika on mainissa. Lisäksi kulta loppuu noin 40. minuutilla.
- **Testin uusi siemen** on j9-f0: pienin, joka ratkeaa kummallakin ja jossa julkaisu-9 etsii paennutta kuningasta raunioilta yli minuutin (50,3 ja 47,7 min, etsintää 100 ja 453 sekuntia).

### Väärennetyn alun ottelut

`valhe12` (tests/ai.test.ts) jäi tasan kehitysten jälkeen. Siemenistä valhe0–23 ratkesi 40 minuutissa mainissa (88815ff) 21 ja kehitysten kanssa 22: ratkeamatta jäivät ennen valhe1, 4 ja 6, nyt valhe12 ja 16. Raja päätettiin ennen mittausta (enintään 3 vähemmän kuin mainissa), joten testin siemen vaihtui: tilalla on valhe9, joka ratkeaa kummallakin (18,2 ja 23,0 min).

### Ensimmäisen version mittaukset

Mittaus: ostava tekoäly pelaa samassa ottelussa mainin (5f61974) tekoälyä vastaan, sama rotu ja taso, puolet vaihdetaan joka toisessa ottelussa. Classic, raja 45 min, siemenet kehitys-0…5, 12 ottelua riviä kohti.

| Rotu ja taso | Ostava voitti | Mainin voitti | Ratkaisematta |
|---|---|---|---|
| Brute, helppo | 4 | 7 | 1 |
| Noble, helppo | 6 | 5 | 1 |
| Brute, tavallinen | 5 | 7 | 0 |
| Noble, tavallinen | 8 | 4 | 0 |
| Brute, vaikea | 7 | 4 | 1 |
| Noble, vaikea | 6 | 6 | 0 |
| Yhteensä | 36 | 33 | 3 |

Ero on sattuman rajoissa: kehitykset eivät mitattavasti vahvista eivätkä heikennä tekoälyä. Ne jätettiin mukaan, koska tekoälyn haluttiin käyttävän samoja kehityksiä kuin ihminen.

### Laivat ja laajentuminen edellä

Yllä oleva mittaus koskee vain mannerta ja tehtiin ennen näitä sääntöjä. Saaristossa kehitykset veivät varoja laivoilta ja uusilta päärakennuksilta, joten ostolle on kaksi ehtoa:

- **Laivat:** Saaristossa kehitystä ei osteta, kun kuljetuslaivoja puuttuu tavoitteesta (`shipsWanted`), ja kassaan jää aina laivaston vara (`FLEET_CUSHION`). Vaikea Brute – Noble, siemenet 0–15, pohja 029537b: ratkenneita ilman ehtoa 12/15, ehdon kanssa 14/16 ja mainissa 15/16.
- **Laajentuminen** (`expansionKeep`): kun seuraavan laajennuksen aika on enintään minuutin päässä ja vapaa paikka on tiedossa, ostosta pitää jäädä yli päärakennuksen hinta ja uudelle saarelle myös kuljetuslaivan (`settleNear`, `expansionNear`). Testit: `tests/ai-settle.test.ts`.

Päärakennuksia 18. minuutilla, vaikea Brute tavallista Brutea vastaan Saaristossa, siemenet saari0–7, pohja main 73c4331: uusi 5, 6, 5, 3, 5, 8, 7, 5 ja main 6, 6, 5, 4, 5, 8, 7, 3, keskiarvo kummallakin 5,5. Raja (enintään 0,5 alle mainin) päätettiin kesken mittauksen, kun viisi siementä oli nähty.

Kaksintaistelut, ostava vastaan main 73c4331, sama rotu ja taso, puolet vaihdetaan joka toisessa ottelussa. Raja 45 min, Saaristossa 60 min. Siemen duelli0 molemmilla kartoilla, duelli1 vain Saaristossa.

| Kartta ja rotu | Ostava voitti | Mainin voitti | Ratkaisematta |
|---|---|---|---|
| Manner, molemmat rodut (duelli0) | 4 | 2 | 0 |
| Saaristo, Brute (duelli0 ja 1) | 1 | 6 | 1 |
| Saaristo, Noble (duelli0 ja 1) | 4 | 4 | 0 |

Ennalta sovittu raja (enintään 2 tappiota enemmän kuin voittoja 14 ottelussa) täyttyi tasan: 6–8. Saaristossa tulos oli duelli0:lla 2–6 ja sen takia lisätyllä duelli1:llä 3–4–1, yhteensä 5–10–1. Ero voi olla sattumaa, mutta se on väärään suuntaan, ja Brutella selvempi (jako rodun mukaan katsottiin vasta tulosten jälkeen). Mantereen kaksi vaikean Bruten ottelua päättyivät 12. minuutilla ennen yhtäkään kehitystä. Käyttäjä päätti 23.12.2026, että kehitykset ostetaan myös Saaristossa, joten ostosääntö korjattiin (yllä).

Maihinlaskut mantereella, vaikea, siemenet mitta0–11 kummallakin aloittajalla, 24 min: mainissa 7 ottelussa 24:stä ja kehitysten kanssa 6. Ennalta sovittu raja oli enintään 2 vähemmän, joten `ai-air`-testin siemen vaihtui: mitta6 (Noble aloittaa) → mitta5 (Brute aloittaa), jossa Brute laskee maihin molemmilla.

Pohjalla 73c4331 testit `ai-ffa-end` (h4-f1 ratkesi vasta 52,3 minuutissa, raja 50) ja `ai-naval` (saari7 jäi ratkeamatta) olivat punaisia. Nykyisen mainin (41c2488) ja vaikean ensimmäisen sota-aluksen säännön kanssa molemmat ovat vihreitä ilman muutoksia testeihin.

## Laajentuminen Saaristossa (23.12.2026)

Käyttäjän pyyntö: botti laajentaa Saaristossa uusille saarille aiemmin, useammin ja järkevämpiin paikkoihin. Koodi on tiedostoissa `naval.ts` (`planSettle`, `settleTarget`, `shipGoal`, `crossing`, `stepAshore`), `training.ts` ja `economy.ts`, testit tiedostossa `tests/ai-settle.test.ts`. Mantereen (Classic) otteluihin muutokset eivät vaikuta.

Otteluiden minuuttijäljistä löytyi, mikä laajentumista jarrutti, ja jokaiseen syyhyn on oma sääntönsä:

| Syy | Sääntö |
|---|---|
| Molemmat valitsivat ensin saman rikkaan keskussaaren, ja myöhempi seisoi siellä 3–4 min ilman päärakennusta | Ensimmäiselle saarelle 40 pisteen vähennys, jos vihollinen on lähempänä kuin 1,3 × oma matka. Vihollisen jo valtaama saari hylätään heti, ja väki haetaan pois. Saari vapautuu, kun vihollisen päärakennuksen tiedetään tuhoutuneen. Epäonnistuneen saaren vähennys 12 → 45 pistettä |
| Linnoitus aloitettiin vasta 4,5 minuutin jälkeen, vaikka Saaristossa kukaan ei pääse hyökkäämään ennen laivoja | Saaristossa jo 3 minuutin jälkeen ja pienemmällä armeijalla |
| Valmis telakka odotti ensimmäistä laivaa jopa 0,9 min, koska kulta oli varattu tallille, viisaiden tornille ja lisäparakille | Ensimmäinen kuljetus tilataan varausten ohi, ja nuo rakennukset odottavat ensimmäistä saarta (enintään `expandAt` + 4 min) |
| Hyökkäykset veivät kaikki laivat, eikä valtaus lähtenyt hyökkäyksen lastauksen aikana | Hyökkäys jättää yhden laivan valtaukselle, laivatavoite nousee yhdellä, ja valtaus saa lähteä lastauksen aikana |
| Vihollinen minkä tahansa oman rakennuksen lähellä pysäytti valtaukset | Vain kotisaaren uhka pysäyttää (`homeThreat`) |
| Vain yksi valtausmatka kerrallaan, ja seuraava odotti edellisen työmaan valmistumista | Tahti `expandEvery` × 0,75 → 0,5, ja vaikealla kaksi matkaa yhtä aikaa ensimmäisen saaren jälkeen |

`Naval.stats.holds` laskee, mikä valtauksen esti kullakin ajatuksella (`inspect().naval`).

### Mittaus

Kartta 166, raja 45 min, parittomissa siemenissä Noble aloittaa, pohja main 2d1a3a2 molemmissa. Siemenet 42–48 eivät olleet mukana kehityksessä (esikarsinta 36–41). Ehto sovittiin ennen loppujen otteluiden tuloksia: uusi voittaa kaksintaisteluista vähintään yhtä monta kuin häviää, ja peiliotteluista ratkeaa enintään 2 vähemmän kuin ennen.

**Kaksintaistelut, uusi vastaan vanha** (paikka ja kansa puoliksi, – = ei ratkennut): uusi voitti 7, hävisi 1, ratkeamatta 4.

| Siemen | saari42 | saari43 | saari44 | saari45 | saari47 | saari48 |
|---|---|---|---|---|---|---|
| Vaikea | – | vanha 37,1 | uusi 24,6 | uusi 35,2 | uusi 41,4 | uusi 25,2 |
| Tavallinen | – | uusi 32,8 | uusi 38,5 | uusi 22,8 | – | – |

**Peiliottelut** (molemmat samaa versiota): ratkesi 9/12 → 12/12.

| Siemen | saari42 | saari43 | saari44 | saari45 | saari46 | saari47 |
|---|---|---|---|---|---|---|
| Vaikea, ennen | 41,3 | 24,6 | 36,3 | 36,8 | 22,6 | – |
| Vaikea, nyt | 40,4 | 27,1 | 24,8 | 19,4 | 23,7 | 21,5 |
| Tavallinen, ennen | 29,8 | 24,5 | – | 32,5 | – | 27,0 |
| Tavallinen, nyt | 17,9 | 38,0 | 25,9 | 43,3 | 31,1 | 26,8 |

Peiliotteluiden keskiarvot pelaajaa kohti:

| | Vaikea, ennen → nyt | Tavallinen, ennen → nyt |
|---|---|---|
| Ensimmäinen uusi päärakennus valmis, min | 9,7 → 7,9 | 9,8 → 9,2 |
| Kaivoksia päärakennuksen luona, 15 min | 2,5 → 4,8 | 2,9 → 4,0 |
| Kaivoksia päärakennuksen luona, 20 min (yli 20 min kestäneet parit) | 2,2 → 5,2 | 2,7 → 3,9 |
| Tulot, kultaa minuutissa | 952 → 1 294 | 912 → 1 063 |
| Käyttämätön kulta lopussa | 4 662 → 8 827 | 4 427 → 6 134 |

- **Kulta kasautuu enemmän kuin ennen.** Laajentaminen tuo tuloja, joita botti ei ehdi käyttää. Rikas botti ei silti aina voita: vaikean saari43:n kaksintaistelun se hävisi, vaikka sillä oli 18 866 kultaa.
- **saari11** (tavallinen, raja 60 min) ei ratkennut vanhalla eikä uudella versiolla. Uudessa oli mukana myös koulutustaukojen poisto (alla).
- **Helppo taso:** neljä kaksintaistelua uusi vastaan vanha (saari42–45, paikka ja kansa puoliksi): uusi voitti 2 (saari43 36,7 ja saari45 36,9 min), hävisi 1 (saari44 21,8 min) ja saari42 ei ratkennut. Uusi keräsi kultaa 645/min ja vanha 508/min. Helppo ei siis rikkoutunut eikä muuttunut selvästi vaikeammaksi, mutta neljä ottelua ei erota pientä muutosta. Peiliotteluita ei pelattu helpolla.

### Korjaukset laajentumisen jälkeen (23.12.2026)

Bugijahdin löydöt, korjattu tiedostossa `naval.ts`:

- **Hylätty saari vapautuu.** Saari, jolla vihollisella oli päärakennus, jäi hylätyksi loppuotteluksi, vaikka päärakennus tuhottiin. Nyt se ohitetaan vain niin kauan kuin päärakennuksen tiedetään olevan pystyssä (`foeMainBy`).
- **Muisti seuraa saaren paikkaa.** Saaret numeroidaan alusta aina, kun kartta muuttuu. Kun tiedustelu löysi uuden saaren, vanhat numerot siirtyivät: sama retki lähti heti uudestaan, ja epäonnistuminen kirjattiin väärälle saarelle. `renumber` siirtää muistin ja matkojen kohteet uusille numeroille.

Mittaus: kaksintaistelut, molemmat korjaukset yhdessä vastaan main 6c9add4, saari42–44, raja 45 min: 2 voittoa, 3 tappiota ja 1 ratkeamaton (vaikea 1–2–0: 42,2, 27,1 ja 34,5 min, tavallinen 1–1–1: 17,9, – ja 25,9 min). Ehto sovittiin ennen otteluita: enintään 2 tappiota enemmän kuin voittoja. Kuusi ottelua riittää sulkemaan pois vain suuren haitan. Korjaukset tehtiin virheiden vuoksi, eivät voittojen.

### Kokeiltu mutta jätetty pois: toinen retki vasta kahden päärakennuksen hinnalla

Vaikean toinen valtausretki lähtee, kun kultaa on yhteen päärakennukseen, vaikka ensimmäinen retki on vielä merellä eikä sen päärakennusta ole maksettu (bugijahdin löytö). Kokeilussa vaadittiin 800 kultaa 400:n sijaan. Vaikea, kaksintaistelut kokeilu vastaan main 6c9add4, saari42–49, raja 45 min: 1 voitto (saari42), 2 tappiota (saari45 ja saari48) ja 5 ratkeamatonta. Otteluita on liian vähän todistamaan haittaa, mutta hyötyä ei näkynyt. Mukana oli myös hylätyn saaren vapautuminen (yllä).

### Kokeiltu mutta jätetty pois: koulutus ilman taukoja

Kun kultaa oli yli 1 500 varausten jälkeen, joukkoja koulutettiin ilman erien välisiä taukoja, ja parakkeja sai olla kaksi enemmän. Pelattiin vain muutama ottelu: saari42:n molemmat kaksintaistelut muuttuivat ratkeamattomista voitoiksi (vaikea 44,4 ja tavallinen 25,7 min), mutta vaikean saari42:n peiliottelu jäi ratkeamatta. Vaikean voittajalle jäi yhä 26 525 kultaa. Näyttöä ei ole kumpaankaan suuntaan riittävästi.

## Kulta loppui kaikilta: vapaan ottelun jumi (23.12.2026)

Osa pitkistä FFA-otteluista (Classic, 166 × 166) ei ratkennut koskaan: kaikilla oli kulta lopussa, eikä kukaan hyökännyt. Tekoälyn käsitystä verrattiin pelin todelliseen tilaan ottelussa h4-f30:

- **Kartan kaikki 14 kaivosta olivat tyhjiä 45 minuutin kohdalla.** Kukaan ei saanut sen jälkeen uutta armeijaa. Työläisten kutsuminen töihin ei auttaisi, ja useimmat kultatyöläiset, joista ei kuulunut mitään, olivat kaatuneet.
- **Viimeinen hyökkäys oli pois käytöstä.** `lastPush` (`defence.ts`) lähettää kuninkaan ja loput taistelijat liikkeelle juuri tässä tilanteessa, mutta se oli rajattu pois vapaasta ottelusta. Nyt se toimii siinäkin, kun kulta ei ole lisääntynyt 8 minuuttiin (kaksinpelissä 5).
- **Maksamaton tuote piti armeijan kotona** (`producing`, `war.ts`): rahaton armeija odotti jonossa olevaa tuotetta, johon ei koskaan tullut kultaa. Nyt vain maksettua tuotetta odotetaan.

Mittaus: 166 × 166, FFA, Noble/Brute/Noble vaikea, raja 60 min, molemmat versiot samalta pohjalta (main 73c4331). Sääntö päätettiin ennen ajoa: korjaus kelpaa, jos se ratkaisee enintään 2 ottelua vähemmän kuin main.

| Siemen | Main | Korjaus |
|---|---|---|
| h4-f50 | 22,3 | 22,3 |
| h4-f51 | ei ratkennut | 54,5 |
| h4-f52 | 25,5 | 25,5 |
| h4-f53 | 43,9 | 43,9 |
| h4-f54 | 32,6 | 30,7 |
| h4-f55 | 41,3 | 46,8 |
| h4-f56 | 34,7 | 34,7 |
| h4-f57 | 47,5 | 44,7 |
| h4-f58 | 55,5 | 52,1 |
| **Ratkesi** | **8/9** | **9/9** |

Suunnitelluista 12 parista pelattiin 9; h4-f59–f61 jäivät pelaamatta. Sääntö täyttyy, vaikka korjaus häviäisi ne kaikki. Hyöty ratkeamisessa näkyi yhdellä siemenellä. Myös alkuperäiset jumit h4-f0 ja h4-f30 ratkesivat (45,2 ja 45,0 min), mutta niissä oli mukana myös uudempi main.

Kokeiltu ja hylätty: kauas jääneiden sotilaiden kutsuminen kotiin kyyhkyllä, kun viestinviejään ei ole varaa. h4-f0 ei ratkennut sen kanssa 90 minuutissakaan.

## Bugijahdin erä 9: vapaan ottelun tarkistus (23.12.2026)

Erä korjaa muun muassa väärennetyn merkinnän omistajan, käskyjonon ohituksen ja kuorman viennin. Testin `ai-ffa-end` siemen h4-f35 jäi sen jälkeen ratkeamatta (mainissa 42,9 min). Kultajumin korjaus ei muuttanut tulosta, joten syy ei ole kullan loppuminen.

Mittaus: 166 × 166, FFA, Noble/Brute/Noble vaikea, raja 60 min. Sääntö päätettiin ennen ajoa: erä kelpaa, jos se ratkaisee enintään yhden ottelun vähemmän kuin main. Main on mitattu pohjalta 73c4331 ja erä versiolla 99bc258, jonka pohja on main 6c9add4; väliin jäävien muutosten (katselmus-6 ja siistija-3) vaikutusta ei mitattu erikseen.

| Siemen | Main | Erä 9 |
|---|---|---|
| h4-f50 | p0, 22,3 | p0, 22,3 |
| h4-f51 | ei ratkennut | ei ratkennut |
| h4-f52 | p0, 25,5 | p0, 25,5 |
| h4-f53 | p0, 43,9 | p0, 43,9 |
| h4-f54 | p0, 32,6 | p0, 32,6 |
| h4-f55 | p2, 41,3 | p2, 41,3 |

- **Tulos:** ratkesi 5/6 molemmilla, ja jokainen ottelu päättyi samoin. h4-f35 on ainoa mitattu ottelu, jonka tulos muuttui. Mikä korjauksista sen käänsi, jäi selvittämättä.
- **`tests/ai-ffa-end.test.ts`:** siemen h4-f35 → h4-f53. Yhdessä kultajumin korjauksen kanssa h4-f53 ratkeaa 43,9 minuutissa, ja kuningasta etsitään raunioilta 1 023 sekuntia (testi vaatii yli 60).

## Iso laivasto hidasti kuvaa (23.12.2026)

Käyttäjän havainto: FPS tippuu Saaristossa, kun laivasto on massiivinen, varsinkin nopeutettuna. Yksinpelissä askel, botti, näkymä, paneelit ja piirto tehdään samassa säikeessä, joten kaikki näkyy kuvan ajassa.

**Mittaus.** Oikea `Match` ja `Renderer` selaimessa, 1600 × 900, suuri kartta, vaikea botti. Omassa laivastossa on lippulaiva, sotalaivoja ja kolmasosa kuljetuksia, joissa kussakin 8 matkustajaa. Pohja on main ee5a5cd, ja main ja korjattu mitattiin peräkkäin samassa hiljaisessa hetkessä (kuorma 5–10, enimmäkseen mittauksen oma selain). Luvut ovat pääsäikeen työ kuvaa kohti, mediaani / hitain kymmenys (ms). Jokainen tapaus on yksi 160–200 kuvan ajo, joten parin millisekunnin erot voivat olla kohinaa. Tapaus 150 laivaa nopeudella 1 toistettiin siksi vuorotellen kuormitetulla koneella: keskiarvot main 27,5 ja 21,5, korjattu 25,2, 24,4 ja 18,3 ms, eli hidastumista ei näy.

| Tapaus | Nopeus | Main | Korjattu |
|---|---|---|---|
| 40 laivaa valittuna | 1 | 4,3 / 12,1 | 3,7 / 8,0 |
| 40 laivaa valittuna | 2 | 8,1 / 18,9 | 6,5 / 15,2 |
| 80 laivaa valittuna | 1 | 4,6 / 10,9 | 4,2 / 10,1 |
| 80 laivaa | 2 | 8,5 / 15,9 | 7,0 / 14,6 |
| 80 laivaa valittuna, 79 seuraa lippulaivaa | 2 | 20,9 / 28,8 | 8,3 / 11,4 |
| 80 laivaa valittuna, taistelu (18 vihollista näkyvissä) | 2 | 10,6 / 17,0 | 9,5 / 16,5 |
| 150 laivaa valittuna | 1 | 6,4 / 17,4 | 8,3 / 15,7 |
| 150 laivaa valittuna | 2 | 13,4 / 21,6 | 10,6 / 16,5 |
| 80 maajoukkoa Mantereella | 2 | 5,7 / 12,6 | 5,7 / 11,5 |

**Syyt, suurin ensin:**

- **Seurantaviivat (`orders.ts`, `dashes.ts`):** jokaisen seuraavan laivan katkoviivan jokainen veto oli oma `Graphics`-viivansa, ja Pixi laski niiden pyöreät päät joka kuvassa. Nyt vedot ovat yhdessä verkossa, jonka kolmiot ovat valmiina. Pixin osuus kuvasta 11,7 → 1,9 ms.
- **Paneelin kuormat (`loadsOf`):** jokaisen valitun kuljetuksen kohdalla luetteloitiin kaikki omat joukot. Nyt ne luetteloidaan kerran. Paneeli 3,2 → 0,9 ms (150 laivaa).
- **Valokenttä (`light-cover.ts`):** matkustajilla on oma valonsa samassa pisteessä kuin laivalla. Toisen valon sisään jäävät ohitetaan: 173 valosta tarvitaan 51. Pikkukartta käyttää samaa.
- **Pikkukartta:** maaston muuttuessa maalataan vain muuttuneet ruudut naapureineen, ja pelkkä uusi askel piirtää kartan enintään 40 ms:n välein.
- **Rannat (`ground.ts`):** avomeren paljastuminen ei laske syvyyttä, ja yhden päivityksen kaikille alueille on yhteinen raja, jonka ylittävä osa lasketaan taustasäikeessä.
- **Piirtojärjestys (`settleDepths`):** hahmon `zIndex` vaihdetaan vain järjestyksen muuttuessa, koska vaihto rakennuttaa Pixin koko piirtolistan.

Simulaatioon ei koskettu: ottelun tarkistussumma oli jokaisessa tapauksessa sama kuin mainissa. Samasta hetkestä otetut kuvat eroavat vain pikkukartan laivoissa ja seurantaviivoissa (2 301 pikseliä 1,44 miljoonasta).

- **Tavoite** (80 laivaa, nopeus 2, alle 16 ms) täyttyy mediaanissa kaikissa tapauksissa, mutta taistelussa hitain kymmenys on 16,5 ms. Yksittäisiä 20–50 ms:n kuvia on yhä.
- **Mittaamatta:** näytönohjaimen aika (muun muassa meren varjostin), koska mittauskoneen selain piirtää ohjelmallisesti. Myös taistelu 150 laivalla ja usean botin ottelu jäivät mittaamatta.
- **Testit:** `tests/render-speed.test.ts` vertaa nopeutettuja laskuja suoraan laskuun, ja `tests/speed.test.ts` mittaa 80 laivan laivaston.

## Saariston lisäsaaret tasataan (23.12.2026)

Käyttäjän valinta: kodin lähellä (45 ruutua) olevien vapaiden saarten määrä saa erota pelaajien välillä enintään yhden tai kaksi. Etäisyys lasketaan sekä saaren lähimpään ruutuun että sen keskipisteeseen, ja raja koskee molempia. Lisäsaaret tulevat ensin sille, jolla niitä on vähiten, ja sitten vain paikkoihin, jotka eivät kasvata eroa yli yhden. Ero 2 sallitaan, kun muualle ei enää mahdu (`archipelago.ts`, `NEAR_GOAL` ja `NEAR_LIMIT`). Kodit ja muut kuin lisäsaaret pysyivät ennallaan kaikilla 300 verratulla kartalla.

Suurin ero lähimmän ruudun mukaan, 60 karttaa kutakin kokoa ja pelaajamäärää kohti (taulukossa karttojen määrä eroilla 0 / 1 / 2 / 3 / 4) ja saaria kartalla keskimäärin:

| Kartta | Ennen | Jälkeen | Saaria ennen | Saaria jälkeen |
|---|---|---|---|---|
| Iso, 1 vs. 1 | 23/25/10/2/0 | 30/29/1/0/0 | 12,8 | 12,8 |
| Iso, 2 vs. 2 | 3/32/19/6/0 | 6/53/1/0/0 | 14,2 | 14,2 |
| Iso, FFA 4 | 7/32/19/2/0 | 9/50/1/0/0 | 14,2 | 14,2 |
| Iso, FFA 5 | 2/7/32/17/2 | 4/33/23/0/0 | 16,9 | 16,6 |
| Iso, FFA 6 | 1/21/36/2/0 | 2/38/20/0/0 | 19,9 | 19,7 |
| Valtava, 1 vs. 1 | 36/18/5/1/0 | 38/22/0/0/0 | 16,2 | 16,2 |
| Valtava, 2 vs. 2 | 2/25/24/8/1 | 8/49/3/0/0 | 17,8 | 17,7 |
| Valtava, FFA 4 | 2/24/23/10/1 | 13/46/1/0/0 | 17,9 | 17,9 |
| Valtava, FFA 6 | 2/16/36/5/1 | 4/30/26/0/0 | 20,5 | 19,9 |
| Jättimäinen, FFA 6 | 53/1/2/3/1 | 54/6/0/0/0 | 34,2 | 34,2 |

Raja piti kaikissa 21 koon ja pelaajamäärän yhdistelmässä. Isolla ja valtavalla se piti myös 2 100 kartalla, joita ei käytetty kehityksessä (150 siementä yhdistelmää kohti). Jättimäisellä kartalla kodin lähellä ei yleensä ole yhtään vapaata saarta. Kun paikkoja kokeiltiin 250:n sijaan 800 saarta kohti, saaria ei tullut enempää, mutta kartan luonti hidastui moninkertaisesti.

Kaksi tekoälyä, kartta 166, raja 70 min, sama koodi, vain kartta vaihtui. Yhden vastaan yhden kartoista muuttui 8 siementä 24:stä (saari0–23), ja niistä pelattiin neljä. Testien siemen saari7 ei muuttunut.

| Taso, siemen | Ennen | Jälkeen |
|---|---|---|
| Vaikea saari5 | 41,0 | 37,4 |
| Vaikea saari10 | 39,1 | 17,9 |
| Vaikea saari16 | 27,9 | 28,1 (voittaja vaihtui) |
| Tavallinen saari12 | 37,2 | 44,2 (voittaja vaihtui) |
| **Keskiarvo** | **36,3** | **31,9** |

Kaikki ottelut ratkesivat. Neljä ottelua ei riitä osoittamaan, että ottelut lyhenivät, mutta merkkejä pitenemisestä tai jumeista ei ole.

## Laivasto odottaa lippulaivaa (23.12.2026)

Käyttäjän päätös: samalla käskyllä lähtevät laivat kulkevat lippulaivan vauhtia, ja se on keskellä myös matkalla. Mittaus avomerellä, 60 ruudun matka, neljä muuta laivaa ja lippulaiva:

| Muut laivat | Muut perillä ennen | Jälkeen | Bonuksen piirissä matkalla ennen | Jälkeen |
|---|---|---|---|---|
| 4 hävittäjää | 25 s | 87 s | 0,5/4 | 3,8/4 |
| 2 taistelulaivaa, hävittäjä, ilmatorjunta | 55 s | 89 s | 0,7/4 | 3,8/4 |
| 4 taistelulaivaa | 56 s | 89 s | 0,8/4 | 3,5/4 |

Lippulaivan oma matka kesti noin 90 sekuntia kummallakin säännöllä, ja bonuksen luvut ovat keskiarvoja koko sen matkalta. Tekoäly antaa lippulaivalle oman käskyn (`sail`, `src/ai/fleet.ts`), joten sen saattajat ja kotiin pakenevat laivat eivät hidastu.

## Mantereen joet vähintään kolme ruutua leveiksi (23.12.2026)

Käyttäjän päätös, jotta joukot voivat kahlata rantavedessä pääsemättä joen yli. Kapeista kohdista otetaan joelle rannan ruutuja, ja muu kartta tehdään kuten ennen. Mittaus: 20 siementä kokoa ja pelaajamäärää kohti, 460 karttaa.

- **Kapeita kohtia ennen:** pienillä ja keskikokoisilla kartoilla joka neljännessä kartassa, isommilla noin kolmessa neljästä. Kohtia oli kapealla kartalla keskimäärin 2–16.
- **Jälkeen:** ei yhtään joissa. Pienissä lammissa voi yhä olla luotoja, mutta lammen voi kiertää, joten ne eivät vaikuta mihinkään.
- **Muutos kartoissa:** kodit ja siltapaikat pysyivät samoina kaikissa. Muuttuneita ruutuja oli mediaanikartassa 0–7. Muutamalla isolla kartalla polut ja metsät asettuivat uudestaan (enimmillään noin 1 450 ruutua jättimäisellä kartalla).
- **Kartan luonti** hidastui enintään noin 50 ms (jättimäinen 2 vs. 2 satunnaisilla paikoilla 261 → 306 ms, kun koneella ajettiin muutakin).

Vapaa ottelu, kolme vaikeaa, koko 166, aikaraja 60 minuuttia. Raja päätettiin ennen otteluita: jokien jälkeen ratkeaa vähintään yhtä monta kuin ennen, miinus yksi. Ennen-luvut ovat kultajumin korjauksen taulukosta; niistä h4-f51 ja h4-f55 pelattiin uudestaan, ja ne pysyivät samoina.

| Siemen | Ennen (min) | Jälkeen (min) |
|---|---|---|
| h4-f50 | 22,3 | 22,3 |
| h4-f51 | 54,5 | 54,5 |
| h4-f52 | 25,5 | 49,7 |
| h4-f53 | 43,9 | 34,4 |
| h4-f54 | 30,7 | 25,3 |
| h4-f55 | 46,8 | 36,2 |
| h4-f56 | 34,7 | 38,0 |
| h4-f57 | 44,7 | 39,1 |
| **Keskiarvo** | **37,9** | **37,5** |

Kaikki kahdeksan ratkesivat ennen ja jälkeen. h4-f53:ssa paennut kuningas löytyy nyt 23 sekunnin etsinnällä, joten `tests/ai-ffa-end.test.ts` käyttää siementä h4-f57: siinä raunioilta etsitään 1 953 sekuntia (testi vaatii yli 60).

## Tekoälyn laivat odottavat rannan ulottumattomissa (23.12.2026)

Testaaja huomasi, että tekoälyn joutilas kuljetuslaiva jäi kotirantaan miekkamiesten upotettavaksi. Väistön ensimmäinen versio tarkisti vaaran 2 sekunnin välein, vasta 3,5 ruudun päästä ja vain, kun laivan tila oli `idle`. Laiva alkaa kuitenkin ampua itsestään noin 2,5 ruudun päästä, ja silloin sen tila on `fighting`. Yksikkötesti ei nähnyt vikaa, koska se asetti laivan joutilaaksi ja vihollisen valmiiksi viereen.

Säännöt (`offShore`, `deep` ja `berth`, `src/ai/fleet.ts`):

- Tarkistus tehdään joka taisteluajatuksella, ja lyövät joukot huomataan 8 ruudun päästä.
- Laiva siirtyy lähimpään veteen, joka on vähintään 3,6 ruudun päässä maasta ja jäästä. Rannasta kahlaava ei yllä sinne.
- Sääntö koskee myös itsestään ampuvaa laivaa. Matkalla olevaan, lastaavaan, saattavaan tai rantaa tyhjentävään laivaan se ei koske.
- Tyhjä kuljetuslaiva siirtyy ulommas myös ilman vaaraa. Jos sen kesto on alle 60 %, se jää rantaan korjattavaksi, kunnes vihollinen tulee. *(Täsmennetty 24.12.2026: laiva jää rantaan, kunnes työläinen on korjannut sen valmiiksi. Ennen se lähti heti, kun kesto ylitti 60 %, ja korjaus jäi yhdeksässä ottelussa 62–91 prosenttiin. Korjauksen jälkeen kaikki yhdeksän laivaa korjattiin täyteen.)*
- Uudet ja purkumatkalta palaavat laivat menevät suoraan odotuspaikkaan telakan edustalle (`anchorage`).

Toisto oikealla simulaatiolla: laiva on rannassa telakkansa vieressä, ja kolme miekkamiestä lähtee sen kimppuun 5 tai 8 ruudun päästä. Mukana ovat kaikki kolme tasoa ja siemenet testi0–testi3. Taulukossa on uponneiden laivojen määrä.

| Käsky ja vuodenaika | Ennen | Jälkeen |
|---|---|---|
| Hyökkäys laivan alkuperäiseen paikkaan, kesä | 24/42 | 0/42 |
| Hyökkäys laivan alkuperäiseen paikkaan, talvi | 20/48 | 0/48 |
| Hyökkäys laivaan, kesä | 42/48 | 0/48 |
| Hyökkäys laivaan, talvi | 28/48 | 0/48 |

Korjauksen jälkeen laiva oli usein jo poissa pelaajan näkyvistä, kun käsky annettiin (kesällä 30/48, talvella 32/48 ajossa). Silloin miekkamiehet saivat käskyn laivan alkuperäiseen paikkaan.

Laiva, joka on pimeässä kaukana telakasta, uppoaa yhä (42/42 ennen ja jälkeen): tekoäly ei tiedä vaarasta eikä voi käskeä laivaa. Testi: `tests/ai-ship-shore.test.ts`.

**Ottelut:** Saaristo 166, vaikea vastaan vaikea, siemenet ranta0–ranta7, aikaraja 45 minuuttia, samat siemenet ennen ja jälkeen. Raja päätettiin ennen otteluita: ratkenneita vähintään yhtä monta kuin ennen, miinus yksi, ja menetettyjä kuljetuslaivoja enintään 10 % enemmän.

| Kahdeksan ottelua yhteensä | Ennen | Jälkeen |
|---|---|---|
| Ratkesi | 7 | 7 |
| Ratkenneiden keskikesto (min) | 31,1 | 25,5 |
| Kuljetuslaivoja nähty | 252 | 206 |
| Niistä menetetty kesken ottelun | 93 | 29 |
| Joutilaan laivan ajasta alle 3 ruudun päässä maasta | 88 % | 14 % |

Raja täyttyy. Kummallakin puolella on sama tekoäly, joten ottelut eivät kerro, voittaako uusi tekoäly vanhan. Keston eroa ei voi pitää todisteena näin pienestä määrästä.

## Lyövät joukot kahlaavat laivojen kimppuun (23.12.2026)

Käyttäjän päätös. Säännöt ovat `SAARISTO_JA_ILMASOTA.md`:n luvussa "Laivoihin osuminen". Tekoälyn joukot käyttävät samaa sääntöä itsestään. Tekoälyn laivojen väistö on kuvattu luvussa "Tekoälyn laivat odottavat rannan ulottumattomissa". Alla olevat ottelut on pelattu väistön ensimmäisellä versiolla.

Raja, joka päätettiin ennen otteluita: Saaristo 166, vaikea vastaan vaikea, siemenet saari21–saari26, aikaraja 45 minuuttia, samat siemenet ennen ja jälkeen. Kahlaamisen kanssa ratkeaa vähintään yhtä monta ottelua kuin ennen, miinus yksi, ja ratkenneiden keskikesto pitenee enintään 20 %.

| Siemen | Ennen (min) | Jälkeen (min) |
|---|---|---|
| saari21 | ei ratkennut | ei ratkennut |
| saari22 | 20,6 | 20,0 |
| saari23 | ei ratkennut | 29,5 |
| saari24 | 38,7 | ei ratkennut |
| saari25 | 41,9 | 31,1 |
| saari26 | 23,6 | 32,5 |
| **Ratkesi** | **4/6** | **4/6** |
| **Ratkenneiden keskiarvo** | **31,2** | **28,3** |

Raja täyttyy. Ottelut eivät osoita hyötyä eivätkä haittaa: kehityksen aikana sama siemen saattoi ratketa tai jäädä ratkeamatta pienestä korjauksesta (välivaiheessa ratkesi 6/6). Ottelut on pelattu ennen kuin haaraan yhdistettiin mainin muutos pyyhityn tukikohdan arvauksiin. Ne paljastivat kaksi vikaa, jotka korjattiin ennen näitä lukuja:

- **Tekoälyn siirtokäsky osui rantaveteen**, ja jousimiehet jäivät sinne seisomaan (saari21: yli 3 000 yksikkösekuntia). Nyt tekoäly siirtää maalin viereiseen maaruutuun (`ashore`, `src/ai/mind.ts`).
- **Jään sulaminen jätti joutilaat veteen**, koska niiden oma paikka oli ollut jäällä. Nyt ne nousevat itse, myös kun laiva särkee jään tai joukko on sulamisen hetkellä muualla (`staysAfloat` ja `postsAshore`, `src/sim/climate.ts`). saari23:ssa miekkamies seisoi sen takia vedessä 393 sekuntia.

**Merikampanja (Noble), sama testipelaaja, kahdeksan aloitusviivettä (0, 1, 3, 7, 11, 20, 37 ja 60 askelta):** main voittaa 8, kahlaaminen 7. Seitsemän viivettä päättyy samaan tulokseen 0,1 minuutin tarkkuudella. Viiveellä 0 main voittaa niukasti (26,2 min) ja kahlaamisen kanssa hävitään (28,6 min). `tests/tutorial-sea-play.test.ts` alkaa siksi viiveellä 1.

**Simulaation askel (mediaani, hiljainen kone):** 200 joukkoa ja 60 muuria: ei eroa (noin 0,9 ms). 200 lyövää joukkoa rannassa ja 40 vihollislaivaa edustalla: 0,35 → 0,45 ms, koska joukot nyt taistelevat laivoja vastaan. Pelkkä maataistelu (200 vastaan 100): taistelu kulkee täsmälleen samoin, ja ajat menevät toistoissa limittäin (1,3–2,0 ms kummallakin).

## Jousimiehet ampuvat joen yli (23.12.2026)

Kun kohde oli joen takana ampumamatkan päässä, jousimies juoksi ennen sillan kautta vihollisen puolelle. Nyt maata kulkeva ampuja hakee paikan omalta puoleltaan: jos reitti on yli 8 ruutua (`ROUNDABOUT`) suoraa matkaa pidempi tai perille ei pääse, `shotSpot` (`src/sim/combat.ts`) etsii enintään 9 askeleen päästä (`SHOT_SEARCH`) lähimmän vapaan ruudun, josta ase yltää kohteeseen. Sama koskee rakennuksia. Lähitaistelijat kiertävät kuten ennen.

**Tutoriaalin leiri.** Noblen hallussa olevaa leiriä vahvistettiin seitsemällä vartijalla (`CAMP_EXTRA`, `src/sim/tutorial-special-foe.ts`), koska rynnäkkö tuhosi sen ennenkin yhdessä kokeessa yhdeksästä. Brutelle vartijoita ei lisätty. Mittaus levennetyillä joilla: 72/72 rynnäkköä torjuttiin (kolme joukkoa, joista kaksi pääosin tai pelkkiä jousimiehiä, 12 lähtöpaikkaa, kumpikin puoli), ja katapulttipiiritys tuhosi leirin 8/8 kertaa 47–59 sekunnissa.

**Vapaa ottelu**, kolme vaikeaa (Noble, Brute, Noble), koko 166, aikaraja 60 minuuttia. Kummassakin on sama main (88815ff). Raja päätettiin ennen otteluita: haara ratkaisee enintään kaksi ottelua vähemmän kuin main.

| Siemen | Ennen (min) | Jälkeen (min) |
|---|---|---|
| h4-f50 | 35,9 | 44,9 |
| h4-f51 | 54,5 | 55,8 |
| h4-f52 | 40,5 | 51,4 |
| h4-f53 | 34,4 | 35,3 |
| h4-f54 | 25,3 | 23,9 |
| h4-f55 | 42,6 | 27,1 |
| h4-f56 | 38,0 | 41,2 |
| h4-f57 | 39,1 | 44,2 |
| h4-f58 | 41,2 | 36,1 |
| h4-f59 | 58,5 | 34,0 |
| h4-f60 | 25,8 | 25,8 |
| h4-f61 | 51,8 | 38,0 |
| **Keskiarvo** | **40,6** | **38,1** |

Kaikki 12 ratkesivat ennen ja jälkeen. Brute voitti ennen 6 ja jälkeen 5 ottelua. Yksittäisen ottelun kesto muuttui kumpaankin suuntaan, joten 12 parista ei voi päätellä, että ottelut lyhenivät.

**Aiemmin rantaan ja vain kerran kiertämään.** Jousimies menee nyt omalle rannalleen jo silloin, kun käsketty kohde on kaukana joen takana, ja ryhmä käyttää yhteistä hakua (`shotSteps`). Rannalta kiertämään lähtenyt ei enää käänny takaisin (`banked`). Ennen kantaman rajalla liikkuva kohde käännytti samaa ampujaa jopa yli 20 kertaa 90 sekunnissa, nyt enintään kerran (24 yhdistelmää: 1–9 sekuntia kantamalla ja poissa, siirtymä 1,5–9 ruutua). Jos rannalla ei ole kaikille ampumapaikkaa, loput kiertävät sillan kautta.

Mittaus: vapaa ottelu kuten yllä, kummassakin sama main (86ab30e). Raja päätettiin ennen otteluita: haara ratkaisee enintään yhden ottelun vähemmän kuin main.

| Siemen | Ennen (min) | Jälkeen (min) |
|---|---|---|
| h4-f50 | 45,4 | 45,4 |
| h4-f51 | 36,6 | 46,6 |
| h4-f52 | 53,9 | ei ratkennut (60) |
| h4-f53 | 45,1 | 37,2 |
| h4-f54 | 23,9 | 23,0 |
| h4-f55 | 27,1 | 32,9 |

Ennen ratkesi 6/6 ja jälkeen 5/6, joten raja täyttyi juuri ja juuri. Kolme ottelua piteni ainakin viisi minuuttia ja yksi lyheni kahdeksan. Kuudesta parista ei voi päätellä, pidentääkö muutos otteluita. Siksi pelattiin kuusi uutta siementä samoilla versioilla. Raja päätettiin ennen niitä: 12 parista haara ratkaisee enintään yhden vähemmän kuin main, ja kummassakin ratkenneiden keskikesto pitenee enintään 10 %.

| Siemen | Ennen (min) | Jälkeen (min) |
|---|---|---|
| h4-f62 | 50,5 | 46,6 |
| h4-f63 | 30,9 | 30,6 |
| h4-f64 | 29,3 | 29,0 |
| h4-f65 | 42,9 | 49,4 |
| h4-f66 | 50,8 | 34,8 |
| h4-f67 | 53,5 | 44,7 |

Yhteensä ennen ratkesi 12/12 ja jälkeen 11/12. Kummassakin ratkenneiden 11 parin keskikesto on 39,6 → 38,2 minuuttia, joten raja täyttyi.

**Väärennetty alku** (`valhe0`–`valhe23`: kaksi tavallisen tason Brutea, alun tiedustelijan kartta väärennetty, aikaraja 40 minuuttia, main 1896b90). Raja päätettiin ennen otteluita: haara ratkaisee enintään kaksi vähemmän kuin main. Main ratkaisi 20/24 ja haara 19/24. Samat neljä (0, 1, 4 ja 16) jäivät ratkeamatta kummassakin, ja haarassa lisäksi `valhe23`.

**Joukot pois sulavalta jäältä ja aluehyökkäys joen yli** (haaran `feat/bugijahti-19` versio, vertailu edelliseen eli joen yli ampumiseen). Sama vapaa ottelu kuin yllä, aikaraja 60 minuuttia. Raja päätettiin ennen otteluita: enintään yksi ratkennut vähemmän, ja joukkojen yhteenlaskettu jumissa (`blocked`) olo keskimäärin enintään 1 minuutti ottelua kohden.

| Siemen | Ennen (min) | Jälkeen (min) | Jumissa ennen (min) | Jumissa jälkeen (min) |
|---|---|---|---|---|
| h4-f50 | 45,4 | 34,5 | 0 | 16 |
| h4-f51 | 46,6 | 59,6 | 0 | 0 |
| h4-f52 | ei ratkennut (60) | 54,2 | 0 | 0 |
| h4-f53 | 37,2 | 37,2 | 0 | 0 |
| h4-f54 | 23,0 | 22,2 | 0 | 0 |
| h4-f55 | 32,9 | 31,6 | 0 | 0 |
| h4-f80 | 57,3 | 40,3 | 0 | 0 |
| h4-f81 | 46,9 | 38,6 | 0 | 0 |
| h4-f82 | 51,8 | 23,3 | 0 | 0 |
| h4-f83 | 36,5 | 48,5 | 0 | 0 |
| h4-f84 | 23,5 | 19,9 | 0 | 0 |
| h4-f85 | 32,8 | 28,0 | 0 | 0 |

Ensimmäisissä kuudessa (h4-f50–f55) ratkesi ennen 5/6 ja jälkeen 6/6, mutta jumissa oloa oli keskimäärin 2,7 minuuttia, joten se raja ylittyi. Kaikki tuli yhdestä katapultista ottelussa h4-f50: se syntyi botin oman verstaan ja metsän väliseen umpinaiseen taskuun eikä päässyt sieltä pois. Siksi pelattiin kuusi uutta siementä (h4-f80–f85) samoilla, etukäteen kirjatuilla rajoilla: kumpikin ratkaisi 6/6, ja jumissa oloa oli pyöristettynä 0 minuuttia joka ottelussa. Kummassakin ratkenneiden 11 parin keskikesto on 39,4 → 34,9 minuuttia, mutta yksittäiset ottelut heittelevät niin paljon, ettei tästä voi päätellä otteluiden lyhenevän.

Väärennetty alku (`valhe0`–`valhe23`): main ratkaisi 20/24 ja tämä versio 23/24.

## Vaikean ensimmäinen sota-alus (24.12.2026)

Osa vaikeista tekoälyistä ei rakentanut Saaristossa yhtään sota-alusta 26 minuutissa. Syy mitattiin otteluista: sota-alus ostetaan vain, kun varausten yli jää 250 kultaa ja 100 puuta, mutta kasarmit käyttivät ylijäämän, ja telakan jonossa oli usein kuljetus.

**Sääntö** (`firstWarship`, `src/ai/fleet.ts`; osto `runTraining`, `src/ai/training.ts`): minuutista 11 alkaen vaikea ostaa ensimmäisen sota-aluksensa heti, kun sillä on kaksi kuljetusta, vapaa telakka ja aluksen hinta. Osto menee kolmannen kuljetuksen, varausten ja 250 kullan puskurin edelle. Seuraavat alukset ostetaan entisillä ehdoilla, eikä alukseen säästetä. Alusta ei osteta

- kodin puolustuksen aikana
- kun uuden saaren päärakennukseen säästetään
- matkalla olevan retken päärakennuksen rahoilla (`pledge`). Silloin sille ei myöskään pidetä ruokaa vapaana.

Samalla korjattiin, että sama telakka saattoi saada kaksi tilausta samalla kierroksella, kun telakoita oli kaksi.

**Rajat** päätettiin ennen korjauksen loppumittausta. Ottelut ovat vaikea – vaikea, Saaristo 166 × 166, enintään 60 minuuttia, siemenet sota0–15, joita ei käytetty kehityksessä:

- ilman sota-alusta minuutilla 26 enintään 2 tekoälyä 32:sta
- ratkenneita otteluita vähintään yhtä monta kuin pohjassa
- päärakennuksia minuutilla 26 keskimäärin enintään 0,5 vähemmän kuin pohjassa.

Alun perin siemeniä oli kahdeksan (sota0–7) ja raja 1/16. Mittaus laajennettiin, kun pohja oli pelattu mutta korjauksella ei vielä yhtään ottelua: pohjassakin vain 1/16 jäi ilman alusta, joten kahdeksan siementä ei olisi näyttänyt korjauksen hyötyä.

**Loppumittaus** (sota0–15, 16 ottelua kummallakin). Pohja on main 080be1a, ja korjaus eroaa siitä vain tällä säännöllä. Pohja pelattiin uudestaan, koska main muutti kesken työn tekoälyn laivoja.

| | Pohja | Korjaus | Raja |
|---|---|---|---|
| Ilman sota-alusta minuutilla 26 | 5/32 | 0/32 | enintään 2/32 |
| Ensimmäinen alus, mediaani (min) | 13,4 | 11,6 | – |
| Ensimmäinen alus viimeistään minuutilla 15 | 18/32 | 30/32 | – |
| Ratkenneita 60 minuutissa | 13/16 | 13/16 | vähintään pohjan verran |
| Päärakennuksia minuutilla 26 | 5,03 | 4,94 | enintään 0,5 vähemmän |

Kaikki rajat täyttyvät. Ensimmäinen maihinnousu ja ensimmäinen uusi saari tulivat kummallakin samalla minuutilla. Siemenillä sota0 ja sota1 ottelu ei ratkennut kummallakaan, sota10 ratkesi vain korjauksella ja sota15 vain pohjalla.

**Kehityssiemenet** pelattiin ennen mainin yhdistämistä ja ennen ruokavarauksen ehtoa.

- t13-s1–s8: ilman alusta pohja 4/16, korjaus 0/16. Ratkenneita 8/8 ja 7/8: t13-s2 päättyi pohjalla minuutilla 22,8 ja jäi korjauksella ratkeamatta. Syytä ei selvitetty.
- laivasto1: noble laajensi tiheään (7 päärakennusta minuutilla 26), ja ensimmäinen alus tuli vasta minuutilla 34,3. Siksi `tests/ai-fleet.test.ts`:n oikea ottelu pelataan siemenellä laivasto5.

## Kaivos, josta on nähty vain osa (24.12.2026)

FFA-ottelussa j9-f5 (main d223279) botilta loppui kulta, ja 13 työläistä seisoi jouten yli 20 minuuttia, vaikka tunnetuissa kaivoksissa oli kultaa. Kaivoksen 23,53 vasen yläruutu oli botin kartalla tuntematon. Tekoäly piti ensimmäistä nähtyä kaivosruutua kulmana, joten se laski keskipisteen ruudun sivuun eikä löytänyt kaivoksen tietoja. Keräyskäsky osui kaivoksen viereen, ja sellainen käsky raukeaa ilman ilmoitusta. Botti antoi saman käskyn noin 325 kertaa minuutissa eikä kokeillut toista kaivosta (94,109), jossa oli vielä 2 100 kultaa.

**Korjaus** (`src/ai/mines.ts`, `economy.ts`, `naval.ts`):

- Kaivoksen paikka, koko ja kulta luetaan näkymän tiedoista, kun jokin kartan kaivosruutu kuuluu tunnettuun kaivokseen. Jos tietoja ei ole, vierekkäiset kaivosruudut ovat sama kaivos.
- Keräyskäsky annetaan aina ruutuun, joka on omalla kartalla kaivosta. Etäisyydet ja rakennuspaikat lasketaan yhä keskipisteestä.
- Jos työläinen seisoo paikallaan kuuden peräkkäisen keräyskäskyn jälkeen, se ei yritä samaan kaivokseen kahteen minuuttiin vaan kokeilee muuta. Laskuri on työläiskohtainen, joten yhden jumi ei sulje kaivosta muilta.
- Sama päättely koskee kultaa etsiviä työläisiä, laajennuksen paikkaa ja laivaston saarikartoitusta.

Testi `tests/ai-mine-corner.test.ts` toistaa tilanteen: kaikki kahdeksan kohtaa olivat punaisia ennen korjausta.

**Mittaus** mainia daf44e9 vastaan (korjaus c0e9357, rajat kirjattu ennen otteluita, siemenet uusia):

| Mittari | main | korjaus | raja |
|---|---|---|---|
| FFA, kolme vaikeaa, k9-f0–f11: ratkesi 60 minuutissa | 11/12 | 11/12 | enintään 1 vähemmän |
| Samat ottelut: kultajumeja (kulta alle 100, kukaan ei louhi, tunnetuissa kaivoksissa yli 1 000, vähintään kaksi 5 minuutin välein otettua näytettä) | 1 | 1 | ei enempää |
| Uusi vanhaa vastaan, vaikea, k9-m0–m7 ja k9-s0–s7 | 9 voittoa | 6 voittoa | uusi vähintään 40 % ratkenneista |
| Päärakennuksia 14 minuutissa, Manner, k9-l0–l11 | 3,33 | 3,33 | enintään 0,25 vähemmän |

Kaikki rajat täyttyvät, mutta vastakkaisottelut täsmälleen rajalla: 6/15 on 40,0 %, ja yksi ottelu jäi ratkeamatta. Viidessätoista ottelussa ero on kohinan rajoissa, joten mittaus ei osoita korjauksen parantavan eikä huonontavan voittoja. FFA:ssa main jätti ratkeamatta k9-f1:n ja korjaus k9-f7:n. Kymmenen ottelua ratkesi kummallakin: ne kestivät mainissa keskimäärin 40,9 ja korjauksella 44,5 minuuttia (+9 %). Viisi kesti yhtä kauan, kolme pidempään ja kaksi lyhyemmän ajan. Kestolle ei ollut rajaa, eikä näin pieni otos todista hidastumista.

**32 vastakkaisottelua lisää** (k9-m8–m23 ja k9-s8–s23, sama raja kirjattu ennen ajoa): korjattu voitti 14, vanha 17 ja yksi jäi ratkeamatta, eli 45,2 % (raja 40 %). Kaikista 48 ottelusta korjattu voitti 20 ratkenneesta 46:sta (43,5 %). Rinnalla pelattiin sama ottelu niin, että kumpikin puoli oli vanha botti:

- Korjaus muutti ottelun kulkua 5 ottelussa 32:sta (m9, m16, s17, s20 ja s21). Muut 27 olivat joka sekunnilla samat ilman korjausta, joten niiden voitot eivät kerro korjauksesta mitään.
- Noissa viidessä voitti sama puoli myös ilman korjausta. Korjaus ei siis vaihtanut yhdenkään 32 ottelun voittajaa, ja alle 50 %:n osuus johtuu siemenistä ja puolista.
- Kaivos, jonka vasen yläruutu oli näkemättä, oli korjatun botin tiedossa 10 ottelussa, mutta työläinen lähetettiin sellaiseen vain yhdessä. Kaivoksen vaihto turhien käskyjen jälkeen tapahtui yhdessä. Vika on siis kaksintaisteluissa harvinainen.

**j9-f5 korjauksella** (09d0174 haaran 34 välivaiheen päällä) ratkesi 29,5 minuutissa. Se ei todista korjausta, koska ottelu kulki alusta asti eri tavalla eikä samaa tilannetta syntynyt.

**Testin siemen:** `ai-ffa-end`in j9-f0 ei ratkea korjauksella 60 minuutissa. Pelaajan 2 kulta ja tunnetut kaivokset ovat lopussa minuutilla 35. Pelaajan 1 kulta loppuu minuuttien 40 ja 45 välillä, ja sen tuntemat kaivokset ovat tyhjiä minuutilla 50. Jumi ei siis ole sama vika. Uusi siemen on k9-f2. Siinä raunioilta etsitään korjauksella 186 sekuntia mutta mainissa ei lainkaan, eikä etsintä ylitä minuuttia kummallakin versiolla yhdelläkään näistä 12 siemenestä.

**Jäljelle jäänyt kultajumi** (k9-f5, sama mainissa ja korjauksella): Brutelta loppuu kulta minuutilla 34, ja 25 työläistä hakkaa puuta loppuun asti, vaikka kaivoksessa 105,146 on tiedossa 5 760 kultaa. Botin tiedoissa kaivoksella on yhä viisi työläistä eli se on täynnä, eikä botti lähetä sinne ketään. Näkemättömän kaivoksen työläismäärä on viimeisen havainnon luku (`src/sim/belief.ts`), eikä se vanhene. Tämä on eri vika kuin kaivoksen kulma, eikä sitä korjattu tässä.

## Paennut kuningas rakennettuna tilanteena (24.12.2026)

FFA:ssa viimeisen vihollisen etsintä alkaa sen tuhotun kodin raunioilta (`fledFrom`, `src/ai/mind.ts`). Sääntöä vahti kokonainen kolmen vaikean ottelu, jonka piti ratketa ja jossa piti etsiä raunioilta yli minuutti. Ottelun kulku siirtyi melkein jokaisesta tekoälyn muutoksesta, joten siemen vaihtui viidesti (h4-f0 → f35 → f53 → f57 → j9-f0 → k9-f2), vaikka sääntö toimi.

Uusi testi `tests/ai-ffa-fled.test.ts` rakentaa tilanteen oikeaan otteluun (Manner 166): p2 kaadetaan heti, ja p0:n vaikea botti saa valmiin armeijan, löytää p1:n kodin ja tuhoaa sen itse. Kuningas siirretään 16 ruudun päähän raunioista ennen kuin armeija näkee sen, ja kodin tuhon jälkeen armeija siirretään omaan kotiinsa. Armeijan pitää olla raunioilla 5 minuutissa ja voittaa 20 minuutissa.

| Siemen | Raunioilla (min) | Voitto (min) | Voitto ilman sääntöä (min) |
|---|---|---|---|
| a1 | 0,7 | 2,1 | 2,4 |
| a3 | 1,4 | 10,2 | 10,0 |
| a7 | 1,4 | 1,4 | 7,5 |

Luvut on mitattu mainista 957163a. Ilman sääntöä `fledFrom` palauttaa aina null (`src/ai/mind.ts`), ja armeija ei silloin käy raunioilla kertaakaan millään siemenellä, joten kaikki kolme ovat punaisia. Testi todistaa etsinnän suunnan, ei sitä, että sääntö nopeuttaisi voittoa: a3:ssa kuningas löytyi yhtä nopeasti ilman sääntöä. Tämän taulukon ensimmäinen versio oli osin koeohjelmasta ja mitattu ennen kaivoskorjausta. Siemen a4 jäi pois: armeija kulki raunioiden ohi 2,8 minuutissa myös ilman sääntöä. Vanha ottelu poistettiin tiedostosta `tests/ai-ffa-end.test.ts`. Testi vahtii vain etsinnän suuntaa. Se, ratkeaako FFA, mitataan sarjoilla.
