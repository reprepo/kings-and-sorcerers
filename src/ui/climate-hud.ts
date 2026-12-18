// Yläpalkin Warcraft III -tyylinen aurinko–kuu-pallo ja vuodenaikanäyttö.
import { dayPhaseLabel, getLang, seasonName, thawWarningLabel, tr, weatherLabel, type DayPhaseKey } from '../i18n';
import { DAY_CYCLE_TICKS, DAY_TICKS, DAY_TRANSITION_TICKS, NIGHT_TICKS } from '../sim/data';
import { TPS, type ClimateView, type Season } from '../sim/types';
import { h, setAttr, setText, show } from './dom';
import { formatTime } from './logic';

const INK = 'stroke="#3b2a1a" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"';

const SEASON_SVGS: Record<Season, string> = {
  // Kesä: kultainen aurinko ja vihreä lehti
  summer:
    '<circle cx="9" cy="9" r="3.6" fill="#f3b838" stroke="#6b450b" stroke-width="1.1"/>' +
    '<path d="M9 2.1v2.1M9 13.8v2.1M2.1 9h2.1M13.8 9h2.1M4.1 4.1l1.5 1.5M12.4 12.4l1.5 1.5M13.9 4.1l-1.5 1.5M5.6 12.4l-1.5 1.5" stroke="#b97714" stroke-width="1.35" stroke-linecap="round"/>' +
    '<path d="M10.5 15.6c2.6-.2 4.7-2 5.1-4.8-2.6.2-4.6 1.8-5.1 4.8z" fill="#5e8735" stroke="#2f4619" stroke-width="1" stroke-linejoin="round"/>',
  // Syksy: ruskan vaahteranlehti
  autumn:
    `<path d="M9 1.8l1.6 3.5 3.1-1-1.3 3.1 2.9 1.1-2.5 2 .7 2.2-3.5-.7-.5 3.6h-1l-.5-3.6-3.5.7.7-2.2-2.5-2 2.9-1.1-1.3-3.1 3.1 1z" fill="#d46b27" ${INK}/>` +
    '<path d="M9 4.8v7.6M9 8.2l2.6-1.4M9 8.8l-2.6-1.4" fill="none" stroke="#6b2b0d" stroke-width="1" stroke-linecap="round"/>',
  // Talvi: jäänsininen lumihiutale
  winter:
    '<path d="M9 1.8v14.4M2.8 5.4l12.4 7.2M15.2 5.4L2.8 12.6" stroke="#3970a3" stroke-width="1.45" stroke-linecap="round"/>' +
    '<path d="M7.2 3.4L9 5l1.8-1.6M7.2 14.6L9 13l1.8 1.6M4.8 4.4l.6 2.4-2.3.7M13.2 13.6l-.6-2.4 2.3-.7M13.2 4.4l-.6 2.4 2.3.7M4.8 13.6l.6-2.4-2.3-.7" fill="none" stroke="#5b9bd1" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="9" cy="9" r="1.5" fill="#e4f3ff" stroke="#3970a3" stroke-width="1"/>',
  // Kevät: verso ja pieni kukkanuppu
  spring:
    '<path d="M9 16.2V8.8" stroke="#3c6626" stroke-width="1.5" stroke-linecap="round"/>' +
    '<path d="M9 13.2c-3.1-.1-5.1-1.7-5.5-4.3 2.9-.1 4.9 1.4 5.5 4.3z" fill="#6ca140" stroke="#355820" stroke-width="1" stroke-linejoin="round"/>' +
    '<path d="M9 12c2.8-.2 4.6-1.6 5-3.9-2.6 0-4.4 1.3-5 3.9z" fill="#7eb44d" stroke="#355820" stroke-width="1" stroke-linejoin="round"/>' +
    '<circle cx="9" cy="4.2" r="1.5" fill="#f7b7c8" stroke="#8c3b55" stroke-width=".8"/>' +
    '<circle cx="6.8" cy="5.7" r="1.4" fill="#f7b7c8" stroke="#8c3b55" stroke-width=".8"/>' +
    '<circle cx="11.2" cy="5.7" r="1.4" fill="#f7b7c8" stroke="#8c3b55" stroke-width=".8"/>' +
    '<circle cx="9" cy="5.8" r="1.2" fill="#f5cf58"/>',
};

const RAIN_BADGE_SVG =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
  '<path d="M4.2 10h7.8a2.5 2.5 0 0 0 .3-5 3.6 3.6 0 0 0-6.9-.8A2.6 2.6 0 0 0 4.2 10z" fill="#89a1b8" stroke="#2d3e52" stroke-width="1.15" stroke-linejoin="round"/>' +
  '<path d="M5.2 12l-.8 2M8.4 12l-.8 2M11.4 12l-.8 2" stroke="#36628f" stroke-width="1.3" stroke-linecap="round"/>' +
  '</svg>';

const SNOW_BADGE_SVG =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
  '<path d="M8 2.2v11.6M3 5.1l10 5.8M13 5.1L3 10.9" stroke="#3b73a6" stroke-width="1.35" stroke-linecap="round"/>' +
  '<circle cx="8" cy="8" r="1.4" fill="#edf7ff" stroke="#3b73a6" stroke-width=".9"/>' +
  '</svg>';

const THAW_BADGE_SVG =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
  '<path d="M8 1.8L14.5 13.5H1.5z" fill="#f2c44c" stroke="#5c1b12" stroke-width="1.3" stroke-linejoin="round"/>' +
  '<path d="M8 5.8v3.8" stroke="#5c1b12" stroke-width="1.6" stroke-linecap="round"/>' +
  '<circle cx="8" cy="11.6" r=".95" fill="#5c1b12"/>' +
  '</svg>';

type Rgb = readonly [number, number, number];

const SKY_KEYS: readonly { t: number; top: Rgb; bot: Rgb }[] = [
  { t: 0, top: [59, 75, 122], bot: [242, 159, 96] },                          // Aamunkoitto: lämmin persikka/kulta
  { t: DAY_TRANSITION_TICKS, top: [52, 122, 196], bot: [159, 208, 236] },      // Aamupäivä: kirkas sininen
  { t: DAY_TICKS * 0.5, top: [43, 114, 194], bot: [178, 221, 242] },           // Keskipäivä: heleä taivaansininen
  { t: DAY_TICKS - DAY_TRANSITION_TICKS, top: [70, 106, 166], bot: [235, 176, 104] }, // Iltapäivän lämpö
  { t: DAY_TICKS, top: [44, 39, 88], bot: [214, 84, 50] },                     // Iltahämärä: oranssi/karmiini
  { t: DAY_TICKS + DAY_TRANSITION_TICKS, top: [12, 19, 43], bot: [27, 43, 82] }, // Yön syvyys: indigo
  { t: DAY_TICKS + NIGHT_TICKS * 0.5, top: [9, 14, 34], bot: [22, 35, 68] },   // Keskiyö: tummansininen
  { t: DAY_CYCLE_TICKS - DAY_TRANSITION_TICKS, top: [23, 31, 66], bot: [59, 60, 110] }, // Aamuyö
  { t: DAY_CYCLE_TICKS, top: [59, 75, 122], bot: [242, 159, 96] },             // Paluu aamunkoittoon
];

const HILL_FAR_DAY: Rgb = [110, 92, 62];
const HILL_FAR_NIGHT: Rgb = [23, 33, 60];
const HILL_NEAR_DAY: Rgb = [64, 49, 30];
const HILL_NEAR_NIGHT: Rgb = [12, 18, 36];

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function lerpRgb(a: Rgb, b: Rgb, f: number): string {
  const t = clamp01(f);
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

/** Taivaan ylä- ja alaväri tasaisesti vuorokauden hetken mukaan. */
export function skyGradientAt(dayTick: number, dayCycleTicks = DAY_CYCLE_TICKS): { top: string; bot: string } {
  const norm = dayCycleTicks > 0 ? (dayTick / dayCycleTicks) * DAY_CYCLE_TICKS : dayTick;
  const t = ((norm % DAY_CYCLE_TICKS) + DAY_CYCLE_TICKS) % DAY_CYCLE_TICKS;
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    const a = SKY_KEYS[i]!, b = SKY_KEYS[i + 1]!;
    if (t <= b.t) {
      const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
      return { top: lerpRgb(a.top, b.top, f), bot: lerpRgb(a.bot, b.bot, f) };
    }
  }
  const last = SKY_KEYS[SKY_KEYS.length - 1]!;
  return { top: lerpRgb(last.top, last.top, 0), bot: lerpRgb(last.bot, last.bot, 0) };
}

/** Nykyisen vuorokaudenajan nimike (aamunkoitto / päivä / iltahämärä / yö). */
export function currentDayPhaseKey(c: Pick<ClimateView, 'isNight' | 'dayTick' | 'dayCycleTicks'>): DayPhaseKey {
  if (c.isNight) return 'night';
  const dayLen = (c.dayCycleTicks ?? DAY_CYCLE_TICKS) / 2;
  if (c.dayTick < DAY_TRANSITION_TICKS) return 'dawn';
  if (c.dayTick >= dayLen - DAY_TRANSITION_TICKS) return 'dusk';
  return 'day';
}

/** Auringon tai kuun paikka kaarella taivaankannen sisällä (vasemmalta yläkaaren kautta oikealle). */
export function celestialPosition(halfProgress: number): { x: number; y: number } {
  const p = clamp01(halfProgress);
  const angle = Math.PI * (0.93 - p * 0.86);
  return {
    x: 32 + Math.cos(angle) * 16.5,
    y: 40 - Math.sin(angle) * 21,
  };
}

export function orbTooltip(c: ClimateView): string {
  const fi = getLang() === 'fi';
  const phase = dayPhaseLabel(currentDayPhaseKey(c));
  if (!c.dayNight) {
    return c.isNight
      ? (fi ? `${phase} — Pysyvä yö. Yksiköiden näkö −25 %, rakennusten valo ja käskyalue −10 %, vakoojat näkymättömiä.` : `${phase} — Permanent night. Unit sight −25%, building light & command range −10%, spies invisible.`)
      : phase;
  }
  const cycle = c.dayCycleTicks ?? DAY_CYCLE_TICKS;
  const dayLen = cycle / 2;
  if (!c.isNight) {
    const left = formatTime(Math.max(0, dayLen - c.dayTick));
    return fi
      ? `${phase} — ${dayPhaseLabel('dusk', 'fi')} ${left} kuluttua`
      : `${phase} — ${dayPhaseLabel('dusk', 'en')} in ${left}`;
  }
  const left = formatTime(Math.max(0, cycle - c.dayTick));
  return fi
    ? `${phase} — ${dayPhaseLabel('dawn', 'fi')} ${left} kuluttua. Yksiköiden näkö −25 %, rakennusten valo ja käskyalue −10 %, vakoojat näkymättömiä.`
    : `${phase} — ${dayPhaseLabel('dawn', 'en')} in ${left}. Unit sight −25%, building light & command range −10%, spies invisible.`;
}

/** sea = Saariston ottelu: talvella jäätyy saarten reunus, ei jokea. */
export function seasonTooltip(c: ClimateView, sea = false): string {
  const fi = getLang() === 'fi';
  const name = seasonName(c.season);
  const left = c.seasons
    ? (fi ? ` (${formatTime(Math.max(0, c.seasonLeft))} jäljellä)` : ` (${formatTime(Math.max(0, c.seasonLeft))} left)`)
    : '';
  if (c.season === 'summer') {
    return fi
      ? `${name}${left} — Selkeä sää, normaali näkyvyys ja liikkuminen.`
      : `${name}${left} — Clear weather, normal visibility and movement.`;
  }
  if (c.season === 'autumn') {
    const active = c.weather === 'fog'
      ? (fi ? ` Nyt käynnissä: ${weatherLabel('fog', 'fi')} (−15 % näkö).` : ` Active now: ${weatherLabel('fog', 'en')} (−15% sight).`)
      : '';
    return (fi
      ? `${name}${left} — Ajoittaiset sade- ja sumujaksot heikentävät näköä 15 %.`
      : `${name}${left} — Periodic rain & fog spells reduce sight by 15%.`) + active;
  }
  if (c.season === 'winter') {
    const snow = c.weather === 'snow' ? ` ${weatherLabel('snow')}.` : '';
    if (sea) {
      return (fi
        ? `${name}${left} — Saarten ympärillä on kapea jääreunus, jolla maajoukot voivat kävellä. Laivat rikkovat jään ja kulkevat siinä puolella nopeudella. Lumessa näkyy joukkojen jälkiä.`
        : `${name}${left} — A narrow rim of ice around the islands: ground troops can walk on it. Ships break the ice and move through it at half speed. Snow shows troop tracks.`) + snow;
    }
    return (fi
      ? `${name}${left} — Joki on jäässä: maajoukot voivat kävellä sen yli. Lumessa näkyy joukkojen jälkiä.`
      : `${name}${left} — The river is frozen: ground troops can walk across it. Snow shows troop tracks.`) + snow;
  }
  const thaw = c.thawWarning
    ? (fi
      ? ` ${thawWarningLabel('fi')} (${Math.max(1, Math.ceil(c.thawLeft / TPS))} s — poistu jäältä!)`
      : ` ${thawWarningLabel('en')} (${Math.max(1, Math.ceil(c.thawLeft / TPS))}s — get off the ice!)`)
    : '';
  return (fi
    ? `${name}${left} — Muta-alueet hidastavat maajoukkoja 35 %.`
    : `${name}${left} — Muddy areas slow ground troops by 35%.`) + thaw;
}

let nextOrbId = 1;
const RING_R = 28.5;
const RING_C = 2 * Math.PI * RING_R;
const PIP_COUNT = 8;

const STARS: readonly { x: number; y: number; r: number; d: string }[] = [
  { x: 18, y: 21, r: 0.95, d: '0s' },
  { x: 25, y: 15, r: 1.15, d: '0.6s' },
  { x: 35, y: 14, r: 0.85, d: '1.2s' },
  { x: 43, y: 19, r: 1.1, d: '0.3s' },
  { x: 47, y: 27, r: 0.85, d: '1.7s' },
  { x: 16, y: 31, r: 0.8, d: '1.0s' },
  { x: 31, y: 23, r: 0.9, d: '2.1s' },
];

export class ClimateWidget {
  readonly el: HTMLElement;
  private orbWrap: HTMLElement;
  private skyTopStop: SVGStopElement;
  private skyBotStop: SVGStopElement;
  private starsGroup: SVGGElement;
  private sunGroup: SVGGElement;
  private moonGroup: SVGGElement;
  private hillFar: SVGPathElement;
  private hillNear: SVGPathElement;
  private progressArc: SVGCircleElement;
  private pips: SVGCircleElement[];

  private seasonBox: HTMLElement;
  private seasonIcon: HTMLElement;
  private seasonNameEl = h('span', { class: 'kausi-nimi' });
  private seasonTimeEl = h('span', { class: 'kausi-aika' });
  private weatherBadge = h('span', { class: 'saa-merkki', hidden: true });
  private thawBadge = h('span', { class: 'sulaa-merkki', hidden: true });

  private lastSeason: Season | null = null;
  private lastWeatherKey = '';
  private lastOrbTickKey = '';
  private lastTooltipKey = '';
  private lastClimate: ClimateView | null = null;
  private sea = false;

  constructor() {
    const uid = `orb-${nextOrbId++}`;
    const pipAngles = Array.from({ length: PIP_COUNT }, (_, i) => (-90 + i * (360 / PIP_COUNT)) * (Math.PI / 180));
    const pipsMarkup = pipAngles.map((a, i) => {
      const x = (32 + Math.cos(a) * RING_R).toFixed(2);
      const y = (32 + Math.sin(a) * RING_R).toFixed(2);
      return `<circle data-pip="${i}" cx="${x}" cy="${y}" r="2.1" fill="#4b3419" stroke="#2b1c0c" stroke-width="0.9"/>`;
    }).join('');
    const starsMarkup = STARS.map((s) =>
      `<circle class="tahti" cx="${s.x}" cy="${s.y}" r="${s.r}" fill="#f2f6ff" style="animation-delay:${s.d}"/>`,
    ).join('');

    this.orbWrap = h('div', { class: 'aika-pallo', role: 'img' });
    this.orbWrap.innerHTML =
      `<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">` +
      `<defs>` +
      `<clipPath id="${uid}-clip"><circle cx="32" cy="32" r="23.2"/></clipPath>` +
      `<linearGradient id="${uid}-sky" x1="0" y1="0" x2="0" y2="1">` +
      `<stop data-sky="top" offset="0%" stop-color="#347ac4"/>` +
      `<stop data-sky="bot" offset="100%" stop-color="#9fd0ec"/>` +
      `</linearGradient>` +
      `<linearGradient id="${uid}-bezel" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0%" stop-color="#e3c06e"/>` +
      `<stop offset="45%" stop-color="#a8792e"/>` +
      `<stop offset="100%" stop-color="#5d3f16"/>` +
      `</linearGradient>` +
      `<radialGradient id="${uid}-sun-glow" cx="50%" cy="50%" r="50%">` +
      `<stop offset="0%" stop-color="#fff4b8" stop-opacity="0.95"/>` +
      `<stop offset="55%" stop-color="#f7be42" stop-opacity="0.45"/>` +
      `<stop offset="100%" stop-color="#f5a623" stop-opacity="0"/>` +
      `</radialGradient>` +
      `<radialGradient id="${uid}-moon-glow" cx="50%" cy="50%" r="50%">` +
      `<stop offset="0%" stop-color="#e3efff" stop-opacity="0.7"/>` +
      `<stop offset="60%" stop-color="#9cbef0" stop-opacity="0.25"/>` +
      `<stop offset="100%" stop-color="#7ca4e0" stop-opacity="0"/>` +
      `</radialGradient>` +
      `</defs>` +
      // Ulkokehys: pronssi ja muste
      `<circle cx="32" cy="32" r="30.8" fill="url(#${uid}-bezel)" stroke="#3b2a1a" stroke-width="1.7"/>` +
      `<circle cx="32" cy="32" r="24.8" fill="#2c1e10" stroke="#523718" stroke-width="0.9"/>` +
      // Taivaankansi (rajattu ympyrään)
      `<g clip-path="url(#${uid}-clip)">` +
      `<rect x="8" y="8" width="48" height="48" fill="url(#${uid}-sky)"/>` +
      `<g data-stars opacity="0">${starsMarkup}</g>` +
      `<g data-sun transform="translate(32 22)">` +
      `<circle r="10.5" fill="url(#${uid}-sun-glow)"/>` +
      `<path d="M0-7.8v1.9M0 5.9v1.9M-7.8 0h1.9M5.9 0h1.9M-5.5-5.5l1.3 1.3M4.2 4.2l1.3 1.3M5.5-5.5l-1.3 1.3M-4.2 4.2l-1.3 1.3" stroke="#ffe794" stroke-width="1.2" stroke-linecap="round"/>` +
      `<circle r="4.9" fill="#ffe175" stroke="#d98a1c" stroke-width="0.9"/>` +
      `</g>` +
      `<g data-moon transform="translate(32 22)" opacity="0">` +
      `<circle r="9.5" fill="url(#${uid}-moon-glow)"/>` +
      `<path d="M1.8-4.8a5 5 0 1 0 3.7 8.4A4.1 4.1 0 1 1 1.8-4.8z" fill="#eef4ff" stroke="#a6c1e6" stroke-width="0.65" stroke-linejoin="round"/>` +
      `</g>` +
      // Horisontin kumpareet
      `<path data-hill-far d="M7 44 Q19 37 32 41 T57 42 L57 57 L7 57 Z" fill="#6e5c3e"/>` +
      `<path data-hill-near d="M7 47 Q22 41 36 46 T57 45 L57 57 L7 57 Z" fill="#40311e"/>` +
      // Lasiheijastus
      `<path d="M16 21 A19 19 0 0 1 39 12" fill="none" stroke="#fff8e4" stroke-width="1.8" stroke-linecap="round" opacity="0.28"/>` +
      `</g>` +
      // Sisäkehän varjoreuna
      `<circle cx="32" cy="32" r="23.2" fill="none" stroke="#3b2a1a" stroke-width="1.25"/>` +
      // Etenemiskaari kehyksessä
      `<circle data-arc cx="32" cy="32" r="${RING_R}" fill="none" stroke="#f2c44c" stroke-width="2.1" stroke-linecap="round" stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="${RING_C.toFixed(2)}" transform="rotate(-90 32 32)" opacity="0.82"/>` +
      // 8 etenemispistettä kehyksessä
      `<g>${pipsMarkup}</g>` +
      `</svg>`;

    const svg = this.orbWrap.firstElementChild!;
    this.skyTopStop = svg.querySelector('[data-sky="top"]')!;
    this.skyBotStop = svg.querySelector('[data-sky="bot"]')!;
    this.starsGroup = svg.querySelector('[data-stars]')!;
    this.sunGroup = svg.querySelector('[data-sun]')!;
    this.moonGroup = svg.querySelector('[data-moon]')!;
    this.hillFar = svg.querySelector('[data-hill-far]')!;
    this.hillNear = svg.querySelector('[data-hill-near]')!;
    this.progressArc = svg.querySelector('[data-arc]')!;
    this.pips = Array.from(svg.querySelectorAll('[data-pip]'));

    this.seasonIcon = h('span', { class: 'kausi-kuvake', 'aria-hidden': 'true' });
    this.seasonBox = h('div', { class: 'kausi-pilleri', role: 'status' },
      this.seasonIcon,
      this.seasonNameEl,
      this.seasonTimeEl,
      this.weatherBadge,
      this.thawBadge,
    );

    this.el = h('div', { class: 'ilmasto', hidden: true }, this.orbWrap, this.seasonBox);
  }

  retranslate(): void {
    this.lastTooltipKey = '';
    this.lastWeatherKey = '';
    this.lastSeason = null;
    if (this.lastClimate) this.update(this.lastClimate);
  }

  update(c: ClimateView | undefined, sea = this.sea): void {
    this.lastClimate = c ?? null;
    this.sea = sea;
    const showOrb = !!c && (c.dayNight || c.isNight);
    const showSeason = !!c && (c.seasons || c.season !== 'summer');
    const anyOn = showOrb || showSeason;
    show(this.el, anyOn);
    if (!c || !anyOn) return;

    show(this.orbWrap, showOrb);
    show(this.seasonBox, showSeason);
    this.el.classList.toggle('vain-pallo', showOrb && !showSeason);
    this.el.classList.toggle('vain-kausi', !showOrb && showSeason);

    if (showOrb) this.updateOrb(c);
    if (showSeason) this.updateSeason(c);
  }

  private updateOrb(c: ClimateView): void {
    const cycle = c.dayCycleTicks ?? DAY_CYCLE_TICKS;
    const dayLen = cycle / 2;
    const halfProgress = c.dayNight
      ? (c.isNight ? clamp01((c.dayTick - dayLen) / dayLen) : clamp01(c.dayTick / dayLen))
      : 0.5;

    // Päivitetään taivaan värit ja aurinko/kuu sulavasti (noin 10 kertaa/s riittää täysin sileään kaareen)
    const tickBucket = Math.floor(c.dayTick / 2);
    const visualKey = `${tickBucket}|${cycle}|${c.dayNight ? 1 : 0}|${c.isNight ? 1 : 0}|${Math.round(c.nightFactor * 50)}`;
    if (visualKey !== this.lastOrbTickKey) {
      this.lastOrbTickKey = visualKey;
      const sky = skyGradientAt(c.dayTick, cycle);
      setAttr(this.skyTopStop, 'stop-color', sky.top);
      setAttr(this.skyBotStop, 'stop-color', sky.bot);
      setAttr(this.hillFar, 'fill', lerpRgb(HILL_FAR_DAY, HILL_FAR_NIGHT, c.nightFactor));
      setAttr(this.hillNear, 'fill', lerpRgb(HILL_NEAR_DAY, HILL_NEAR_NIGHT, c.nightFactor));

      const starAlpha = c.nightFactor > 0.08 ? Math.min(1, (c.nightFactor - 0.08) / 0.72) : 0;
      setAttr(this.starsGroup, 'opacity', starAlpha.toFixed(2));

      const pos = celestialPosition(halfProgress);
      const tf = `translate(${pos.x.toFixed(1)} ${pos.y.toFixed(1)})`;
      if (!c.isNight) {
        setAttr(this.sunGroup, 'transform', tf);
        setAttr(this.sunGroup, 'opacity', '1');
        setAttr(this.moonGroup, 'opacity', '0');
      } else {
        setAttr(this.moonGroup, 'transform', tf);
        setAttr(this.moonGroup, 'opacity', '1');
        setAttr(this.sunGroup, 'opacity', '0');
      }

      const offset = RING_C * (1 - halfProgress);
      setAttr(this.progressArc, 'stroke-dashoffset', offset.toFixed(2));
      setAttr(this.progressArc, 'stroke', c.isNight ? '#9dc4f5' : '#f2c44c');

      const litFill = c.isNight ? '#d0e5ff' : '#f7d36c';
      const litStroke = c.isNight ? '#243c69' : '#784c0c';
      for (let i = 0; i < this.pips.length; i++) {
        const lit = halfProgress >= i / PIP_COUNT;
        const pip = this.pips[i]!;
        setAttr(pip, 'fill', lit ? litFill : '#4b3419');
        setAttr(pip, 'stroke', lit ? litStroke : '#2b1c0c');
      }
      this.orbWrap.classList.toggle('yo', c.isNight);
    }

    const leftSec = c.dayNight
      ? Math.floor((c.isNight ? Math.max(0, cycle - c.dayTick) : Math.max(0, dayLen - c.dayTick)) / TPS)
      : -1;
    const tipKey = `${getLang()}|${c.dayNight ? 1 : 0}|${currentDayPhaseKey(c)}|${leftSec}`;
    if (tipKey !== this.lastTooltipKey) {
      this.lastTooltipKey = tipKey;
      const tip = orbTooltip(c);
      setAttr(this.orbWrap, 'title', tip);
      setAttr(this.orbWrap, 'aria-label', tip);
    }
  }

  private updateSeason(c: ClimateView): void {
    if (this.lastSeason !== c.season) {
      this.lastSeason = c.season;
      this.seasonBox.dataset.kausi = c.season;
      this.seasonIcon.innerHTML = `<svg viewBox="0 0 18 18" width="18" height="18">${SEASON_SVGS[c.season]}</svg>`;
      setText(this.seasonNameEl, seasonName(c.season));
    }
    show(this.seasonTimeEl, c.seasons);
    if (c.seasons) setText(this.seasonTimeEl, formatTime(Math.max(0, c.seasonLeft)));

    const thawSec = c.thawWarning ? Math.max(1, Math.ceil(c.thawLeft / TPS)) : 0;
    const weatherKey = `${getLang()}|${this.sea}|${c.season}|${c.weather}|${thawSec}|${Math.floor(Math.max(0, c.seasonLeft) / TPS)}`;
    if (weatherKey !== this.lastWeatherKey) {
      this.lastWeatherKey = weatherKey;

      show(this.thawBadge, c.thawWarning);
      if (c.thawWarning) {
        const label = `${thawWarningLabel()} ${thawSec}\u00a0s`;
        this.thawBadge.innerHTML = `${THAW_BADGE_SVG}<span>${label}</span>`;
        setAttr(this.thawBadge, 'title', this.sea
          ? tr(`The ice is thawing in ${thawSec} s! Move ground troops off the ice.`, `Jää sulaa ${thawSec} s kuluttua! Siirrä maajoukot pois jäältä.`)
          : tr(`The river ice is thawing in ${thawSec} s! Move ground troops off the ice.`, `Joen jää sulaa ${thawSec} s kuluttua! Siirrä maajoukot pois jäältä.`));
      }

      const showWeather = !c.thawWarning && (c.weather === 'fog' || c.weather === 'snow');
      show(this.weatherBadge, showWeather);
      if (showWeather) {
        this.weatherBadge.dataset.saa = c.weather;
        if (c.weather === 'fog') {
          this.weatherBadge.innerHTML = `${RAIN_BADGE_SVG}<span>−15%</span>`;
          setAttr(this.weatherBadge, 'title', `${weatherLabel('fog')} (${tr('−15% sight', '−15 % näkö')})`);
        } else {
          this.weatherBadge.innerHTML = SNOW_BADGE_SVG;
          setAttr(this.weatherBadge, 'title', weatherLabel('snow'));
        }
      }

      const tip = seasonTooltip(c, this.sea);
      setAttr(this.seasonBox, 'title', tip);
    }
  }
}
