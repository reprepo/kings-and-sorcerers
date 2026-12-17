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
- Verkkopelissä tyhjän paikan voi antaa tekoälylle, jolloin kaksi pelaajaa voi pelata yhdessä tekoälyjä vastaan.

## Tavoitteet

- Tekoäly vastaan tekoäly: ottelu päättyy kuninkaan kuolemaan 12–35 minuutissa vähintään 80 prosentissa otteluista, ja Brute ja Noble voittavat kumpikin 40–60 %.
- Vaikea voittaa tavallisen ja tavallinen helpon vähintään 75 prosentissa otteluista.
- Tekoälyn ajattelu vie keskimäärin alle 1 ms askelta kohti.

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
- **Faction-tasapaino ei täyty** (Brute voittaa 0–23 %), mutta epätasapaino on sama jo ennen tekoälyn ilmasotaa ja myös `main`-haaran versiossa 782a7ca (helppo 5–17–2, tavallinen 0–21–3, vaikea 3–19–2). Se ei siis johdu ilmasodasta vaan 13.12. jälkeisistä muutoksista. Maajoukkojen arvoihin ei tässä koskettu.
- **Vaikea voittaa tavallisen 60–63 %**, ei 75 %:a. Jo ennen ilmasotaa luku oli 63–72 %. Häviöotteluissa vaikealla on usein kotikaivos tyhjänä 10. minuutilla, eikä sen puolella ole vapaata laajennuskaivosta (kartan kaivokset voivat olla epäsymmetrisesti), jolloin 10–15 työläistä seisoo. Kokeiltiin aiempaa laajentumista, työläisten koulutuksen jarrua ja kaivosten tiedustelua: vaikutus jäi kohinan sisään, ja yksi niistä sai `valhe4`-ottelun jäämään ratkaisematta, joten ne jätettiin pois.
- Tavallinen voittaa helpon 79–96 %.
