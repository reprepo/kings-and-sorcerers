# Vaihe 2, osa 1: kuningas, työläiset ja tukikohta

Tämä jatkaa tiedostoa `VAIHE1.md`. Jos säännöt ovat ristiriidassa, tämä voittaa.
Kohdat merkinnällä *(oletus)* ovat Clauden valintoja, joita ette ole vahvistaneet. Kaikki luvut ovat oletuksia.

## Alku

- Pelaajalla on vain **kuningas** (aiemmin pääkomentaja) ja resurssit päärakennukseen. Mukana on kulta kolmeen ensimmäiseen työläiseen, koska muuten peli jäisi jumiin. *(oletus)*
- Pelaajan aloituspaikan vieressä on aina kultakaivos. Muita kaivoksia syntyy kartalle satunnaisesti, yksi myös vihollisen viereen.
- Yksi scout on palaamassa. Se saapuu vasta, kun päärakennus on valmis, ja tuo valmiiksi väärennetyn kartan kuten vaiheessa 1. Peli ei kerro väärennöksestä.
- Sotilaita ei ole. Ne koulutetaan parakeista.
- **Tappio** tulee vain kuninkaan kuolemasta. Jos päärakennukset tuhoutuvat, peli jatkuu.

## Kuningas

- Kuningas on pelaaja itse. Hän näkyy aina reaaliajassa ja näkee ympärilleen kaikkialla, myös kaukana kotoa.
- Hän voi aloittaa vain päärakennuksen, mutta auttaa minkä tahansa rakentamisessa. Hän rakentaa kolmen työläisen nopeudella.

## Näkyminen

- Omat valmiit rakennukset näkyvät aina reaaliajassa ja valaisevat ympäristönsä (päärakennus 11, muut 7).
- Oma joukko näkyy reaaliajassa, kun se on kuninkaan `COMMAND_RADIUS`in **tai** oman valmiin rakennuksen valon sisällä. Kun kaukainen joukko palaa tällaiselle alueelle, haamu muuttuu heti oikeaksi joukoksi.
- Kaikki omat joukot, jotka näkyvät reaaliajassa, tottelevat heti, myös rakennusten luona kuninkaan ollessa poissa. Muille käskyn vie lähetti, joka lähtee kuninkaan tai lähimmän minikomentajan luota.
- Kouluttaminen rakennuksessa onnistuu aina, vaikka kuningas olisi kaukana.

## Palaa kotiin

- Joukon valikossa on valinta **Palaa kotiin, kun valmis**. Kun se on päällä, joukko kävelee käskyn jälkeen itse lähimmän oman päärakennuksen luo. Jos päärakennusta ei ole, se kävelee sinne, missä kuningas oli käskyn lähtiessä.
- Se on asetus, joka säilyy ja muutetaan käskyllä kuten käytöstila. Scouteilla se on alussa päällä, muilla pois. *(oletus)*
- Taistelu matkalla noudattaa käytöstilaa ja fightia kuten normaali käsky.

## Työläiset ja resurssit

- **Kulta:** työläinen kävelee kaivokselle, kaivaa 4 s, tuo 10 kultaa lähimpään päärakennukseen ja jatkaa samaa itse.
- **Puu:** työläinen hakkaa metsän puuta 8 s, tuo 10 puuta lähimpään päärakennukseen ja jatkaa samaa itse. Metsäruudussa on 100 puuta. Kun se loppuu, ruudusta tulee ruohoa ja työläinen siirtyy lähimpään puuhun. *(oletus)*
- Kaivoksen kulta ei lopu vielä. *(oletus)*
- Uusi työläinen alkaa hakea kultaa itse. Sen voi käskeä puuhun, kultaan tai rakentamaan.
- Rakentamisen jälkeen työläinen palaa aiempaan työhönsä. *(oletus)*
- Työläinen ei taistele. *(oletus)*

## Rakennukset

| Rakennus | Koko | Kulta | Puu | Aika s (1 työläinen) | HP | Tehtävä |
|---|---|---|---|---|---|---|
| Päärakennus | 3×3 | 400 | 200 | 90 | 1500 | 10 ruokaa, kouluttaa työläisiä, resurssien ja scoutin piirrosten palautus |
| Parakit | 3×3 | 150 | 100 | 45 | 800 | Kouluttaa miekkamiehiä, jousimiehiä ja scouteja |
| Maatila | 2×2 | 60 | 60 | 25 | 400 | 8 ruokaa |

- Rakennuksen voi sijoittaa vain alueelle, joka näkyy reaaliajassa tai on pelaajan kartalla, ja jonka kaikki ruudut ovat tyhjää ruohoa.
- Hinta maksetaan, kun rakentaja aloittaa työn paikalla. Jos varat eivät riitä tai paikka onkin varattu, rakentaminen ei ala ja loki kertoo syyn, jos rakentaja on näkyvissä.
- Rakentajien nopeudet lasketaan yhteen: ensimmäinen työläinen 1, seuraavat 0,6 kukin, kuningas 3.
- Keskeneräinen rakennus säilyy, jos rakentajat lähtevät. Sitä voi jatkaa kuka tahansa rakentaja.
- Vihollinen voi tuhota rakennuksen. Korjaamista ei vielä ole. *(oletus)*

## Kouluttaminen

| Joukko | Missä | Kulta | Puu | Ruoka | Aika s |
|---|---|---|---|---|---|
| Työläinen | Päärakennus | 50 | 0 | 1 | 12 |
| Scout | Parakit | 60 | 0 | 1 | 14 |
| Miekkamies | Parakit | 80 | 0 | 2 | 16 |
| Jousimies | Parakit | 60 | 30 | 2 | 16 |

Työläinen: 50 hp, nopeus 2.2, näkö 6. Jonossa voi olla viisi. Hinta maksetaan jonoon laitettaessa ja palautetaan, jos koulutus perutaan. Ruoka varataan jonoon laitettaessa.

## Vihollinen

- Vartiot ja partiot kuten ennen.
- **Hyökkäykset:** ensimmäinen lähtee noin 5 minuutin kohdalla ja seuraavat noin 3 minuutin välein. Ryhmä kasvaa vähitellen (2, 3, 4… enintään 8). Se kulkee oikean sillan kautta kohti pelaajan päärakennusta, tai kuningasta, jos päärakennusta ei ole. Se hyökkää matkalla vastaan tulevien joukkojen ja rakennusten kimppuun.
- Hyökkäyksestä ei varoiteta ennen kuin vihollinen näkyy.
- Vihollinen ei vielä kerää resursseja eikä rakenna.
