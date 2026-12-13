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
