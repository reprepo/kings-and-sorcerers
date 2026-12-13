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
