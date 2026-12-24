# Vaihe 2, osa 2: factionit, uudet joukot, tornit ja muurit

Tämä jatkaa tiedostoja `VAIHE1.md` ja `VAIHE2.md`. Jos säännöt ovat ristiriidassa, uusin voittaa.
Kohdat merkinnällä *(oletus)* ovat Clauden valintoja. Kaikki luvut ovat oletuksia, ja hinnat ovat tiedostossa `src/sim/data.ts`.

## Factionit

- Ennen ottelua valitaan **Brute** tai **Noble**. Vihollinen on aina toinen. *(oletus)*
- Taistelujoukkojen hp, vahinko, hinta ja koulutusaika kerrotaan factionin kertoimilla (`FACTIONS`). Työläinen, scout, lähetti ja kuningas ovat samat molemmilla.
- Joukot näyttävät eri puolilla erilaisilta.
- Kummallakin on kaksi omaa yksikköä.

## Joukot

| Yksikkö | HP | Vahinko | Panssari | Lyöntiväli s | Kantama | Nopeus | Näkö | Erityistä |
|---|---|---|---|---|---|---|---|---|
| Miekkamies | 120 | 10–14 | 3 | 1.3 | 1.1 | 2.2 | 7 | |
| Keihäsmies | 85 | 7–10 | 1 | 1.4 | 1.6 | 2.2 | 7 | 2,5× vahinko ratsuväkeen |
| Jousimies | 70 | 10–14 | 0 | 1.5 | 5.5 | 2.3 | 8 | Osuu lentäviin, 1,4× vahinko keihäsmiehiin |
| Ratsuväki | 170 | 14–19 | 2 | 1.3 | 1.2 | 3.9 | 8 | 1,5× vahinko jousimiehiin ja aseettomiin, myös vakoojaan |
| Katapultti | 130 | 40–55 | 0 | 4.5 | 8.5 | 1.3 | 8 | Räjähdys (säde 1,25), osuu myös maan alle, 3× rakennuksiin, ei osu ilmaan, ei ammu alle 2,5 ruudun päähän |
| Minikomentaja | 260 | 14–18 | 4 | 1.4 | 1.2 | 2.3 | 8 | Käskyalue 8 ruutua |
| Jätti (Brute) | 550 | 29–40 | 2 | 2.2 | 1.6 | 1.6 | 7 | Lyö kaikkia 1,6 ruudun säteellä kohteesta: muut kuin kohde saavat 35 % vahingosta. 2,5× rakennuksiin |
| Flying wagon (Brute) | 450 | 45–60 | 0 | 2.8 | 3.5 | 1.2 | 9 | Lentää kaiken yli, pommi (säde 1,25), osuu maahan ja maan alle. Siihen osuvat vain jousimiehet ja archer towerit |
| Vakooja (Noble) | 60 | 3–5 | 0 | 1.5 | 1.1 | 2.4 | 8 | Katso alta |
| M.O.L.E (Noble) | 420 | 25–34 | 3 | 1.6 | 1.3 | 2.0 | 7 | Katso alta |

Factionin kertoimet eivät koske omia erikoisyksiköitä.

| Faction | HP | Vahinko | Hinta | Koulutusaika |
|---|---|---|---|---|
| Brute | 1,13 | 1,08 | 0,935 | 0,8625 |
| Noble | 1,027 | 1,029 | 0,85 | 0,75 |

Bruten joukoilla on 10 % enemmän HP:ta ja 5 % enemmän vahinkoa kuin Noblen joukoilla, ja ne maksavat 10 % enemmän ja koulutus kestää 15 % kauemmin (19.12.2026, ks. `docs/VAIHE6.md`, Faction-tasapaino (19.12.2026)). Hinnat pyöristetään viiteen, joten yksittäisen joukon hintaero on 8–13 %.

Perushinnat (kulta / puu / ruoka, ennen kerrointa): miekkamies 95/0/2, keihäsmies 50/20/1, jousimies 60/30/2, ratsuväki 115/20/3, katapultti 160/140/4, minikomentaja 250/50/4. Omat yksiköt valmiine hintoineen: jätti 380/100/6, flying wagon 350/250/6, vakooja 100/0/1, M.O.L.E 260/160/5.

**Vakooja** näyttää vihollisen silmin omalta joukolta, joten vihollinen ei hyökkää sen kimppuun. Se piirtää karttaa kuten scout ja tuo piirroksen kotiin. Vihollisen kuningas ja tornit huomaavat sen 3 ruudun päästä, ja silloin se on 8 sekuntia tavallinen vihollinen kaikille. *(oletus)* Se lyö tikarilla vain hyökkäyskäskystä, ja jokainen isku paljastaa sen samoin 8 sekunniksi, myös yöllä.

**M.O.L.E** voi kaivautua maan alle ja nousta pintaan (painike paneelissa, vaihto kestää 1 s).
- Maan alla se kulkee joukkojen, rakennusten ja muurien ali, mutta ei veden eikä vuorten. Nopeus on 1,5. *(oletus)*
- Maan alla siihen osuvat vain räjähdykset: cannon tower, katapultti ja flying wagonin pommi.
- Siitä jää kohouma (trail), joka näkyy 20 sekuntia. Jos kohouma on näkökentässä, myös vihollinen huomaa sen.
- Hyökkäyskäskyllä se kulkee maan alla kohteen luo ja nousee pintaan sen alta. Nousu tekee 60 räjähdysvahinkoa 1,5 ruudun säteellä vihollisiin. Pinnalla se taistelee tavallisesti.

## Lentävät ammukset

Katapultin kivi, cannon towerin kuula, flying wagonin pommi ja sorcererin tulipallo ovat maailmassa omina olioinaan (`src/sim/shots.ts`). Nuolet osuvat heti.

- Vahinko tulee vasta, kun ammus osuu. Räjähdys satuttaa kaikkia säteellään (1,25 ruutua), myös omia. Täysi vahinko tulee vain osumaruutuun tai rakennukseen, johon ammus osui. Muualla säteen sisällä vahinko on 50 %.
- Ammus räjähtää **ensimmäiseen viholliseen** (maassa oleva joukko tai rakennus), joka on sen tiellä. Omien, liittolaisten, lentävien ja maan alla olevien ohi se lentää.
- **Oma muuri tai portti** pysäyttää ammuksen vain, jos se on lentänyt vähintään 4 ruutua ja on enintään 0,5 ruudun korkeudella. Muurin lähellä oleva torni ampuu siis sen yli. *(luvut ovat oletuksia)*
- Katapultin kivi lentää alle 2,5 ruudun päässä olevien yli, ja pommi osuu matkalla olevaan vasta pudottuaan 1,2 ruudun korkeudelle. *(oletus)*
- Ampuja **ennakoi** kohteen liikkeen: suoraan kävelevä saa osuman, mutta suuntaa vaihtamalla voi väistää.
- Nopeudet: kivi 10, kuula 19 ja tulipallo 20 ruutua sekunnissa. Pommi putoaa 0,5 s.
- Ammus näkyy aina, kun se on valossa, vaikka se olisi ammuttu pimeästä. Ampujan paikkaa peli ei silloin kerro.

## Minikomentajat

- Koulutetaan päärakennuksessa. Niitä saa olla yksi jokaista valmista päärakennusta kohti. Jos päärakennus tuhoutuu, ylimääräinen minikomentaja säilyy, mutta uutta ei saa.
- Minikomentaja toimii kuin kuningas: hän näkyy aina, valaisee ympäristönsä, ja joukot 8 ruudun sisällä ovat yhteydessä. Lähetti lähtee lähimmän komentajan luota ja palaa lähimmän luo.
- Hän ei osaa rakentaa. *(oletus)* Hänen kuolemansa ei lopeta ottelua.

## Rakennukset

- **Lumber mill:** puun voi tuoda myös sinne. Se kehittää jousimiesten, kentaurien ja luurankojousimiesten jousia ja nuolia.
- **Blacksmith:** kehittää aseita, haarniskoja ja katapultteja. Aseet ja haarniskat koskevat kaikkia omia taistelujoukkoja, myös kaukaisia. *(oletus)*
- **Tasoittain kehitettävät:** jokaisessa on kolme tasoa. Taso 2 vaatii fortressin ja taso 3 castlen. Vahinkolisät lasketaan yhteen: nuolet ja katapultit tulevat aseiden tasojen lisäksi. Jouset ja nuolet eivät paranna archer toweria. Luurankojousimies käyttää nostajansa jousia ja nuolia, ei kaatuneen (`UUDET_JOUKOT.md`, Manaaja). *(päätetty 23.12.2026)*

  | Kehitys (näppäin) | Missä | Vaikutus tasolta | Kulta / puu tasoilla 1, 2 ja 3 | Aika s |
  |---|---|---|---|---|
  | Aseet (W) | Blacksmith | +10 % vahinkoa | 120 / 60, 220 / 120, 350 / 200 | 40, 55, 70 |
  | Haarniskat (A) | Blacksmith | +1,5 panssaria | 120 / 60, 220 / 120, 350 / 200 | 40, 55, 70 |
  | Katapultit (C) | Blacksmith | +15 % vahinkoa katapultille | 120 / 100, 200 / 160, 320 / 240 | 40, 55, 70 |
  | Jouset (B) | Lumber mill | +0,5 ruutua kantamaa jousimiehelle, kentaurille ja luurankojousimiehelle | 80 / 80, 140 / 140, 220 / 220 | 35, 50, 65 |
  | Nuolet (A) | Lumber mill | +10 % vahinkoa jousimiehelle, kentaurille ja luurankojousimiehelle | 80 / 60, 150 / 110, 240 / 170 | 35, 50, 65 |

- **Stable (talli):** ratsuväki ja kentaurit. Vaatii fortressin ja blacksmithin. 200 kultaa, 150 puuta, 50 s.
- **Kehitykset näkyvät ulospäin:** sepän, lumber millin ja viisaiden tornin valmiit kehitykset näkyvät esineinä valmiin rakennuksen pihalla, sepän ja lumber millin myös tasoittain. Vihollinen näkee ne vain, kun rakennus on juuri nyt hänen näkökentässään. Kartalle jäänyt merkintä ei kerro niitä.
- **Rakennukset elävät:** valmiissa rakennuksissa liehuu lippuja ja palaa tulia, ja osa niistä liikkuu. Lumber millissä pyörii pyörösaha kummallakin puolella, ja Bruten terä on karkeampi. Liike piirretään vain, kun kuvaa on lähennetty tarpeeksi.
- **Tekoäly** ostaa kehitykset armeijansa mukaan. Aseet ja haarniskat vuorottelevat armeijan koon mukaan. Nuolet se kehittää, kun ampujia on tarpeeksi, ja jouset vasta nuolien jälkeen ylimääräisellä kullalla. Katapultit se kehittää, kun katapultteja on tarpeeksi ja aseiden taso on edellä. Helppo kehittää enintään tasolle 1, tavallinen tasolle 2 ja vaikea tasolle 3. (`src/ai/training.ts`, `trainSpecial`; mittaukset: `docs/VAIHE6.md`)
- **The tower of knowledge (viisaiden torni):** kehitykset, jotka avaavat joukkoja. Vaatii fortressin ja blacksmithin. 150 kultaa, 150 puuta, 45 s, 2×2, 700 hp. Kukin kehitys tehdään kerran, poistuu sitten tornin valikosta ja säilyy, vaikka torni tuhoutuisi. *(päätetty 20.12.2026)*

  | Kehitys | Kulta / puu | Aika | Avaa |
  |---|---|---|---|
  | Räjähteet (Explosives) | 200 / 120 | 45 s | Pommittaja, lentävä vaunu (Brute), ruutikärry (Brute), tulilaiva (Brute, Saaristo), miinalaiva (Saaristo) |
  | Petojen kesytys (Beast taming) | 180 / 100 | 45 s | Kentauri, griippiratsastaja (Noble), jätti (Brute) |
  | Kielletyt taiat (Forbidden magic) | 200 / 100 | 45 s | Säävelho (Noble), manaaja (Brute) |
  | Raskaat laivat (Heavy ships) | 250 / 150 | 55 s | Taistelulaiva, lippulaiva. Vain Saaristossa |
  | Sukellustekniikka (Diving) | 150 / 80 | 35 s | Sukellusvene. Vain Noblella Saaristossa |

  Joukot tehdään samoissa rakennuksissa kuin ennenkin. Perusteissa tornia ei ole. Erikoisjoukot-tutoriaali opettaa tornin omassa vaiheessaan, ja Saaristossa pelaaja rakentaa sen erikoislaivaa varten.
- **Workshop:** katapultit, flying wagon ja M.O.L.E. *(Rakennus on Clauden lisäys. oletus)*
- **Scout tower:** näkee 14 ruudun päähän.
- **Archer tower:** ampuu 9–13 vahinkoa 1,2 s välein, kantama 7, osuu myös ilmaan.
- **Cannon tower:** archer towerin päivitys. 30–40 vahinkoa 2,6 s välein, kantama 7, räjähdys (säde 1,25), 1,75× miekkamiehiin ja piirityskoneisiin, osuu maan alle mutta ei ilmaan. Torni ei ammu päivityksen aikana.
- **Muuri ja portti:** muuri estää kaikkien kulun, portista pääsevät vain omat. Muuria voi vetää hiirellä monta ruutua kerralla. Portti on Clauden lisäys. *(oletus)* Portin voi tehdä myös kesken rakennettavaan muuriin: se korvaa palan, jota valitut työläiset eivät ole vielä rakentaneet.
- Edellytykset ovat tiedostossa `data.ts` (`requires`).
- Muurit ja portit eivät valaise.
- Torni valitsee kohteensa kuten fire at will -joukko. Se ei tarvitse käskyjä.

## Vihollinen

- Vihollisella on nyt oikea tukikohta: päärakennus, parakit, muutama maatila, torneja ja vähän muuria portteineen. Rakennukset voi tuhota. Ne piirtyvät kartalle scoutin mukana eivätkä haalistu.
- Vihollisen kuningas on linnansa luona. Voitto tulee yhä vain hänen kuolemastaan.
- Vihollisen joukkojen määrä riippuu factionista, jotta vastus on yhtä kova: vartioita on Brutella 0,55- ja Noblella 0,68-kertaisesti, ja hyökkäysryhmän koko on 0,7- tai 1,1-kertainen (vähintään 2). *(oletus)*
- Hyökkäyksiin tulee uusia joukkoja ajan myötä: keihäsmiehiä 8 minuutista, ratsuväkeä 11 minuutista, katapultti 14 minuutista ja factionin erikoisyksikkö 18 minuutista alkaen.
- Jos pelaajan parakit on tuhottu tai kaikki tiet on muurattu, hyökkääjät murtavat lähimmän esteen.
- Jos vihollisen parakit tuhotaan, hyökkäykset pienenevät puoleen. *(oletus)*

## Puu

Puun hakkaaminen kestää 4 s (ennen 8 s), ja metsäruudussa on 200 puuta (ennen 100). Aiemmin kultaa kertyi tuhansia, kun puu oli koko ajan lopussa. *(oletus)*

## Tasapaino

Testipelaaja (`tests/bot.ts`) pelaa järkevän mutta yksinkertaisen ottelun. 180 ottelulla factionia kohti se voitti Brutella 95 % ja Noblella 97 % otteluista. Voiton mediaani oli noin 16 minuuttia, ja useimmat voitot tulivat 12–20 minuutissa.

## Kohteiden valinta

Ase osuu vain niihin, joihin se voi: maa, ilma tai maan alla. Joukko ei valitse kohdetta, johon se ei voi osua. Katapultti ja jätti valitsevat ensin rakennuksen, jos hyökkäyskäskyssä on rakennus kohteena.
