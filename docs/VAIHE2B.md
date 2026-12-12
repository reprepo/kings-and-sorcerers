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
| Jousimies | 70 | 8–12 | 0 | 1.5 | 5.5 | 2.3 | 8 | Osuu lentäviin |
| Ratsuväki | 170 | 14–19 | 2 | 1.3 | 1.2 | 3.9 | 8 | 1,5× vahinko aseettomiin ja jousimiehiin |
| Katapultti | 130 | 40–55 | 0 | 4.5 | 8.5 | 1.3 | 8 | Räjähdys (säde 1,3), 3× rakennuksiin, ei osu ilmaan, ei ammu alle 2,5 ruudun päähän |
| Minikomentaja | 260 | 14–18 | 4 | 1.4 | 1.2 | 2.3 | 8 | Käskyalue 8 ruutua |
| Jätti (Brute) | 650 | 34–46 | 4 | 2.2 | 1.6 | 1.6 | 7 | Lyö kaikkia 1,6 ruudun säteellä kohteesta, 2,5× rakennuksiin |
| Flying wagon (Brute) | 900 | 70–90 | 3 | 2.8 | 3.5 | 1.2 | 9 | Lentää kaiken yli, pommi (säde 1,8), osuu vain maahan. Siihen osuvat vain jousimiehet ja archer towerit |
| Vakooja (Noble) | 60 | – | 0 | – | – | 2.4 | 8 | Katso alta |
| M.O.L.E (Noble) | 420 | 22–30 | 3 | 1.6 | 1.3 | 2.0 | 7 | Katso alta |

Factionin kertoimet eivät koske omia erikoisyksiköitä.

**Vakooja** näyttää vihollisen silmin omalta joukolta, joten vihollinen ei hyökkää sen kimppuun. Se piirtää karttaa kuten scout ja tuo piirroksen kotiin. Vihollisen kuningas ja tornit huomaavat sen 3 ruudun päästä, ja silloin se on 8 sekuntia tavallinen vihollinen kaikille. *(oletus)*

**M.O.L.E** voi kaivautua maan alle ja nousta pintaan (painike paneelissa, vaihto kestää 1 s).
- Maan alla se kulkee joukkojen, rakennusten ja muurien ali, mutta ei veden eikä vuorten. Nopeus on 1,5. *(oletus)*
- Maan alla siihen osuvat vain räjähdykset: cannon tower, katapultti ja flying wagonin pommi.
- Siitä jää kohouma (trail), joka näkyy 20 sekuntia. Jos kohouma on näkökentässä, myös vihollinen huomaa sen.
- Hyökkäyskäskyllä se kulkee maan alla kohteen luo ja nousee pintaan sen alta. Nousu tekee 60 räjähdysvahinkoa 1,5 ruudun säteellä vihollisiin. Pinnalla se taistelee tavallisesti.

## Minikomentajat

- Koulutetaan päärakennuksessa. Niitä saa olla yksi jokaista valmista päärakennusta kohti. Jos päärakennus tuhoutuu, ylimääräinen minikomentaja säilyy, mutta uutta ei saa.
- Minikomentaja toimii kuin kuningas: hän näkyy aina, valaisee ympäristönsä, ja joukot 8 ruudun sisällä ovat yhteydessä. Lähetti lähtee lähimmän komentajan luota ja palaa lähimmän luo.
- Hän ei osaa rakentaa. *(oletus)* Hänen kuolemansa ei lopeta ottelua.

## Rakennukset

- **Lumber mill:** puun voi tuoda myös sinne.
- **Blacksmith:** kehittää aseita ja haarniskoja kolme tasoa. Aseet: +10 % vahinkoa tasolta, haarniskat: +1,5 panssaria tasolta. Koskee kaikkia omia taistelujoukkoja, myös kaukaisia. *(oletus)*
- **Workshop:** katapultit, flying wagon ja M.O.L.E. *(Rakennus on Clauden lisäys. oletus)*
- **Scout tower:** näkee 14 ruudun päähän.
- **Archer tower:** ampuu 9–13 vahinkoa 1,2 s välein, kantama 7, osuu myös ilmaan.
- **Cannon tower:** archer towerin päivitys. 30–40 vahinkoa 2,6 s välein, kantama 7, räjähdys (säde 1,2), 1,75× miekkamiehiin ja piirityskoneisiin, osuu maan alle mutta ei ilmaan. Torni ei ammu päivityksen aikana.
- **Muuri ja portti:** muuri estää kaikkien kulun, portista pääsevät vain omat. Muuria voi vetää hiirellä monta ruutua kerralla. Portti on Clauden lisäys. *(oletus)*
- Edellytykset ovat tiedostossa `data.ts` (`requires`).
- Muurit ja portit eivät valaise.
- Torni valitsee kohteensa kuten fire at will -joukko. Se ei tarvitse käskyjä.

## Vihollinen

- Vihollisella on nyt oikea tukikohta: päärakennus, parakit, muutama maatila, torneja ja vähän muuria portteineen. Rakennukset voi tuhota. Ne piirtyvät kartalle scoutin mukana eivätkä haalistu.
- Vihollisen kuningas on linnansa luona. Voitto tulee yhä vain hänen kuolemastaan.
- Hyökkäyksiin tulee uusia joukkoja ajan myötä: keihäsmiehiä 8 minuutista, ratsuväkeä 11 minuutista, katapultti 14 minuutista ja factionin erikoisyksikkö 18 minuutista alkaen.
- Jos pelaajan parakit on tuhottu tai kaikki tiet on muurattu, hyökkääjät murtavat lähimmän esteen.
- Jos vihollisen parakit tuhotaan, hyökkäykset pienenevät puoleen. *(oletus)*

## Kohteiden valinta

Ase osuu vain niihin, joihin se voi: maa, ilma tai maan alla. Joukko ei valitse kohdetta, johon se ei voi osua. Katapultti ja jätti valitsevat ensin rakennuksen, jos hyökkäyskäskyssä on rakennus kohteena.
