// Kuningas, työläinen, tiedustelija ja lähetti: omat Brute- ja Noble-mallit. Vain art.ts käyttää näitä.
import type { Faction } from '../sim/types';
import { body, haloed, head, horse, tool, type Tool, type UnitLook } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { arm, beard, fur, hand, horn, kit, rod, type Kit } from './troops';

// ---- Kuningas (commander) ---- (laatikko 176 x 204, jalat 86, 186, dy 46)

function commander(p: Pen, k: Kit): void {
  if (k.brute) {
    // Heimolippu satulan takana: erottaa päällikön ratsun heti tavallisesta villisiasta
    rod(p, k, [44, 72], [25, -16], 3.8);
    p.shape([[26, -12], [9, -9], [4, 11], [9, 29], [16, 22], [22, 31], [32, 23]], k.main, 3, k.ink, 0.2);
    p.line([[11, -5], [27, -7]], 2.6, k.gold);
    p.oval(17, 6, 5.4, 5, k.horn, 2); p.oval(15, 5, 1.3, 1.7, k.ink); p.oval(19, 5, 1.3, 1.7, k.ink);
    horn(p, k, 22, -16, -1, 0.55); horn(p, k, 28, -16, 1, 0.55);

    // Massiivinen panssaroitu sotasika (jalat y ≈ 146)
    const leg = (x: number, d: number, lift = 0): void => {
      p.line([[x, 110], [x + d, 129 - lift], [x + d * 1.6, 146 - lift]], 17, k.ink);
      p.line([[x, 110], [x + d, 129 - lift], [x + d * 1.6, 143 - lift]], 10.5, k.furDark);
      p.oval(x + d * 1.6 + 1, 146 - lift, 7.5, 5, k.ink);
      p.line([[x + d * 0.7 - 5, 134 - lift], [x + d * 0.7 + 5, 132 - lift]], 3.6, k.steel);
    };
    p.line([[18, 92], [7, 84], [11, 72], [4, 65]], 7.5, k.ink); p.line([[18, 92], [8, 84], [11, 73]], 3.2, k.fur);
    leg(36, -9); leg(55, -6, 3); leg(110, 8, 5); leg(94, 5);
    p.within([[14, 96], [20, 74], [42, 62], [74, 58], [104, 48], [128, 52], [146, 68], [160, 84], [167, 94], [165, 108], [148, 113], [132, 119], [112, 128], [68, 130], [32, 125], [16, 112]], k.fur, 4, () => {
      p.oval(70, 129, 64, 18, k.furDark);
      for (let i = 0; i < 14; i++) { const X = 24 + i * 8; p.line([[X, 90 + (i % 3) * 8], [X + 4, 101 + (i % 3) * 8]], 2.4, k.furDark); }
    }, 0.7, k.ink);
    // Tuuhea piikikäs selkäharja
    p.shape([[78, 60], [83, 42], [91, 51], [98, 36], [105, 47], [114, 34], [119, 48], [129, 41], [130, 58], [110, 64]], k.furDark, 3, k.ink, 0.1);
    // Rautainen olkapanssari ja kultaniitit
    p.within([[96, 64], [122, 60], [136, 80], [126, 106], [102, 106], [92, 86]], k.steel, 3, () => {
      p.line([[100, 68], [104, 102]], 3.5, k.shine);
      p.line([[94, 101], [128, 101]], 4, k.gold);
    }, 0.25, k.ink);
    for (const [rx, ry] of [[104, 72], [116, 70], [124, 84], [114, 96]] as Pt[]) p.oval(rx, ry, 2, 2, k.gold, 1.2);
    // Pään sotakypärä, otsasarvi, tuima silmä, kärsä ja valtavat rengastetut syöksyhampaat
    p.shape([[122, 54], [136, 56], [154, 72], [161, 87], [151, 91], [137, 81], [123, 73]], k.steel, 2.8, k.ink, 0.2);
    p.line([[128, 60], [148, 76]], 3.4, k.gold);
    p.shape([[134, 58], [142, 49], [151, 41], [149, 53], [142, 62]], k.horn, 2.6, k.ink, 0.4); // otsapiikki
    p.oval(143, 80, 3.2, 3.6, k.ink); p.line([[135, 73], [147, 76]], 3.2, k.ink);
    p.oval(166, 100, 6.5, 9, k.leather, 3, k.ink, -0.2); p.oval(166, 97, 1.6, 2.2, k.ink); p.oval(166, 103, 1.6, 2.2, k.ink);
    p.shape([[144, 108], [154, 92], [168, 74], [163, 94], [154, 110]], k.horn, 3, k.ink, 0.45);
    p.line([[152, 95], [162, 97]], 3.4, k.gold); // kultarengas syöksyhampaassa
    p.shape([[133, 112], [141, 98], [152, 84], [149, 100], [142, 114]], k.horn, 2.8, k.ink, 0.45);
    // Joukkueen sotahuopa ja nahkavaljaat
    p.within([[42, 66], [96, 58], [102, 100], [90, 110], [78, 100], [66, 112], [54, 101], [42, 108]], k.main, 3.4, () => {
      p.line([[42, 96], [70, 91], [102, 89]], 5.5, k.gold);
      p.line([[42, 85], [70, 81], [102, 79]], 3.2, k.dark);
    }, 0.15, k.ink);
    p.line([[44, 70], [96, 62]], 4.5, k.leather);

    // Brute-sotapäällikkö selässä: karvaviitta, kaksiteräinen sotakirves, lettiparta ja sarvikruunu
    p.save(0.95, 16, -28, () => {
      // Repaleinen karvaviitta
      p.shape([[48, 56], [24, 78], [12, 108], [26, 114], [40, 106], [56, 112], [74, 102], [78, 60]], k.dark, 3.4, k.ink, 0.3);
      p.line([[16, 105], [36, 109], [56, 107]], 6, k.fur);
      // Kaksiteräinen sotakirves koholla
      rod(p, k, [84, 98], [105, -2], 4.8);
      p.shape([[102, -2], [106, -13], [109, -1]], k.gold, 2.2, k.ink, 0.1);
      p.shape([[102, 6], [85, -1], [77, 18], [85, 38], [100, 30], [116, 39], [128, 18], [119, -2]], k.steel, 3.2, k.ink, 0.25);
      p.line([[83, 6], [80, 18], [85, 31]], 2.2, k.shine);
      p.line([[121, 5], [124, 18], [118, 32]], 2.2, k.shine);
      p.oval(102, 18, 4.5, 4.5, k.gold, 2);
      // Ratsastusjalka, vartalo, ristivyö ja turkishartiat
      p.line([[59, 94], [74, 109], [72, 126]], 13.5, k.ink); p.line([[59, 94], [74, 109], [72, 124]], 8, k.dark); p.oval(76, 127, 9.5, 5.5, k.mane, 2.8);
      p.shape([[44, 58], [38, 98], [60, 104], [80, 96], [76, 58]], k.main, 3.6, k.ink, 0.35);
      p.line([[45, 64], [76, 92]], 7, k.ink); p.line([[45, 64], [76, 92]], 3.8, k.leather);
      p.oval(62, 86, 6, 5.5, k.gold, 2.2);
      fur(p, k, 60, 64, 26, 14);
      // Käsi kirveen varrella
      arm(p, k, [[72, 68], [84, 75], [91, 70]], 11.5, k.skin);
      hand(p, k, 92, 69, 6.2);
      // Pää, tuimat kulmat, lettiparta ja sarvikruunu
      head(p, k, 62, 40, 1.15);
      p.line([[59, 35], [68, 37], [79, 34]], 3.2, k.ink);
      beard(p, k, 69, 50, 1.2);
      horn(p, k, 44, 22, -1, 1); horn(p, k, 80, 22, 1, 1);
      p.shape([[54, 18], [52, 4], [62, 0], [72, 5], [69, 18]], k.main, 3, k.ink, 0.45);
      p.shape([[42, 31], [41, 17], [53, 21], [62, 10], [71, 21], [83, 17], [83, 31], [62, 34]], k.gold, 3.2, k.ink, 0.08);
      p.line([[43, 27], [62, 30], [82, 27]], 4.2, k.steel);
      for (const gx of [48, 62, 76]) p.oval(gx, 28, 2.1, 2.1, k.ink);
      p.oval(62, 17, 3.6, 3.6, k.look === 'live' ? '#d24a38' : k.main, 2);
    });
    return;
  }

  // Noble: uljas kuninkaallinen sotahevonen, loimi, liehuva viitta, valtikkamiekka ja jalokivikruunu
  p.save(1.3, -2, -6, () => {
    horse(p, k);
    // Kuninkaallinen juhlakangas kultareunoin ja vaakunatähdin
    p.within([[20, 79], [34, 69], [58, 72], [84, 66], [96, 72], [102, 88], [97, 102], [86, 100], [76, 109], [64, 101], [52, 110], [40, 101], [29, 108], [21, 97]], k.main, 3.2, () => {
      for (const x of [36, 56, 78]) p.line([[x, 71], [x - 3, 106]], 2, k.dark);
      p.shape([[42, 78], [47, 86], [42, 94], [37, 86]], k.gold, 1.4, k.ink, 0);
      p.line([[19, 93], [29, 102], [40, 95], [52, 104], [64, 95], [76, 103], [86, 94], [97, 97], [103, 86]], 3.8, k.gold);
      p.line([[21, 90], [29, 98], [40, 91], [52, 100], [64, 91], [76, 99], [86, 90], [96, 93]], 1.6, k.plume);
    }, 0.25, k.ink);
    // Kultainen satula, otsapanssari, sulkatöyhtö ja ohjat
    p.shape([[46, 66], [52, 74], [68, 74], [74, 65], [70, 78], [49, 78]], k.gold, 2.2, k.ink, 0.2);
    p.shape([[92, 46], [101, 33], [111, 39], [122, 55], [115, 57], [104, 48], [98, 56]], k.steel, 2.4, k.ink, 0.3);
    p.line([[102, 36], [114, 51]], 2.6, k.gold); p.oval(110, 47, 1.9, 2.3, k.ink);
    p.shape([[101, 31], [98, 15], [84, 7], [89, 22], [95, 29]], k.main, 2.2, k.ink, 0.6);
    p.shape([[100, 29], [95, 19], [89, 14], [93, 25]], k.gold, 1.4, k.ink, 0.5);
    p.line([[107, 56], [92, 62], [72, 60]], 2.4, k.gold);

    // Liehuva kuninkaallinen viitta kärppäreunuksella
    p.shape([[48, 42], [32, 53], [13, 68], [7, 86], [22, 92], [38, 86], [52, 82], [58, 58]], k.dark, 3.2, k.ink, 0.5);
    p.line([[10, 84], [24, 89], [40, 84], [52, 80]], 4.6, k.plume);
    p.line([[8, 86], [23, 91], [40, 86], [53, 82]], 1.8, k.ink);

    // Kuningas satulassa: jalka, tunika, kultakaulus ja kohotettu valtikkamiekka
    p.line([[59, 75], [68, 88], [65, 102]], 10.5, k.ink); p.line([[59, 75], [68, 88], [65, 100]], 6, k.steel); p.oval(68, 103, 7, 4, k.gold, 2.2);
    p.shape([[46, 40], [41, 76], [60, 81], [75, 74], [71, 40]], k.main, 3.2, k.ink, 0.4);
    p.line([[59, 44], [59, 77]], 4, k.gold);
    p.shape([[41, 46], [50, 38], [70, 38], [78, 46], [60, 56]], k.gold, 2.6, k.ink, 0.35);
    // Valtikkamiekka koholla
    p.shape([[82, 37], [93, -8], [100, -20], [101, -6], [89, 39]], k.steel, 2.8, k.ink, 0.05);
    p.line([[86, 33], [96, -8]], 1.8, k.shine);
    p.line([[75, 36], [96, 42]], 6.2, k.ink); p.line([[76, 36], [95, 42]], 3, k.gold);
    p.line([[80, 54], [85, 40]], 5.5, k.ink); p.line([[80, 54], [85, 40]], 2.6, k.dark);
    p.oval(80, 56, 4.2, 4.2, k.gold, 2.2);
    arm(p, k, [[66, 48], [75, 53], [83, 47]], 8.5, k.main);
    p.shape([[64, 42], [75, 45], [73, 54], [62, 50]], k.gold, 2.2, k.ink, 0.3);
    hand(p, k, 83, 47, 4.8);

    // Pää, parta ja jalokivikruunu
    head(p, k, 60, 27, 1);
    p.shape([[46, 30], [54, 35], [64, 33], [75, 31], [73, 42], [63, 50], [52, 45]], k.mane, 2.6, k.ink, 0.7);
    p.oval(65, 28, 2, 2.6, k.ink); p.oval(73, 28, 1.8, 2.4, k.ink);
    p.shape([[42, 18], [38, -2], [50, 7], [60, -10], [70, 6], [81, -3], [78, 18], [60, 21]], k.gold, 3, k.ink, 0.05);
    const gem = k.look === 'live' && k.main === '#3f74bd' ? '#d24a38' : k.main;
    for (const [gx, gy] of [[38, -3], [60, -10], [81, -4]] as Pt[]) p.oval(gx, gy + 1, 3.6, 3.6, gem, 2);
    p.line([[45, 14], [60, 17], [76, 14]], 2.2);
  });
}

// ---- Tiedustelija (scout) ---- (laatikko 128 x 128, jalat 62, 114)

/** Hirviösusi juoksussa (Brute-scoutin ratsu). Harmahtava turkki erottaa sen heti Noblen hevosesta. */
function wolf(p: Pen, k: Kit): void {
  const wf = k.look === 'live' ? (k.main === '#3f74bd' ? '#7a756e' : '#5e5854') : k.fur;
  const wd = k.look === 'live' ? (k.main === '#3f74bd' ? '#524e4a' : '#3d3936') : k.furDark;
  const leg = (a: Pt, b: Pt, d: Pt): void => {
    p.line([a, b, d], 11, k.ink); p.line([a, b, d], 6, wf);
    p.oval(d[0] + 2, d[1] + 1, 5, 3.5, wd, 2.2);
  };
  // Tuuhea häntä
  p.shape([[26, 80], [10, 74], [3, 84], [9, 96], [22, 92]], wd, 2.8, k.ink, 0.7);
  leg([36, 92], [24, 103], [17, 115]); leg([46, 94], [46, 106], [38, 116]);
  leg([82, 90], [95, 100], [92, 115]); leg([88, 86], [104, 94], [112, 106]);
  // Vartalo, niskakarvat ja pää
  p.within([[22, 82], [32, 70], [58, 72], [80, 62], [92, 46], [104, 42], [122, 50], [121, 60], [104, 62], [96, 82], [84, 96], [56, 98], [32, 96]],
    wf, 3.4, () => {
      p.line([[24, 96], [58, 98], [92, 88]], 7.5, wd);
      for (const [x, y] of [[38, 80], [52, 82], [66, 78], [80, 70], [90, 56]]) p.line([[x, y], [x - 4, y + 8]], 2, wd);
    }, 0.65, k.ink);
  // Pystyt korvat, silmä ja torahammas
  p.shape([[92, 47], [90, 32], [101, 41]], wd, 2.4, k.ink, 0.15);
  p.shape([[100, 44], [104, 30], [110, 43]], wf, 2.4, k.ink, 0.15);
  p.oval(107, 50, 2.2, 2.6, k.ink); p.line([[102, 46], [111, 47]], 2.4, k.ink);
  p.oval(121, 52, 3, 2.4, k.ink);
  p.shape([[111, 59], [113, 66], [116, 59]], k.horn, 1.4, k.ink, 0);
  p.line([[104, 58], [119, 58]], 2, k.ink);
  // Niskaharja
  p.shape([[76, 65], [82, 50], [92, 46], [89, 60], [84, 72]], wd, 2.4, k.ink, 0.3);
}

function scout(p: Pen, k: Kit): void {
  if (k.brute) {
    wolf(p, k);
    // Repaleinen joukkueen satulaloimi ja nahkavyö
    p.shape([[44, 72], [74, 70], [77, 92], [68, 86], [59, 94], [50, 86], [42, 90]], k.main, 2.8, k.ink, 0.2);
    p.line([[45, 75], [74, 73]], 3.6, k.leather);
    // Ratsastaja kyyryssä eteenpäin
    p.shape([[46, 46], [40, 76], [58, 81], [74, 74], [69, 46]], k.main, 3.2, k.ink, 0.35);
    p.line([[58, 76], [67, 88], [65, 100]], 10, k.ink); p.line([[58, 76], [67, 88], [65, 98]], 5.5, k.furDark);
    fur(p, k, 58, 52, 18, 9);
    head(p, k, 60, 34, 0.94);
    // Turkishuppu ja sulat
    p.shape([[40, 38], [39, 20], [54, 12], [70, 14], [79, 26], [66, 26], [53, 30], [49, 41]], k.fur, 3, k.ink, 0.55);
    for (const [dx, dy] of [[-12, -2], [-2, -8]]) p.shape([[47, 17], [38 + dx, 6 + dy], [28 + dx, 8 + dy], [39 + dx * 0.5, 20]], k.main, 2.2, k.ink, 0.5);
    // Luu- ja rautakaukoputki
    p.shape([[75, 36], [99, 26], [102, 34], [78, 43]], k.horn, 2.6, k.ink, 0);
    p.line([[85, 32], [88, 39]], 3, k.steel); p.line([[95, 28], [98, 35]], 3, k.steel);
    arm(p, k, [[64, 56], [74, 52], [84, 42]], 8.5, k.skin); hand(p, k, 84, 41, 4.4);
    return;
  }
  horse(p, k);
  p.shape([[46, 74], [72, 74], [74, 88], [48, 88]], k.gold, 2.8, k.ink, 0.3);
  p.shape([[48, 46], [42, 76], [60, 80], [74, 74], [70, 46]], k.main, 3.2, k.ink, 0.4);
  p.line([[60, 76], [68, 88], [66, 100]], 10, k.ink); p.line([[60, 76], [68, 88], [66, 98]], 5.5, k.dark);
  head(p, k, 60, 34, 0.92);
  p.shape([[42, 32], [44, 18], [56, 11], [70, 14], [78, 26], [88, 30], [74, 32], [58, 28]], k.main, 3, k.ink, 0.6);
  p.shape([[50, 18], [38, 6], [26, 6], [36, 18], [44, 25]], k.gold, 2.6, k.ink, 0.6);
  p.shape([[76, 36], [98, 27], [101, 34], [79, 43]], k.gold, 2.6, k.ink, 0);
  p.line([[64, 56], [74, 52], [84, 42]], 8, k.ink); p.line([[64, 56], [74, 52], [83, 43]], 4.4, k.main);
}

// ---- Lähetti (messenger) ---- (laatikko 128 x 128, jalat 62, 114)

function messenger(p: Pen, k: Kit): void {
  const x = 52;
  if (k.brute) {
    // Juoksevat jalat nahkasiteissä
    p.line([[48, 88], [35, 100], [18, 102]], 12, k.ink); p.line([[48, 88], [35, 100], [21, 102]], 6.5, k.furDark);
    p.line([[56, 88], [71, 98], [71, 114]], 12, k.ink); p.line([[56, 88], [71, 98], [71, 112]], 6.5, k.furDark);
    p.oval(16, 104, 5.5, 8.5, k.fur, 2.6); p.oval(76, 115, 9.5, 5.5, k.fur, 2.6);
    // Repaleinen turkisviitta
    p.shape([[42, 62], [20, 65], [5, 79], [16, 83], [8, 95], [28, 90], [48, 88]], k.dark, 3, k.ink, 0.35);
    // Sotatorvi lanteella
    p.shape([[38, 86], [26, 94], [21, 106], [31, 108], [38, 96], [46, 90]], k.horn, 2.6, k.ink, 0.6);
    p.line([[25, 101], [33, 104]], 3, k.steel);
    // Vartalo ja turkishartiat
    p.shape([[40, 60], [36, 92], [54, 96], [71, 90], [66, 60]], k.main, 3.4, k.ink, 0.3);
    p.line([[42, 66], [66, 90]], 5.5, k.ink); p.line([[42, 66], [66, 90]], 2.8, k.leather);
    fur(p, k, 53, 64, 19, 9);
    head(p, k, x + 4, 46, 1.04);
    beard(p, k, x + 10, 54, 0.65);
    // Hius- ja sulkaharja sekä joukkueen otsapanta (ei leveää hattua)
    p.shape([[38, 35], [34, 16], [44, 21], [50, 8], [58, 19], [66, 14], [70, 32], [54, 34]], k.mane, 3, k.ink, 0.35);
    p.shape([[46, 22], [32, 6], [20, 8], [32, 22], [44, 28]], k.main, 2.6, k.ink, 0.6);
    p.line([[39, 36], [56, 33], [73, 36]], 7.5, k.ink); p.line([[40, 36], [56, 33], [72, 36]], 4, k.main);
    // Nahkakäärö luupuikoissa
    arm(p, k, [[62, 70], [76, 74], [90, 64]], 9.5, k.skin);
    p.within([[80, 41], [112, 35], [118, 67], [86, 73]], k.look === 'live' ? '#dfc18e' : k.paper, 3.4, () => {
      for (let i = 0; i < 3; i++) p.line([[88, 50 + i * 6.5], [108, 46 + i * 6.5]], 2);
      p.line([[95, 38], [102, 71]], 4.2, k.main); // sidontanauha
    }, 0.12, k.ink);
    rod(p, k, [76, 40], [116, 33], 4.2, k.horn); rod(p, k, [82, 73], [122, 66], 4.2, k.horn);
    p.oval(111, 59, 5, 5, k.look === 'live' ? '#b23222' : k.main, 2.2);
    hand(p, k, 88, 61, 5.2);
    return;
  }
  p.line([[48, 88], [36, 100], [20, 102]], 11, k.ink); p.line([[48, 88], [36, 100], [23, 102]], 6, k.dark);
  p.line([[56, 88], [70, 98], [70, 114]], 11, k.ink); p.line([[56, 88], [70, 98], [70, 112]], 6, k.dark);
  p.oval(17, 104, 5, 8, k.mane, 2.6); p.oval(75, 115, 9, 5, k.mane, 2.6);
  p.shape([[44, 62], [22, 66], [6, 80], [16, 84], [10, 94], [30, 92], [48, 88]], k.dark, 3, k.ink, 0.6);
  p.shape([[42, 60], [38, 92], [54, 96], [70, 90], [64, 60]], k.main, 3.4, k.ink, 0.35);
  head(p, k, x + 4, 46, 1.02);
  p.shape([[40, 34], [44, 20], [58, 16], [70, 22], [72, 33]], k.main, 3, k.ink, 0.6);
  p.shape([[30, 37], [46, 32], [64, 31], [86, 35], [66, 39], [46, 40]], k.main, 3, k.ink, 0.8);
  p.shape([[46, 26], [34, 8], [22, 8], [30, 22], [42, 32]], k.plume, 2.6, k.ink, 0.7);
  p.line([[62, 70], [76, 74], [90, 64]], 9, k.ink); p.line([[62, 70], [76, 74], [88, 65]], 5, k.main);
  p.within([[80, 40], [112, 34], [118, 66], [86, 73]], '#fbf3d9', 3.4, () => {
    for (let i = 0; i < 3; i++) p.line([[88, 50 + i * 6.5], [110, 46 + i * 6.5]], 1.8);
  }, 0.1);
  p.oval(96, 37, 18.5, 5, '#f2e2b5', 3, k.ink, -0.18); p.oval(102, 70, 18.5, 5, '#f2e2b5', 3, k.ink, -0.2);
  p.oval(112, 60, 5, 5, k.look === 'live' && k.main === '#3f74bd' ? '#c33b2c' : k.main, 2.2);
  p.oval(88, 60, 5, 5, k.skin, 2.4);
}

// ---- Työläinen (worker) ---- (laatikko 128 x 128, jalat 62, 114)

function workerBody(p: Pen, k: Kit): void {
  const x = 58, y = 116;
  if (k.brute) {
    body(p, k, x, y, 1.06);
    // Karkea nahka- ja turkisesiliina
    p.shape([[50, 74], [48, 102], [58, 108], [76, 102], [73, 74]], k.leather, 2.8, k.ink, 0.25);
    p.line([[49, 89], [64, 92], [76, 88]], 4.2, k.ink); p.line([[50, 89], [64, 92], [75, 88]], 2, k.steel);
    fur(p, k, x, 74, 21, 10);
    head(p, k, x + 3, 58, 1.12);
    beard(p, k, x + 9, 66, 0.72);
    // Rautapantainen nahkalakki pikkusarvilla (erottuu heti Noblen olkihatusta)
    horn(p, k, 43, 42, -1, 0.62); horn(p, k, 78, 42, 1, 0.62);
    p.shape([[40, 48], [41, 32], [53, 25], [68, 26], [80, 34], [81, 47], [61, 44]], k.leather, 3.2, k.ink, 0.55);
    p.line([[41, 45], [61, 41], [80, 45]], 6.5, k.ink); p.line([[42, 45], [61, 41], [79, 45]], 3.2, k.main);
    for (const gx of [49, 61, 73]) p.oval(gx, 43, 1.7, 1.7, k.steel);
    return;
  }
  body(p, k, x, y, 1);
  p.shape([[55, 74], [54, 100], [62, 106], [76, 101], [71, 74]], k.wood, 2.6, k.ink, 0.3);
  p.line([[56, 88], [66, 90], [74, 87]], 1.8);
  head(p, k, x + 3, 58, 1.1);
  // Olkihattu
  p.shape([[43, 43], [46, 28], [60, 22], [75, 27], [80, 42], [62, 46]], k.gold, 3.2, k.ink, 0.6);
  p.line([[45, 39], [61, 43], [79, 38]], 4.6, k.main);
  p.shape([[26, 49], [42, 40], [62, 43], [82, 39], [98, 44], [82, 50], [60, 52], [40, 52]], k.gold, 3.2, k.ink, 0.8);
  p.line([[36, 47], [46, 45]], 1.6); p.line([[80, 45], [90, 45]], 1.6);
}

/** Bruten työkalu on hieman karkeampi ja raskaampi kuin Noblen. */
function bruteTool(p: Pen, k: Kit, kind: Tool, x: number, y: number): void {
  const top = y - (kind === 'hammer' ? 40 : 52);
  p.line([[x, y + 9], [x, top]], 9, k.ink); p.line([[x, y + 8], [x, top]], 4.4, k.leather);
  if (kind === 'pick') p.shape([[x - 28, top + 14], [x - 15, top], [x, top - 7], [x + 15, top], [x + 28, top + 14], [x + 13, top + 10], [x, top + 8], [x - 13, top + 10]], k.steel, 3.2, k.ink, 0.3);
  else if (kind === 'axe') p.shape([[x - 8, top], [x + 5, top - 3], [x + 23, top - 11], [x + 27, top + 7], [x + 21, top + 24], [x + 5, top + 15], [x - 8, top + 13]], k.steel, 3.2, k.ink, 0.25);
  else p.shape([[x - 16, top - 10], [x + 17, top - 10], [x + 18, top + 10], [x - 17, top + 10]], k.steel, 3.2, k.ink, 0.08);
  p.line([[x - 6, top + 4], [x + 6, top + 4]], 3.2, k.horn);
}

function worker(p: Pen, k: Kit, what: Tool = 'pick'): void {
  p.c.save(); p.c.translate(90, 82); p.c.rotate(what === 'axe' ? 0.16 : 0.42);
  if (k.brute) bruteTool(p, k, what, 0, 0); else tool(p, k, what, 0, 0);
  p.c.restore();
  workerBody(p, k);
  arm(p, k, [[70, 78], [80, 87], [90, 83]], k.brute ? 10 : 9, k.brute ? k.skin : k.main);
  hand(p, k, 91, 82, 5.5);
}

function workerBusy(p: Pen, k: Kit): void {
  workerBody(p, k);
  const col = k.brute ? k.skin : k.main, w = k.brute ? 10 : 9;
  arm(p, k, [[48, 78], [64, 88], [82, 80]], w, col);
  arm(p, k, [[70, 76], [80, 82], [88, 78]], w, col);
}

const CIVIC = {
  commander, scout, messenger,
  worker: (p: Pen, k: Kit) => worker(p, k, 'pick'),
  workerWood: (p: Pen, k: Kit) => worker(p, k, 'axe'),
  workerBuild: (p: Pen, k: Kit) => worker(p, k, 'hammer'),
  workerBusy,
};
export type Civic = keyof typeof CIVIC;

export function drawCivic(c: Ctx, kind: Civic, faction: Faction, look: UnitLook, dy = 0): void {
  const k = kit(look, faction);
  haloed(c, look, (f) => { f.translate(4, 5 + dy); CIVIC[kind](new Pen(f, 300, k.ink, 0.7), k); }, 0.94);
}
