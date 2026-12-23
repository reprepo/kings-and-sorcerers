// Yläpalkin aurinko–kuu-pallo ja vuodenaikalaatikko musteella ja vesiväreillä (piirrokset: climate-art.ts).
import { dayPhaseLabel, getLang, seasonName, thawWarningLabel, tr, weatherLabel, type DayPhaseKey } from '../i18n';
import { DAY_CYCLE_TICKS, DAY_TICKS, DAY_TRANSITION_TICKS, NIGHT_TICKS } from '../sim/data';
import { TPS, type ClimateView, type Season } from '../sim/types';
import {
  HILL_FAR_PATH, HILL_NEAR_PATH, HILLS_INK, MOON_ART, ORB_RINGS, RAIN_ART, SKY_EDGE, SKY_SHAPE, SKY_STROKES, SNOW_ART, STARS_ART, SUN_ART, THAW_ART, TRACK_PATH,
  seasonArt, tickPath,
} from './climate-art';
import { h, setAttr, setText, show } from './dom';
import { inkBox } from './ink';
import { formatTime } from './logic';

type Rgb = readonly [number, number, number];

// Vesivärien sävyt: samat vuorokauden hetket kuin kartalla, mutta haaleina laveerauksina.
const SKY_KEYS: readonly { t: number; top: Rgb; bot: Rgb }[] = [
  { t: 0, top: [112, 118, 146], bot: [229, 168, 118] },                          // Aamunkoitto: persikka
  { t: DAY_TRANSITION_TICKS, top: [116, 158, 181], bot: [205, 216, 200] },       // Aamupäivä: haalea sininen
  { t: DAY_TICKS * 0.5, top: [106, 152, 178], bot: [209, 219, 203] },            // Keskipäivä
  { t: DAY_TICKS - DAY_TRANSITION_TICKS, top: [122, 143, 163], bot: [228, 187, 126] }, // Iltapäivän lämpö
  { t: DAY_TICKS, top: [92, 79, 112], bot: [206, 113, 82] },                     // Iltahämärä: poltettu oranssi
  { t: DAY_TICKS + DAY_TRANSITION_TICKS, top: [52, 60, 88], bot: [92, 102, 130] }, // Yö: indigo
  { t: DAY_TICKS + NIGHT_TICKS * 0.5, top: [46, 54, 82], bot: [84, 94, 124] },   // Keskiyö
  { t: DAY_CYCLE_TICKS - DAY_TRANSITION_TICKS, top: [66, 72, 102], bot: [118, 114, 140] }, // Aamuyö
  { t: DAY_CYCLE_TICKS, top: [112, 118, 146], bot: [229, 168, 118] },            // Paluu aamunkoittoon
];

const HILL_FAR_DAY: Rgb = [165, 164, 102];
const HILL_FAR_NIGHT: Rgb = [74, 86, 96];
const HILL_NEAR_DAY: Rgb = [124, 136, 74];
const HILL_NEAR_NIGHT: Rgb = [54, 66, 72];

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
      : `${name}${left} — Showers of rain and fog reduce sight by 15%.`) + active;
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
const PIP_COUNT = 8;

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
  private progressArc: SVGPathElement;
  private pips: SVGPathElement[];

  private seasonBox: HTMLElement;
  private seasonIcon: HTMLElement;
  private seasonNameEl = h('span', { class: 'kausi-nimi' });
  private seasonTimeEl = h('span', { class: 'kausi-aika' });
  private weatherIcon = h('span', { class: 'kausi-kuvake', 'aria-hidden': 'true' });
  private weatherText = h('span');
  private weatherBadge = h('span', { class: 'saa-merkki', hidden: true }, this.weatherIcon, this.weatherText);
  private thawName = h('span', { class: 'sulaa-nimi' });
  private thawText = h('span');
  private thawBadge = h('span', { class: 'sulaa-merkki', hidden: true }, h('span', { class: 'kausi-kuvake', 'aria-hidden': 'true' }), this.thawName, this.thawText);

  private lastSeason: Season | null = null;
  private lastWeatherKey = '';
  private lastOrbTickKey = '';
  private lastTooltipKey = '';
  private lastClimate: ClimateView | null = null;
  private sea = false;

  constructor() {
    const uid = `orb-${nextOrbId++}`;
    this.orbWrap = h('div', { class: 'aika-pallo', role: 'img' });
    this.orbWrap.innerHTML =
      `<svg viewBox="0 0 64 64" width="50" height="50" aria-hidden="true">` +
      `<defs>` +
      `<clipPath id="${uid}-clip"><path d="${SKY_SHAPE}"/></clipPath>` +
      `<linearGradient id="${uid}-sky" x1="0" y1="0.1" x2="0" y2="0.75">` +
      `<stop data-sky="top" offset="0%" stop-color="#6a98b2"/>` +
      `<stop data-sky="bot" offset="100%" stop-color="#d1dbcb"/>` +
      `</linearGradient>` +
      `</defs>` +
      // Taivas on sivelty pergamentille, kumpareet ja valot sen päälle
      `<g clip-path="url(#${uid}-clip)">` +
      `<rect x="7" y="7" width="50" height="50" fill="url(#${uid}-sky)"/>` +
      SKY_STROKES +
      `<g data-stars opacity="0">${STARS_ART}</g>` +
      `<g data-sun transform="translate(32 22)">${SUN_ART}</g>` +
      `<g data-moon transform="translate(32 22)" opacity="0">${MOON_ART}</g>` +
      `<path data-hill-far d="${HILL_FAR_PATH}" fill="#a5a466"/>` +
      `<path data-hill-near d="${HILL_NEAR_PATH}" fill="#7c884a"/>` +
      HILLS_INK + SKY_EDGE +
      `</g>` +
      // Eteneminen: väri sivellään kahden musteviivan väliin, ohitetut jakoviivat tummuvat
      `<path data-arc d="${TRACK_PATH}" pathLength="100" fill="none" stroke-width="4.6" stroke-dasharray="0 100" opacity=".85"/>` +
      ORB_RINGS +
      `<g fill="#3a2717">${Array.from({ length: PIP_COUNT }, (_, i) => `<path data-pip="${i}" d="${tickPath(i, PIP_COUNT)}"/>`).join('')}</g>` +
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
    this.thawBadge.firstElementChild!.innerHTML = THAW_ART;
    inkBox(this.thawBadge, 73);
    this.seasonBox = inkBox(h('div', { class: 'kausi-pilleri', role: 'status' },
      this.seasonIcon,
      this.seasonNameEl,
      this.seasonTimeEl,
      this.weatherBadge,
      this.thawBadge,
    ), 71);

    this.el = h('div', { class: 'ilmasto', hidden: true }, this.orbWrap, this.seasonBox);
  }

  /** Näkyvät osat: palkin leveys muuttuu niiden mukana, vaikka teksti pysyisi yhtä pitkänä ("Autumn" → "Winter" ja lumikuvake). */
  get shape(): string {
    return [this.el, this.orbWrap, this.seasonBox, this.seasonTimeEl, this.weatherBadge, this.thawBadge].map((e) => (e.hidden ? 0 : 1)).join('');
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

      setAttr(this.progressArc, 'stroke-dasharray', `${(halfProgress * 100).toFixed(1)} 100`);
      setAttr(this.progressArc, 'stroke', c.isNight ? '#6f8fb5' : '#d59c35');
      this.pips.forEach((pip, i) => setAttr(pip, 'opacity', halfProgress >= i / PIP_COUNT ? '1' : '.45'));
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
      this.seasonIcon.innerHTML = seasonArt(c.season);
      setText(this.seasonNameEl, seasonName(c.season));
    }
    const timed = c.seasons && c.seasonLeft > 0; // tutoriaali ohjaa vuodenaikoja itse, joten jäljellä olevaa aikaa ei ole
    show(this.seasonTimeEl, timed);
    if (timed) setText(this.seasonTimeEl, formatTime(Math.max(0, c.seasonLeft)));

    const thawSec = c.thawWarning ? Math.max(1, Math.ceil(c.thawLeft / TPS)) : 0;
    const weatherKey = `${getLang()}|${this.sea}|${c.season}|${c.weather}|${thawSec}|${Math.floor(Math.max(0, c.seasonLeft) / TPS)}`;
    if (weatherKey !== this.lastWeatherKey) {
      this.lastWeatherKey = weatherKey;

      show(this.thawBadge, c.thawWarning);
      if (c.thawWarning) {
        setText(this.thawName, thawWarningLabel()); setText(this.thawText, `${thawSec}\u00a0s`);
        setAttr(this.thawBadge, 'title', this.sea
          ? tr(`The ice is thawing in ${thawSec} s! Move ground troops off the ice.`, `Jää sulaa ${thawSec} s kuluttua! Siirrä maajoukot pois jäältä.`)
          : tr(`The river ice is thawing in ${thawSec} s! Move ground troops off the ice.`, `Joen jää sulaa ${thawSec} s kuluttua! Siirrä maajoukot pois jäältä.`));
      }

      const showWeather = !c.thawWarning && (c.weather === 'fog' || c.weather === 'snow');
      show(this.weatherBadge, showWeather);
      if (showWeather) {
        if (this.weatherBadge.dataset.saa !== c.weather) this.weatherIcon.innerHTML = c.weather === 'fog' ? RAIN_ART : SNOW_ART;
        this.weatherBadge.dataset.saa = c.weather;
        show(this.weatherText, c.weather === 'fog');
        if (c.weather === 'fog') {
          setText(this.weatherText, tr('−15%', '−15 %'));
          setAttr(this.weatherBadge, 'title', `${weatherLabel('fog')} (${tr('−15% sight', '−15 % näkö')})`);
        } else {
          setAttr(this.weatherBadge, 'title', weatherLabel('snow'));
        }
      }

      const tip = seasonTooltip(c, this.sea);
      setAttr(this.seasonBox, 'title', tip);
    }
  }
}
