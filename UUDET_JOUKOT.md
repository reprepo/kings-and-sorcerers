# Uudet joukot maalle, merelle ja ilmaan

Päivitetty 20.12.2026

Yhdeksän uutta joukkoa ja velhon automaattiloitsut. **Kaikki viisi vaihetta on toteutettu 20.12.2026.** Toteutuksessa tehdyt valinnat ovat luvussa 13.

Merkinnät: *(ehdotus)* = Clauden ehdotus, joka hyväksyttiin toteutettavaksi sellaisenaan. Muut kohdat olet päättänyt itse. **Kaikki hinnat, kestot, ruoat ja vahingot ovat ehdotuksia**, ellei tekstissä sanota toisin, ja niitä säädetään testiotteluiden perusteella.

---

## 1. Yhteenveto

| Joukko | Koodinimi *(ehdotus)* | Kenelle | Missä tehdään | Tehtävä |
|---|---|---|---|---|
| **Kilpimies** | `shieldBearer` | Molemmat | Barracks | Suojaa muita nuolilta ja tainnuttaa lyöjiä |
| **Kentauri** | `centaur` | Molemmat | Stable | Ampuu juostessaan |
| **Ruutikärry** | `powderCart` | Brute | Workshop | Räjäyttää muureja ja väijyy ansana |
| **Miinalaiva** | `minelayer` | Molemmat, vain Saaristo | Shipyard | Laskee ja raivaa miinoja |
| **Viestikyyhky** | `pigeon` | Molemmat | Fortress ja castle | Vie käskyn nopeasti ilmateitse |
| **Griippiratsastaja** | `griffinRider` | Noble | Air complex | Iskee nopeasti ja metsästää kyyhkyjä |
| **Säävelho** | `weatherMage` | Noble | Magical sanctum | Muuttaa säätä ja maastoa |
| **Manaaja** | `necromancer` | Brute | Magical sanctum | Nostaa kaatuneista luurankoja |
| **Velhon oppilas** (Sorcerer's apprentice) | `apprentice` | Molemmat | Ei missään: yksi tulee alussa scoutin mukana | Kaappaa viestintuojia jo alkupelissä |

Kumpikin faction saa kaksi uutta omaa joukkoa: Brute ruutikärryn ja manaajan, Noble griippiratsastajan ja säävelhon. Tavallinen velho säilyy molemmilla.

### Hinnat ja arvot *(ehdotus)*

| Joukko | Kulta / puu | Ruoka | Aika | Hp | Panssari | Nopeus | Näkö | Kantama | Vahinko |
|---|---|---|---|---|---|---|---|---|---|
| Kilpimies | 80 / 30 | 2 | 18 s | 160 | 3 | 2,0 | 7 | 1,1 | 6–9 / 1,5 s |
| Kentauri | 110 / 40 | 3 | **18 s** (päätetty) | 80 | 0 | **3,3** (päätetty) | 8 | **5,5** (päätetty) | **11–15** (päätetty) / 1,5 s |
| Ruutikärry | 50 / 35 | 1 | 16 s | 90 | 0 | 2,6 | 6 | – | 220 kerran, alue 1,75 |
| Miinalaiva | 150 / 130 | 3 | 30 s | 260 | 1 | 1,8 | 9 | – | miina 160, alue 1,5 |
| Viestikyyhky | 40 / 0 | 0 | 8 s | 15 | 0 | 7,0 | 5 | – | – |
| Griippiratsastaja | 200 / 80 | 4 | 30 s | 340 | 0 | 3,6 | 9 | 1,2 | 20–27 / 1,3 s |
| Säävelho | 180 / 80 | 2 | 32 s | 70 | 0 | 2,2 | 8 | 5 | 4–6 / 1,5 s |
| Manaaja | 180 / 80 | 2 | 32 s | 70 | 0 | 2,2 | 8 | 5 | 4–6 / 1,5 s |
| Velhon oppilas | – (tulee ilmaiseksi) | **1** (päätetty) | – | **50** (päätetty) | 0 | 2,2 | 8 | – | – |

Nopeus on ruutuja sekunnissa. Vertailuksi: jousimiehen hp on 70, kantama 5,5 ja vahinko 10–14 / 1,5 s. Ratsumiehen nopeus on 3,9 ja vahinko 14–19 / 1,3 s. Factionin omien joukkojen arvot ovat valmiita eikä niihin käytetä factionien kertoimia, kuten nytkään.

Lisävaatimukset: viestikyyhkyn voi tehdä vasta **fortressista** alkaen, joten alkupelissä käskyt kulkevat yhä viestinviejillä. Kentauri ja ratsumies koulutetaan **stablesta** (talli: 200 kultaa, 150 puuta, 50 s, 3×3, 800 hp), joka vaatii fortressin ja blacksmithin. *(päätetty 20.12.2026)*

Kentauri, griippiratsastaja, ruutikärry, miinalaiva, säävelho ja manaaja vaativat lisäksi kehityksen **viisaiden tornissa** (hinnat ja lista: `docs/VAIHE2B.md`, Rakennukset). *(päätetty 20.12.2026)*

## 2. Maajoukot

### Kilpimies

* **Kilpimuuri** on päälle kytkettävä tila. Kilpimies kulkee puolella nopeudella, ja enintään 2 ruudun päässä sen takana olevat omat ottavat nuolista **60 % vähemmän** vahinkoa.
  * "Takana" tarkoittaa, että kilpimies on ampujan ja kohteen välissä. Usean kilpimiehen suojat eivät kasaudu. *(ehdotus)*
  * Suoja koskee jousimiesten, kentaurien, archer towerin ja castlen nuolia. Se ei auta räjähdyksiin, taikaan eikä lähitaisteluun. *(ehdotus)*
* **Torjunta:** kilpimies torjuu itsestään yhden lähitaisteluiskun **8 sekunnin välein**. Isku ei tee vahinkoa, ja lyöjä on tainnutettu **2,5 sekuntia**.
  * **Kuninkaaseen, komentajaan ja jättiin tainnutus kestää vain 1 sekunnin.** Muuten muutama kilpimies voisi lukita kuninkaan paikalleen.
  * Tainnutettu ei liiku, lyö eikä loitsi. Jo tainnutettua ei voi tainnuttaa uudelleen ennen kuin edellinen tainnutus on ohi. *(ehdotus)*
  * Nuolia ja räjähdyksiä ei voi torjua.
* **Heikkous:** räjähdykset sekä ratsuväki, joka kiertää sivulta.

### Kentauri

* **Ampuu juostessaan** täydellä nopeudella ja täydellä vahingolla.
* **Väistää itse** lähitaistelijoita latauksen ajan, kuten sotalaivat nyt (`canKite`). **Pidä paikka (D)** estää väistämisen.
* **Nopeus on 3,3**, jotta ratsumies (3,9) saa sen kiinni. Nopeudella 3,6 kentauri ehtisi ampua takaa-ajajaa noin 9 kertaa, nopeudella 3,3 noin 5 kertaa.
* **Heikkous:** hauras. Ratsumiehen × 1,5 -lisävahinko jousimiehiin koskee myös kentauria, samoin keihäsmiehen × 2,5 ratsuväkeen. *(ehdotus)*
* Osuu maahan, ilmaan ja laivoihin kuten jousimies. *(ehdotus)*
* Lumber millin jouset (kantama) ja nuolet (vahinko) parantavat myös kentauria (`docs/VAIHE2B.md`, Rakennukset).

### Ruutikärry (Brute)

* Ajaa kohteen luo, räjähtää ja tuhoutuu itse. Räjähdys satuttaa myös omia. Jos kärry tuhotaan ennen perille pääsyä, se ei räjähdä.
* **Muurinmurtaja:** kolminkertainen vahinko muureihin, portteihin ja torneihin. Yksi kärry avaa aukon tavalliseen muuriin (500 hp): 220 × 3 panssarin jälkeen on noin 508.
* **Ansa:** kärryn voi pysäyttää ja naamioida puuksi. *(päätetty 20.12.2026, aiemmin heinäkuorma)* Se räjähtää, kun vihollinen tulee viereen.
  * Vihollinen näkee samanlaisen puun kuin metsässä, eikä joukko ala ampua sitä itse. Omistaja ja liittolainen näkevät kärryn puun läpi, samoin devmoden ja katsojan koko kartta. Pelaaja voi käskeä ampumaan sitä. *(ehdotus)*
  * Viestinviejä ja tiedustelija laukaisevat ansan vain, jos pelaaja niin valitsee. *(ehdotus)*
* **Ketjuräjähdys:** tulipallo tai toinen räjähdys sytyttää 1,75 ruudun säteellä olevat kärryt. Tämä on ainoa tapaus, jossa tuhottu kärry räjähtää. *(säde on ehdotus)*
* Säävelhon sumun sisällä kärry ei räjähdä (luku 5).

## 3. Miinalaiva

* **Miinarivi** vedetään hiirellä kuten muuri. Yksi miina maksaa noin **15 kultaa**, ja niitä saa olla enintään **12** pelaajaa kohti. *("pelaajaa kohti" on ehdotus)*
* Miina räjähtää, kun vihollisen laiva tai soutuvene tulee 0,8 ruudun päähän. Se upottaa kuljetuslaivan (100 hp) yhdellä osumalla, mutta hävittäjälaiva (320 hp) kestää yhden. *(ehdotus)*
* Omat ja liittolaisen laivat eivät laukaise miinoja. *(ehdotus)*
* Vihollinen näkee miinan vasta 2 ruudun päästä. Sukellusvene ja toinen miinalaiva huomaavat miinat kauempaa. *(2 ruutua ja sukellusvene ovat ehdotuksia)*
* **Raivaus:** miinalaiva huomaa vihollisen miinat **4 ruudun** päästä ja kerää ne pois.
* **Talvella** reunajään alle jääneet miinat eivät räjähdä. Kevään jäänlähtö ei vaikuta miinoihin.
* **Merkit kartalla:** tiedustelija ja sukellusvene piirtävät löytämänsä miinat karttaan. Velho voi siis väärentää karttaan myös **olemattoman miinakentän**.
* Kun väärentäjä maalaa miinan ruudun muuksi kuin vedeksi tai lisää sen päälle rakennuksen, miina poistuu piirroksesta.
* Laivat kiertävät miinat, jotka ovat pelaajan omalla kartalla. Väärennetty miinakenttä ohjaa siis laivaston toista reittiä. *(ehdotus)*
* Miinalaiva on aseeton.

## 4. Ilmajoukot

### Viestikyyhky

* **Oletusviejä:** kaukainen käsky lähtee aina kyyhkyllä, jos sellainen on vapaana, muuten viestinviejällä. Erillistä painiketta ei ole. Tilannekyselyn vie aina viestinviejä.
* **Paikat:** fortressin ja castlen paneelissa on kunnon alla viisi paikkaa, jotka täyttyvät rakennuksen omilla kyyhkyillä. Matkalla oleva näkyy haaleana ja aamua odottavalla on kuu. Tyhjän paikan klikkaus kouluttaa kyyhkyn. Viiden raja on silti pelaajan kaikille kyyhkyille yhteinen.
* Kyyhky lentää suoraan vesien, metsien ja muurien yli.
* **Ei tuo tietoa takaisin.** Viestinviejä kertoo palattuaan joukkojen tilanteen, kyyhky ei. *(ehdotus)*
* Kyyhky tehdään fortressissa tai castlessa, asuu siellä ja lähtee sieltä. Perille päästyään se lentää takaisin, ja sitä voi käyttää uudelleen. Kyyhkyjä saa olla enintään 5. *(ehdotus)*
* **Ei lennä pimeässä:** yöllä käskyn vie viestinviejä. Jos sellaista ei ole vapaana, kyyhky lähtee aamulla. Sumu hidastaa kyyhkyä.
* **Vihollinen lukee kirjeen:** alas ammutun kyyhkyn käsky näkyy viholliselle, jos hänen joukkonsa ehtii putoamispaikalle **20 sekunnissa**.
* **Velho voi siepata** kyyhkyn ja väärentää käskyn kuten viestinviejällä. Hinta on sama, 25 manaa. *(hinta on ehdotus)*
* Kyyhkyyn osuvat kaikki ilmaan ampuvat aseet. Lähettäjälle kerrotaan vasta, kun kyyhkyä ei ole kuulunut takaisin. *(ehdotus)*

### Griippiratsastaja (Noble)

* **Laskeutuminen:** griippi voi levätä maassa, missä se paranee nopeasti. Maassa siihen osuvat myös lähitaistelijat, mutta ilmatorjunta ei.
* **Syöksyisku:** ensimmäinen isku ilmasta tekee **kaksinkertaisen vahingon**. Uusi syöksy on mahdollinen noin **10 sekunnin** kuluttua.
* **Kyyhkyjen metsästys:** jahtaa vihollisen viestikyyhkyjä itse näköetäisyydellään. Muihin lentäviin se ei osu. Griippi ei saa kyyhkyä kiinni takaa (3,6 ja 7,0), joten sen pitää päästä reitille vastaan. *(osumasääntö on ehdotus)*
* Jos kilpimies torjuu syöksyn, griippi putoaa maahan tainnutuksen ajaksi. *(ehdotus)*
* **Heikkous:** hävittäjä (nopeus 4,0), jousimiehet ja rocket tower.

## 5. Taikajoukot

Säävelholla ja manaajalla on mana kuten velholla: enintään 100, ja magical sanctum palauttaa sitä nopeammin. *(ehdotus)* Velhon oppilaalla manaa on enintään 50.

### Velhon oppilas

Englanniksi **Sorcerer's apprentice**. Huijari, joita jokainen pelaaja saa **yhden koko ottelussa** *(päätetty 20.12.2026)*. Se saapuu alun scoutin rinnalla, kun town hall valmistuu, kulkee scoutin vauhtia ja on perille asti yhtä turvassa kuin scout. Jos pelaaja käskee sitä matkalla itse, turva ja vauhti päättyvät. Saaristossa se tulee scoutin veneen kyydissä, nousee rannassa maihin ja kävelee loppumatkan itse. Perusteiden tutoriaali opettaa oppilaan: se tulee alun scoutin mukana, väärentää käskyn ja kartan, ja se ylennetään velhoksi magical sanctumissa. Muissa tutoriaaleissa oppilasta ei ole. Velho vaatii fortressin, blacksmithin ja magical sanctumin, joten oppilas tuo huijaamisen jo alkupeliin.

| | Velhon oppilas | Velho |
|---|---|---|
| Hinta | Ilmainen, 1 ruoka | 180 kultaa, 60 puuta, 2 ruokaa |
| Loitsut | Vain hallinta | Hallinta, näkymättömyys, parannus, tulipallo |
| Kenet voi hallita | Viestinviejä, kyyhky ja tiedustelija (myös tiedustelukone ja -laiva) | Myös taistelujoukot |
| Manaa enintään | 50 | 100 |
| Manaa alussa | 40 | 50 |
| Mana palautuu | 0,5 sekunnissa, sanctumin lähellä 2,5 | Sama |
| Hallinnan hinta | 25 manaa | 25 manaa, taistelujoukko 75 |
| Hallinnan kantama | 6 ruutua | 8,7 ruutua |
| Hallinnan kesto | 40 s | 60 s, taistelujoukko 25 s |
| Automaattihallinta | Ei | Kyllä (luku 6) |
| Ase | Ei, ei taistele lainkaan | Energiaisku 4–6 |
| Enimmäismäärä | 1 koko ottelussa | Ei rajaa |

* **Väärentäminen:** oppilas väärentää kaapatun käskyn (15 manaa) tai kartan (ei maksa manaa). Kaappaus maksaa 25 manaa, joten saapuvan oppilaan 40 manaa riittää heti kumpaankin. Kartasta oppilas näkee 50 ruutua ja voi muuttaa 70 ruutua kaappauspaikan ympäriltä (`docs/VAIHE3.md`, Kartan väärentäminen).
* **Ylennys:** kun magical sanctum on valmis, oppilaan voi ylentää siellä velhoksi: **80 kultaa, 40 puuta ja 1 ruoka lisää**.
  * Ylennys kestää **15 sekuntia**, ja oppilas on sen ajan turvassa sanctumin sisällä.
  * Oppilas kävelee itse sanctumille. Mana säilyy.
* Kuolleen tai ylennetyn oppilaan tilalle ei saa uutta.
* Factionin kertoimet eivät vaikuta oppilaaseen, kuten eivät velhoonkaan. *(ehdotus)*
* **Heikkous:** hidas, aseeton ja hauras. Viestinviejän reitin varrella sen voi yllättää kuka tahansa, ja huijauksen voi huomata, jos oppilaan näkee teossa.

### Säävelho (Noble)

| Loitsu | Vaikutus | Mana *(ehdotus)* | Kesto *(ehdotus)* |
|---|---|---|---|
| **Jääsilta** | Jäädyttää enintään 5 ruutua pitkän ja 2 leveän palan vettä | 45 | 20 s |
| **Sumu** | Lyhentää näköä ja kastelee ruudin | 35 | 25 s |
| **Muta** | Hidastaa maajoukkoja kuten kevään muta (−35 %) | 30 | 25 s |
| **Vastatuuli** | Hidastaa laivoja ja lentäviä | 35 | 20 s |
| **Salama** | Kallis isku yhteen kohteeseen, osuu myös lentäviin ja laivoihin: 70–90 vahinkoa | 60 | heti |

* **Jääsilta ja saaret:** silta riittää jokien yli. Saarten välissä on aina vähintään 10 ruutua vettä, joten kuljetuksia tarvitaan yhä. Peräkkäisiä siltoja ei voi ketjuttaa jään päältä. *(ehdotus)*
* **Sulaminen hukuttaa** sillalla olevat kuten keväällä, joten silta voi olla myös ansa. Rantaruudussa oleva jää kahlaamaan. Viimeiset 5 sekuntia jää halkeilee näkyvästi. *(ehdotus)*
* **Laiva jumiin jäähän:** laivan päälle loitsittu jää pysäyttää sen **5 sekunniksi**. Sen jälkeen laiva rikkoo jään kuten nytkin.
* **Sade kastelee ruudin:** sumun sisällä ruutikärry ei räjähdä, ja tulipallo tekee vain **puolet** vahingosta.
* Loitsut vaikuttavat myös omiin joukkoihin. *(ehdotus)*

### Manaaja (Brute)

| Loitsu | Vaikutus | Mana *(ehdotus)* |
|---|---|---|
| **Nosta kaatunut** | Kaatuneesta nousee luuranko **60 sekunniksi** | 15 |
| **Ruumiin räjäytys** | Räjäyttää maassa olevan kaatuneen: 50–65 vahinkoa, alue 1,25 | 25 |
| **Kuolleen muisti** | Lukee kaatuneen vihollisen viestinviejän käskyn tai tiedustelijan piirtämän kartan | 20 |

* **Luurankoja** saa olla enintään **5 manaajaa kohti**, sekä itse että automaattisesti nostettuja. Ne seuraavat manaajaa eivätkä tarvitse viestinviejiä tai ruokaa. *(raja oli ensin 8; seuraaminen on ehdotus)*
* **Luuranko muistaa aseensa:** kaatuneesta jousimiehestä ja kentaurista nousee ampuva luuranko, ratsumiehestä nopea ja muista lähitaistelija. Luurangolla on 40 % alkuperäisen kestosta ja 60 % vahingosta. *(osuudet ovat ehdotuksia)*
* **Luurankojousimiehen jouset ja nuolet ovat nostajan:** kantama ja nuolten lisävahinko tulevat luurangon omistajan lumber millin tasoista, eivät kaatuneen omistajan. Lisä tulee siis kerran, myös silloin, kun kaatunut oli oma. Nuolten taso nostaa vahinkoa yhtä monta prosenttiyksikköä kuin elävällä jousimiehellä, ja tuloksesta luuranko tekee 60 %. Aseiden tasot periytyvät yhä kaatuneelta. *(päätetty 23.12.2026)*
* **Ruumiin räjäytys** vahingoittaa myös omia. Räjäytettyä kaatunutta ei voi enää nostaa.
* **Kaatunut säilyy maassa 60 sekuntia, talvella 2 minuuttia.** Koneista ja laivoista ei jää ruumista, eikä luurangoista tai hukkuneista. *(luurangot ja hukkuneet ovat ehdotus)*
* Sekä omat että vihollisen kaatuneet kelpaavat. *(ehdotus)*

## 6. Automaattiloitsut

* **Hiiren oikea nappi** loitsun painikkeella kytkee automaattitilan päälle ja pois. Tila on velhon loitsuilla **hallinta (mind control)** ja **parannus (heal)** sekä manaajan loitsulla **nosta kaatunut**. Vasen nappi toimii kuten ennen.
* **Merkki painikkeessa:** kun tila on päällä, loitsun painikkeen ympärillä kiertää **pieni, liikkuva kultainen kimallus**.
  * Jos pelaaja on valinnut laitteestaan vähemmän liikettä, kimalluksen tilalla on paikallaan pysyvä kultainen reunus. *(ehdotus)*
  * Jos valittuna on useita velhoja, joilla on eri tila, kimallus on himmeämpi, ja klikkaus kytkee tilan kaikille päälle. *(ehdotus)*
  * Painikkeen ohjeteksti kertoo oikean napin toiminnon ja nykyisen tilan. *(ehdotus)*
* **Automaattinen hallinta** kaappaa itse kantamalle (8,7 ruutua) tulevat vihollisen **viestinviejät, kyyhkyt ja tiedustelijat**. Siitä tulee **ilmoitus**.
  * Saalis **odottaa velhon luona**. Ilmoitusta klikkaamalla pääsee väärentämään viestinviejän tai kyyhkyn käskyn tai tiedustelijan kartan.
  * Jos pelaaja ei ehdi **60 sekunnissa**, hallinta loppuu ja saalis jatkaa matkaansa.
  * **Automaattihallinta jättää aina 30 manaa.** Kaappaus maksaa 25, joten velho kaappaa vain, kun manaa on vähintään 55. Itse loitsittua hallintaa raja ei koske.
* **Automaattinen parannus** parantaa itse kantamalla (6 ruutua) olevan haavoittuneen oman tai liittolaisen joukon. Se valitsee pahimmin haavoittuneen eikä tuhlaa loitsua alle 90 hp:n vaurioon, paitsi jos joukolla on alle puolet kestosta jäljellä. *(valintasääntö on ehdotus)*
* **Automaattinen nosto** nostaa itse kantamalla (6 ruutua) olevan kaatuneen, myös ilman vihollisia lähellä.
  * Se valitsee kaatuneen, josta tulee **vahvin luuranko**, ja lopettaa, kun manaajalla on **5 luurankoa**. Monta manaajaa nostaa siis monta kaatunutta.
  * **Se jättää aina 25 manaa** ruumiin räjäytykseen tai kuolleen muistiin, joten manaa pitää olla vähintään 40. Itse loitsittua nostoa raja ei koske.
  * Vihollisen **viestinviejät, tiedustelijat ja vakoojat jäävät maahan**, jotta ne voi lukea kuolleen muistilla.
  * Näkymätön manaaja odottaa, koska nosto paljastaisi sen. *(ehdotus)*
  * Botit eivät käytä automaattinostoa, vaan nostavat kaatuneita vain vihollisen lähellä kuten ennenkin.
* **Automaattikorjaus työläiselle ja kuninkaalle** kytketään **Korjaa**-painikkeen oikealla napilla tai Shift+C:llä. Se on aluksi pois päältä.
  * Korjaaja lähtee itse **omien vaurioituneiden rakennusten ja koneiden** luo: työläinen 10 ja kuningas 6 ruudun päästä. Liittolaisen koneet korjataan vain käskystä.
  * Se keskeyttää myös **kullan tai puun keruun** ja palaa sitten samaan työhön. Paikka kaivoksella säilyy. Joutilas palaa omalle paikalleen. Käskyt ja rakentaminen menevät aina edelle.
  * Uutta korjausta ei aloiteta, jos **kultaa tai puuta on alle 100**.
  * **Vaara:** korjaaja odottaa, jos 8 ruudun päässä kohteesta näkyy aseistettuja vihollisia, ja lopettaa, jos niitä tulee kesken työn. Se yrittää uudestaan 5 sekunnin välein. *(etäisyys on ehdotus)*
  * **Kuninkaan turva:** kuningas odottaa myös silloin, kun vihollisia näkyy 10 ruudun päässä siitä itsestään tai mistään sen tukikohdan rakennuksesta (omat rakennukset enintään 20 ruudun päässä kuninkaasta). *(etäisyydet ovat ehdotus)*
  * Samaan kohteeseen lähtee itsestään enintään **3 korjaajaa**, eikä kohteeseen lähdetä pitkää kiertotietä. *(ehdotus)*
  * Botit eivät käytä automaattikorjausta.
* Velho ja manaaja eivät lähde automaattitilassa kohteen perään, vaan loitsivat vain kantamalle. *(ehdotus)*
* **Velhon oppilaalla ei ole automaattitilaa.** Sen kaappaukset loitsitaan aina itse. Jos valittuna on velhoja ja oppilaita, oikea nappi vaikuttaa vain velhoihin. *(sekavalinta on ehdotus)*
* Kaukana olevan velhon tila vaihtuu vasta, kun viestinviejä tuo käskyn, kuten muutkin asetukset. *(ehdotus)*

## 7. Kuka voittaa kenet

| Joukko | Hyvä näitä vastaan | Heikko näitä vastaan |
|---|---|---|
| Kilpimies | Jousimiehet, miekkamiehet, yksittäiset vahvat lyöjät | Katapultti, cannon tower, tulipallo, kiertävä ratsuväki |
| Kentauri | Miekkamiehet, jätit, työläiset | Ratsumies, tornit, jousimiesjoukko |
| Ruutikärry | Muurit, portit, tornit, tiiviit joukot | Jousimiehet, säävelhon sumu |
| Miinalaiva | Kuljetuslaivat, kapeat salmet | Kaikki aseistetut laivat, toinen miinalaiva |
| Viestikyyhky | Pitkät matkat, joet ja saaret | Jousimiehet, griippi, velho, yö |
| Griippiratsastaja | Työläiset, viestinviejät, tiedustelijat, katapultit | Hävittäjä, jousimiehet, rocket tower |
| Säävelho | Laivastot, ilmajoukot, ruutikärryt | Kaikki, jos se jää yksin |
| Manaaja | Pitkät taistelut, viestinviejien reitit | Nopeat iskut, ratsuväki, taistelut ilman kaatuneita |
| Velhon oppilas | Viestinviejät, kyyhkyt ja tiedustelijat alkupelissä | Kaikki aseistetut joukot, saattajat |

## 8. Pikanäppäimet *(ehdotus)*

| Rakennus | Joukko ja näppäin |
|---|---|
| Barracks | Kilpimies H |
| Stable | Ratsumies C, kentauri N (rakennus: L Kehitys-välilehdellä) |
| The tower of knowledge | Räjähteet E, petojen kesytys B, kielletyt taiat M, raskaat laivat H, sukellustekniikka D (rakennus: N Kehitys-välilehdellä) |
| Workshop | Ruutikärry P |
| Fortress ja castle | Viestikyyhky P |
| Air complex | Griippiratsastaja G |
| Magical sanctum | Säävelho W, manaaja N, oppilaan ylennys P |
| Shipyard | Miinalaiva M |

Nämä näppäimet ovat vapaita omissa rakennuksissaan. Kykyjen näppäimet: kilpimuuri X, ansa K ja ansan laajempi laukaisu Shift+K, griipin laskeutuminen B, miinarivi N, automaattihallinta Shift+X, automaattiparannus Shift+Z ja automaattinosto sekä työläisen ja kuninkaan automaattikorjaus Shift+C. Säävelhon ja manaajan loitsut ovat J, U, N, W ja K.

## 9. Tekninen toteutus

| Kerros | Tiedostot | Muutokset |
|---|---|---|
| Tyypit ja luvut | `src/sim/types.ts`, `data.ts`, `units.ts` | Uudet `UnitKind`- ja `SpellKind`-arvot, hinnat, aseet, loitsut |
| Taistelu | `combat.ts`, `weapons.ts`, `movement.ts` | Tainnutus, torjunta, kilpimuurin suoja, ampuminen liikkeestä, kärryn ja ketjun räjähdykset |
| Meri | `naval.ts`, `routes.ts`, uusi `mines.ts` | Miinat, raivaus, reitit miinojen ohi, jumiin jäävä laiva |
| Käskyt | `orders.ts`, `messengers.ts`, `deceit.ts` | Kyyhky käskyn viejänä, pudonnut kirje, kyyhkyn väärentäminen |
| Taika | `magic.ts`, uusi `corpses.ts` | Automaattiloitsut, säävelhon ja manaajan loitsut, kaatuneet, luurangot, oppilaan omat rajat hallinnalle ja manalle, ylennys |
| Sää | `climate.ts` | Paikallinen jää, sumu, muta ja tuuli nykyisten sääntöjen päälle |
| Tieto | `view.ts`, `belief.ts`, `scouts.ts`, `chart.ts` | Miinat kartassa. Näkymä ei saa paljastaa miinoja, ansaa tai kaatuneita, joita pelaaja ei voi nähdä. |
| Tekoäly | `src/ai/` | Luku 10 |
| Verkkopeli | `src/net/protocol.ts`, `codec.ts` | Uudet joukot, käskyt ja näkymän kentät, `PROTOCOL_VERSION` 8. Nykyinen numero ja jokaisen version muutos ovat tiedostossa `protocol.ts` |
| Käyttöliittymä | `panel.ts`, `magic.ts`, `hotkeys.ts`, `match.ts`, `style.css`, `i18n.ts` | Uudet painikkeet, kultainen kimallus, ilmoitus kaappauksesta, tekstit suomeksi ja englanniksi |
| Piirto ja äänet | `src/render/`, `src/audio/` | Yhteiset joukot kummankin factionin ulkoasulla, luurangot, miinat, loitsut ja äänet |

### Testit

* Tainnutus kestää 2,5 s, mutta kuninkaaseen, komentajaan ja jättiin 1 s. Torjunta toistuu aikaisintaan 8 sekunnin kuluttua.
* Ratsumies saa kentaurin kiinni avoimella kentällä.
* Yksi ruutikärry rikkoo muurin. Sumussa se ei räjähdä.
* Vihollisen näkymässä ei ole miinaa eikä tietoa ansasta, ennen kuin säännöt sallivat sen.
* Kyyhkyä ei voi tehdä town hallissa. Kyyhky ei lähde yöllä. Pudonneen kirjeen voi lukea 20 sekunnin ajan.
* Automaattihallinta kaappaa viestinviejän, kyyhkyn ja tiedustelijan, mutta ei muita joukkoja. Se ei toimi alle 55 manalla, ja manaa jää aina vähintään 30.
* Velhon oppilas voi hallita vain viestinviejää, kyyhkyä ja tiedustelijaa. Sen mana ei ylitä 50:tä, eikä oppilasta voi kouluttaa missään rakennuksessa.
* Oppilas saapuu scoutin rinnalla, ja sen turva päättyy perillä tai pelaajan omaan käskyyn.
* Oppilaan ylennys maksaa 80 kultaa ja 40 puuta, ja tuloksena on tavallinen velho.
* Jääsillalla ei pääse saarelta toiselle.
* Sama asetelma ja samat käskyt tuottavat saman ottelun, ja nopeus pysyy `tests/speed.test.ts`:n rajoissa.

## 10. Tekoäly *(ehdotus, paitsi velhon oppilas)*

| Taito | Helppo | Tavallinen | Vaikea |
|---|---|---|---|
| Kilpimies ja kentauri | Joskus | Kyllä | Vastaa nähtyihin joukkoihin |
| Ruutikärry | Ei | Muureja vastaan | Myös ansana |
| Miinalaiva | Ei | Oman telakan suojaksi | Salmiin, ja raivaa vihollisen miinoja |
| Viestikyyhky | Ei | Kiireisiin käskyihin | Kyllä, mutta välttää nähtyjä jousimiehiä |
| Griippiratsastaja | Ei | Työläisten kimppuun | Myös viestinviejien ja kyyhkyjen kimppuun |
| Säävelho ja manaaja | Ei | Peruskyvyt | Kaikki kyvyt |
| Velhon automaattitila | Ei | Parannus | Parannus ja hallinta |
| Velhon oppilas (kaikki saavat yhden) | Ei käytä | Käyttää | Käyttää |

Tasapainon tavoite on sama kuin ennen: kumpikin faction voittaa 40–60 % tekoälyotteluista.

Mitattu 20.12.2026 (Brute–Noble–tasan, suluissa Bruten osuus ratkenneista). Kaikki tasot ovat tavoitteessa, joten yhtään lukua ei muutettu. Vertailu vanhaan tekoälyyn on tiedostossa `docs/VAIHE6.md`.

| Kartta | Helppo | Tavallinen | Vaikea |
|---|---|---|---|
| Classic (24 ottelua tasoa kohti) | 13–11–0 (54 %) | 11–9–4 (55 %) | 10–11–3 (48 %) |
| Saaristo, iso kartta (24, 48 ja 96 ottelua) | 5–5–14 (50 %) | 9–13–26 (41 %) | 27–32–37 (46 %) |

## 11. Vaiheet *(ehdotus)*

1. **Velhon automaattiloitsut ja velhon oppilas:** molemmat rakentuvat nykyisen hallintaloitsun päälle, joten ne ovat pienin erillinen muutos.
2. **Kilpimies, kentauri ja ruutikärry:** lähimpänä nykyisiä sääntöjä.
3. **Viestikyyhky, griippiratsastaja ja miinalaiva:** uudet säännöt käskyihin, laskeutumiseen ja miinoihin.
4. **Säävelho ja manaaja:** eniten työtä ja suurin vaikutus tasapainoon.
5. **Viimeistely:** tekoälyn kaikki tasot, tasapainon mittaus, äänet ja selaintestaus.

## 12. Vahvistukset 19.12.2026

* **Automaattihallinta** kaappaa myös tiedustelijat.
* **Ruutikärry** on vain Brutella.
* **Viestikyyhkyn** voi tehdä vasta fortressista alkaen.
* **Velhon oppilas** lisättiin: parakista heti, vain hallinta viestintuojiin, 50 manaa, 6 ruudun kantama, 40 sekunnin hallinta, enintään 3, aseeton, ei automaattitilaa, ylennys velhoksi sanctumissa.

**20.12.2026:** oppilas aloittaa 40 manalla, sillä on 50 hp, koulutus kestää 20 s ja ylennys 15 s sanctumin sisällä turvassa. Helppo tekoäly ei käytä oppilaita, tavallinen käyttää yhtä ja vaikea 1–3:a.

**20.12.2026, myöhemmin:** oppilaan koulutus poistettiin. Jokainen saa yhden oppilaan, joka tulee alun scoutin mukana. Ratsumies ja kentauri siirtyivät barracksista uuteen **stableen**, ja niiden koulutusaika lyheni 22 sekunnista 18 sekuntiin. Nämä korvaavat yllä olevat oppilaan hinnan, koulutusajan ja enimmäismäärän.

## 13. Toteutuksessa tehdyt valinnat

Suunnitelma ei ottanut näihin kantaa.

* **Viestikyyhky:** etsii siirtynyttä joukkoa noin 15 ruudun säteeltä. Paluu kertoo vain, menikö käsky perille. Kyyhky, jolla ei ole enää kotia, katoaa vietyään viimeisen käskynsä.
* **Luurangot:** seuraavat manaajaa, eikä niitä voi käskeä erikseen. Ne hajoavat, jos manaaja kuolee tai joutuu hallintaan. Kuninkaasta ja kyyhkystä ei jää ruumista, ja griipistä nousee tavallinen luuranko. Ruumiin räjäytys ei vahingoita manaajaa itseään.
* **Jääsilta:** keskittyy osoitettuun kohtaan. Joukot eivät kierrä loitsittua mutaa eivätkä halkeilevaa jäätä.
* **Sumu:** puolittaa sisällä olevien näön, ja sisällä olevan näkee vain 3 ruudun päästä. Salama osuu vain joukkoihin.
* **Miinalaiva:** raivaa vihollisen miinat itsestään, myös laskiessaan omiaan. Räjähtänyt tai raivattu oma miina poistuu omistajan kartalta vasta, kun hän näkee sen paikan *(päätetty 20.12.2026)*. Siihen asti se lasketaan mukaan 12 miinan rajaan, jottei raja paljasta räjähdystä.
* **Ruutikärry:** valepuu näkyy vain valossa eikä piirry mustekartalle, joten tarkkaavainen vihollinen voi arvata ansan *(päätetty 20.12.2026)*. Osoitin ei erota sitä oikeasta puusta, ja siihen osuu vain Hyökkää-käskyllä. Ansan kytkeminen pysäyttää seuraavan tai partioivan kärryn, koska naamio tulee vain paikallaan olevalle.
* **Kilpimies:** kilpi ei suojaa kantajaansa.
* **Oppilas:** aloitettua ylennystä ei voi perua.
* **Automaattiparannus:** näkymätön velho ei paranna automaattisesti, jottei se paljastuisi.
* **Tekoäly:** ei vie ruutikärryjä eikä velhoja meren yli, ja käyttää enintään yhtä miinalaivaa.
