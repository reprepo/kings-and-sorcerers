# Vaihe 2, osa 1: kuningas, työläiset ja tukikohta

Tämä jatkaa tiedostoa `VAIHE1.md`. Jos säännöt ovat ristiriidassa, tämä voittaa.
Kohdat merkinnällä *(oletus)* ovat Clauden valintoja, joita ette ole vahvistaneet. Kaikki luvut ovat oletuksia.

## Alku

- Pelaajalla on vain **kuningas** (aiemmin pääkomentaja) ja resurssit päärakennukseen. Mukana on kulta kolmeen ensimmäiseen työläiseen, koska muuten peli jäisi jumiin. *(oletus)*
- Pelaajan aloituspaikan vieressä on aina kultakaivos. Muita kaivoksia syntyy kartalle satunnaisesti, yksi myös vihollisen viereen.
- Yksi scout on palaamassa, ja velhon oppilas tulee sen mukana (20.12.2026). Scout saapuu vasta, kun päärakennus on valmis, ja tuo valmiiksi väärennetyn kartan kuten vaiheessa 1. Peli ei kerro väärennöksestä.
- Sotilaita ei ole. Ne koulutetaan parakeista.
- **Tappio** tulee vain kuninkaan kuolemasta. Jos päärakennukset tuhoutuvat, peli jatkuu.

## Kuningas

- Kuningas on pelaaja itse. Hän näkyy aina reaaliajassa ja näkee ympärilleen kaikkialla, myös kaukana kotoa.
- Hän voi aloittaa vain päärakennuksen, mutta auttaa minkä tahansa rakentamisessa. Hän rakentaa kolmen työläisen nopeudella.
- Kuningas paranee hitaasti (2 hp/s), kun häneen ei ole osuttu 10 sekuntiin. Sama koskee vihollisen kuningasta. *(oletus)*

## Näkyminen

- Omat valmiit rakennukset näkyvät aina reaaliajassa ja valaisevat ympäristönsä (päärakennus 11, muut 7).
- Oma joukko näkyy reaaliajassa aina, kun se on alueella, joka näkyy värillisenä. Sellaisen alueen valaisevat kuningas, omat valmiit rakennukset ja joukot, jotka ovat kuninkaan `COMMAND_RADIUS`in tai rakennuksen valon sisällä. Kun kaukainen joukko palaa tällaiselle alueelle, haamu muuttuu heti oikeaksi joukoksi.
- Toisen joukon valossa seisova joukko näkyy ja tottelee, mutta ei itse valaise lisää. Muuten näkyvyys ketjuuntuisi koko kartan yli. *(oletus)*
- Jos haamun paikka näkyy ja on tyhjä, joukko merkitään kateissa olevaksi. *(oletus)*
- Kaikki omat joukot, jotka näkyvät reaaliajassa, tottelevat heti, myös rakennusten luona kuninkaan ollessa poissa. Muille käskyn vie lähetti, joka lähtee kuninkaan tai lähimmän minikomentajan luota.
- Kouluttaminen rakennuksessa onnistuu aina, vaikka kuningas olisi kaukana.

## Palaa kotiin

- Joukon valikossa on valinta **Palaa kotiin, kun valmis**. Kun se on päällä, joukko kävelee käskyn jälkeen itse lähimmän oman päärakennuksen luo. Jos päärakennusta ei ole, se kävelee sinne, missä kuningas oli käskyn lähtiessä.
- Se on asetus, joka säilyy ja muutetaan käskyllä kuten käytöstila. Scouteilla se on alussa päällä, muilla pois. *(oletus)*
- Taistelu matkalla noudattaa käytöstilaa ja fightia kuten normaali käsky.

## Käskyjono

- Kun käskyn antaa **Shift pohjassa**, se lisätään joukon nykyisten käskyjen perään. Esimerkiksi: käske taistelemaan, pidä Shift pohjassa ja käske paikkaan X. Seuraava käsky alkaa, kun edellinen on valmis.
- Ilman Shiftiä annettu käsky korvaa koko jonon, ja Seis tyhjentää sen.
- Shift toimii kaikkien käskyjen kanssa: oikea klikkaus, Liiku, Hyökkää alueelle, Fight, resurssien haku ja rakentaminen.
- Saaristossa jonoon lisätty käsky toiselle saarelle kutsuu lautan kuten tavallinen käsky. Säännöt ovat `SAARISTO_JA_ILMASOTA.md`:ssä (Autolautta).
- Shift pohjassa annetut käskyt lähtevät yhdessä, kun Shiftin päästää ylös. Kauas ne vie siis yksi lähetti. *(oletus)* Saaristossa jokainen uusi saari aloittaa kuitenkin oman käskyn, jotta lautta tulee sinnekin. Kaukaiset joukot tarvitsevat silloin yhden lähetin saarta kohti.
- Joukko tekee jonon käskyt siinä järjestyksessä, jossa ne annettiin, vaikka eri viejät tulisivat perille eri järjestyksessä. Jos myöhempi käsky ehti jo alkaa, se jatkuu vasta aiemman jälkeen.
- **Välilyönti pohjassa** annettu käsky tehdään heti, ja keskeytynyt työ ja muu jono jatkuvat sen jälkeen. Jos joukolla on jono tai rakennus-, korjaus- tai purkutyö kesken, käskyä, joka ei lopu itse (haku, seuraaminen, partio), ei voi ottaa sen edelle, ja peli kertoo syyn. Lyhyt välilyönnin painallus keskittää yhä kartan tukikohtaan.
- **Shift + klikkaus** valitun työläisen jonossa olevaan rakennukseen poistaa sen jonosta, jos rakennusta ei ole vielä aloitettu. Muu jono jää. Kaukaiselle poiston vie lähetti.
- Toisen työläisen jono ei varaa paikkaa: samaan kohtaan saa rakentaa heti. Jonossa ollut käsky raukeaa hiljaa, tai muuttuu auttamiseksi, jos sama rakennus on siinä vielä kesken.
- **Valmis** tarkoittaa: liikkuminen perillä, hyökkäys tai fight perillä ja alue tyhjä vihollisista, rakennus valmis. Kullan tai puun haku ei lopu itse, joten se voi olla vain viimeinen.
- Jos vaihe ei onnistu (esimerkiksi rakennukselle ei ole varaa), siirrytään seuraavaan. Jos taistelujoukko pysähtyy väärän kartan takia esteelle, jono odottaa uutta käskyä. *(oletus)*
- "Palaa kotiin, kun valmis" toimii vasta koko jonon jälkeen.
- Reitti ja numeroidut pysähdyspaikat piirtyvät kartalle koko jonosta.

## Työläiset ja resurssit

- **Kulta:** työläinen kävelee kaivokselle, kaivaa 4 s, tuo 10 kultaa lähimpään päärakennukseen ja jatkaa samaa itse.
- **Puu:** työläinen hakkaa metsän puuta 4 s, tuo 10 puuta lähimpään päärakennukseen ja jatkaa samaa itse. Metsäruudussa on 200 puuta. Kun se loppuu, ruudusta tulee ruohoa ja työläinen siirtyy lähimpään puuhun. *(oletus)*
- Kaivoksen kulta ei lopu vielä. *(oletus)*
- Uusi työläinen alkaa hakea kultaa itse. Sen voi käskeä puuhun, kultaan tai rakentamaan.
- Rakentamisen jälkeen työläinen palaa aiempaan työhönsä. *(oletus)*
- Rakentamisen, korjaamisen ja purkamisen jälkeen työläinen vie kantamansa kuorman itse varastoon. Liikekäskyn jälkeen se jää perille kuorma olalla.
- Kun kaikki valitut työläiset kantavat kuormaa, **Hae kultaa** (G) tai **Hae puuta** (W) muuttuu palautusnapiksi. Jos osa on tyhjin käsin, nappi hakee, ja kantavat vievät ensin kuormansa. Myös oikea klikkaus päärakennukseen palauttaa kuorman, ja sahaan voi viedä puun. Vaurioitunut rakennus korjataan kuorman viennin jälkeen.
- Kuorma viedään lähimpään varastoon, johon pääsee. Jos sellaista ei ole, työläinen jää paikalleen kuorma mukanaan, ja peli kertoo siitä.
- Puuta hakeva ei itse valitse puuta, joka on kartalle piirretyn vihollistornin kantamalla. Jos torni ampuu hakkaajaa, se siirtyy puulle, johon torni ei yllä. Pelaajan osoittama metsä kelpaa silti tornin allakin.
- Työläinen lyö kirveellä (3–5 vahinkoa) vain hyökkäyskäskystä. Itsestään se ei taistele.

## Rakennukset

| Rakennus | Koko | Kulta | Puu | Aika s (1 työläinen) | HP | Tehtävä |
|---|---|---|---|---|---|---|
| Päärakennus | 3×3 | 400 | 200 | 90 | 1500 | 10 ruokaa, kouluttaa työläisiä, resurssien ja scoutin piirrosten palautus |
| Parakit | 3×3 | 150 | 100 | 45 | 800 | Kouluttaa miekkamiehiä, jousimiehiä ja scouteja |
| Maatila | 2×2 | 60 | 60 | 25 | 400 | 8 ruokaa |

- Rakennuksen voi sijoittaa vain alueelle, joka näkyy reaaliajassa tai on pelaajan kartalla, ja jonka kaikki ruudut ovat tyhjää ruohoa.
- Hinta maksetaan, kun rakentaja aloittaa työn paikalla. Jos varat eivät riitä tai paikka onkin varattu, rakentaminen ei ala ja loki kertoo syyn, jos rakentaja on näkyvissä. Jos jonossa odottaneen rakennuksen paikalle on ehtinyt toinen oma rakennus, käsky raukeaa ilman ilmoitusta.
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
