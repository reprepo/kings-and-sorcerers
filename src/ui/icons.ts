// Pienet kuvat ja hintamerkinnät.
import { localizedRecord, tr } from '../i18n';
import { h, setAttr } from './dom';
import type { Shortage } from './economy';
import { buildingIcon, magicIcon, unitIcon, type MagicIcon } from '../render/icons';
import { isBuildingUpgrade, isResearch, isUpgrade } from '../sim/data';
import { T } from '../sim/types';
import type { BuildingKind, Faction, ProductKind, ResearchKind, UnitKind, UpgradeKind } from '../sim/types';

export type IconName = 'gold' | 'wood' | 'food' | 'soundOn' | 'soundOff' | 'crown' | 'eraser';
const INK = 'stroke="#3b2a1a" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"';
const SHAPES: Record<IconName, string> = {
  eraser: `<path d="M9.4 1.8l4.8 4.8-4.4 4.4L5 6.2z" fill="#5f86a8" ${INK}/><path d="M5 6.2l4.8 4.8-2.2 2.2H4.8L1.9 10.3q-.6-.6 0-1.2z" fill="#e59a94" ${INK}/><path d="M4.8 13.2h9.4" ${INK}/>`,
  gold: `<circle cx="8" cy="8" r="6.2" fill="#e2ad2b" ${INK}/><path d="M5 10.2V6.4l1.6 1.3L8 5.3l1.4 2.4L11 6.4v3.8z" fill="#fbe9a6" stroke="#7a5510" stroke-width=".8" stroke-linejoin="round"/>`,
  wood: `<path d="M4 4.6h8.2a3.4 3.4 0 0 1 0 6.8H4z" fill="#9a6437" ${INK}/><path d="M7.5 7h4M8.5 9.3h3.2" stroke="#5d3a1c" stroke-width="1" stroke-linecap="round"/><ellipse cx="4" cy="8" rx="2.5" ry="3.4" fill="#e6c48f" ${INK}/><ellipse cx="4" cy="8" rx=".9" ry="1.4" fill="none" stroke="#8a5c30" stroke-width=".8"/>`,
  food: `<path d="M2 10.2C2 6 5 3.6 8 3.6s6 2.4 6 6.6c0 1.2-.8 2-2 2H4c-1.2 0-2-.8-2-2z" fill="#d39a4e" ${INK}/><path d="M5.2 8.6l1.3-2M8 8.3l1-2.2M10.8 8.6l.7-1.7" stroke="#6b4218" stroke-width="1.1" stroke-linecap="round"/>`,
  soundOn: `<path d="M2.2 6h2.8l3.5-3v10L5 10H2.2z" fill="currentColor" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M11 5.4a3.6 3.6 0 0 1 0 5.2M12.9 3.6a6.2 6.2 0 0 1 0 8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`,
  crown: `<path d="M2.6 12.8h10.8l1.1-7.3-3.6 2.7L8 3.6 5.1 8.2 1.5 5.5z" fill="#e2ad2b" ${INK}/><path d="M2.9 10.7h10.2" stroke="#7a5510" stroke-width=".9" stroke-linecap="round"/><circle cx="8" cy="8.9" r="1" fill="#b8432f" stroke="#3b2a1a" stroke-width=".7"/><g fill="#fbe9a6" stroke="#3b2a1a" stroke-width=".8"><circle cx="1.5" cy="5.1" r=".9"/><circle cx="8" cy="3" r=".9"/><circle cx="14.5" cy="5.1" r=".9"/></g>`,
  soundOff: `<path d="M2.2 6h2.8l3.5-3v10L5 10H2.2z" fill="currentColor" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M10.8 5.6l3.6 4.8M14.4 5.6l-3.6 4.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
};
const LABELS: Record<'gold' | 'wood' | 'food', string> = localizedRecord(
  { gold: 'gold', wood: 'wood', food: 'food' },
  { gold: 'kultaa', wood: 'puuta', food: 'ruokaa' },
);

export function icon(name: IconName): HTMLElement {
  const el = h('span', { class: 'kuvake', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16">${SHAPES[name]}</svg>`;
  return el;
}

const TOOLS: Record<UpgradeKind | ResearchKind, string> = {
  weapons: `<path d="M12.8 1.6l1.6 1.6-7 8-2.6-2.6z" fill="#dfe4e6" ${INK}/><path d="M3.4 8.2l4.4 4.4M5 11l-2.9 2.9" fill="none" stroke="#3b2a1a" stroke-width="2" stroke-linecap="round"/>`,
  armor: `<path d="M8 1.6c1.9 1.3 3.8 1.8 5.6 1.8 0 5.4-1.5 9-5.6 11-4.1-2-5.6-5.6-5.6-11 1.8 0 3.7-.5 5.6-1.8z" fill="#b9c3c9" ${INK}/><path d="M8 3.6v8.6M4.4 6.8h7.2" stroke="#3b2a1a" stroke-width="1.1"/>`,
  // Katapultti: runko, pyörät ja heittovarsi, jossa on kivi
  siege: `<path d="M1.6 11.2h12.6" stroke="#3b2a1a" stroke-width="3" stroke-linecap="round"/><path d="M1.8 11.2h12.2" stroke="#a8743f" stroke-width="1.5" stroke-linecap="round"/><path d="M7.200 11l1.600-5.800 1.800 5.800" fill="none" stroke="#3b2a1a" stroke-width="1.500" stroke-linejoin="round"/><path d="M11.800 10L4.200 4.400" stroke="#3b2a1a" stroke-width="2" stroke-linecap="round"/><circle cx="3.900" cy="3.700" r="2.300" fill="#a39a8c" ${INK}/><circle cx="4" cy="12.800" r="1.900" fill="#c99a5b" ${INK}/><circle cx="11.800" cy="12.800" r="1.900" fill="#c99a5b" ${INK}/>`,
  // Jännitetty jousi
  bows: `<path d="M4.200 1.600q9.400 1.200 10.200 10.200" fill="none" stroke="#3b2a1a" stroke-width="3.200" stroke-linecap="round"/><path d="M4.200 1.600q9.400 1.200 10.200 10.200" fill="none" stroke="#b07a3e" stroke-width="1.500" stroke-linecap="round"/><path d="M4.200 1.600L4.600 11.400 14.400 11.800" fill="none" stroke="#3b2a1a" stroke-width=".9" stroke-linejoin="round"/><path d="M2 14L11 5" stroke="#3b2a1a" stroke-width="1.300" stroke-linecap="round"/><path d="M12.800 3.200l-.6 3-2.400-2.400z" fill="#dfe4e6" stroke="#3b2a1a" stroke-width=".9" stroke-linejoin="round"/>`,
  // Kaksi nuolta, joissa on leveä kärki ja punaiset sulat
  arrows: `<path d="M3 13L11.400 4.600M7.600 14.200l5-5" stroke="#3b2a1a" stroke-width="1.500" stroke-linecap="round"/><path d="M14.200 1.800l-1 4.200-3.200-3.200z" fill="#dfe4e6" ${INK}/><path d="M14.800 7l-.8 3.200L11.600 7.800z" fill="#dfe4e6" ${INK}/><path d="M1.400 12.200l2.400-2.400.6 1.800 1.800.6-2.400 2.400-.6-1.800z" fill="#b8432f" ${INK}/>`,
  // Pommi ja palava sytytyslanka
  explosives: `<circle cx="6.8" cy="9.8" r="4.7" fill="#4a4f55" ${INK}/><path d="M4.4 8.6q.6-1.6 2-2" fill="none" stroke="#c9d0d4" stroke-width="1.1" stroke-linecap="round"/><path d="M9.2 4.6l1.9 1.9-1.3 1.2-1.8-1.8z" fill="#8e959c" ${INK}/><path d="M10.4 5.3q.7-2.3 2.5-1.8" fill="none" stroke="#3b2a1a" stroke-width="1.2" stroke-linecap="round"/><path d="M13.2 1l.5 1.4 1.5.2-1.1 1 .4 1.5-1.3-.8-1.4.7.4-1.5-1-1.1 1.5-.1z" fill="#f2a32c" stroke="#9c3d16" stroke-width=".7" stroke-linejoin="round"/>`,
  // Tassunjälki
  beasts: `<path d="M8 8c2.2 0 4.2 2.2 4.2 4.1 0 1.5-1.2 2-2.2 1.8-.8-.1-1.3-.4-2-.4s-1.2.3-2 .4c-1 .2-2.2-.3-2.2-1.8C3.8 10.2 5.8 8 8 8z" fill="#a8693a" ${INK}/><ellipse cx="3.1" cy="7.6" rx="1.3" ry="1.8" fill="#a8693a" ${INK}/><ellipse cx="6.1" cy="4" rx="1.4" ry="2" fill="#a8693a" ${INK}/><ellipse cx="9.9" cy="4" rx="1.4" ry="2" fill="#a8693a" ${INK}/><ellipse cx="12.9" cy="7.6" rx="1.3" ry="1.8" fill="#a8693a" ${INK}/>`,
  // Loitsukirja, jonka kannessa on silmä
  forbiddenMagic: `<path d="M3 2.2h9.4v11.6H4.2C3.4 13.8 3 13.2 3 12.6z" fill="#6b3f8f" ${INK}/><path d="M3.2 12.4c0-.8.5-1.2 1.2-1.2h8" fill="none" stroke="#f1e3bd" stroke-width="1.5"/><path d="M4.9 6.6q2.9-3 5.8 0-2.9 3-5.8 0z" fill="#f1e3bd" stroke="#3b2a1a" stroke-width=".9" stroke-linejoin="round"/><circle cx="7.8" cy="6.6" r="1.1" fill="#b8432f" stroke="#3b2a1a" stroke-width=".6"/>`,
  // Purjelaiva, jossa on tykkiluukut
  heavyShips: `<path d="M1.4 9.4h13.2l-2 4.3H3.6z" fill="#9a6437" ${INK}/><path d="M7.8 9.2V1.6" stroke="#3b2a1a" stroke-width="1.4"/><path d="M8.6 2.2c3 .6 4.2 2.7 4 5.4H8.6z" fill="#f1e3bd" ${INK}/><path d="M7 3.2C4.8 4 3.7 5.5 3.5 7.6H7z" fill="#f1e3bd" ${INK}/><path d="M5 11.4h1M7.8 11.4h1M10.6 11.4h1" stroke="#2a1c10" stroke-width="1.5"/>`,
  // Sukelluskypärä
  diving: `<path d="M3.2 12.4c0-1.2.5-1.6 1-2.2C3.4 5 5 2 8 2s4.6 3 3.8 8.2c.5.6 1 1 1 2.2 0 1-2 1.6-4.8 1.6s-4.8-.6-4.8-1.6z" fill="#c98b3a" ${INK}/><circle cx="8" cy="6.9" r="2.7" fill="#7cc3e0" ${INK}/><path d="M8 4.3v5.2M5.4 6.9h5.2" stroke="#3b2a1a" stroke-width=".7"/><path d="M4.4 10.9q3.6 1.4 7.2 0" fill="none" stroke="#3b2a1a" stroke-width="1"/>`,
};
/** Piirrosten osoitteet. Jos kuvaa ei ole, nappi näkyy ilman sitä. */
const picture = (src: string): HTMLElement | null => (src ? h('img', { class: 'kuva', src, alt: '', draggable: 'false' }) : null);
export const unitPicture = (k: UnitKind, f: Faction): HTMLElement | null => picture(unitIcon(k, f));
/** Yksiköiden kuvat riviin vasta, kun rivi tulee ensi kerran näkyviin: piilossa oleva valikko ei hidasta sivun avausta. */
export function unitPictureRow(kinds: readonly UnitKind[], f: Faction): HTMLElement {
  const row = h('span', { class: 'kuvat' });
  new IntersectionObserver((entries, watcher) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    watcher.disconnect();
    row.append(...kinds.map((k) => unitPicture(k, f)).filter((e) => e !== null));
  }).observe(row);
  return row;
}
export const buildingPicture = (k: BuildingKind, f: Faction): HTMLElement | null => picture(buildingIcon(k, f));
export function productPicture(k: ProductKind, f: Faction): HTMLElement | null {
  if (isBuildingUpgrade(k)) return buildingPicture(k, f);
  if (!isUpgrade(k) && !isResearch(k)) return unitPicture(k, f);
  const el = h('span', { class: 'kuva', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 16 16">${TOOLS[k]}</svg>`;
  return el;
}

export const magicPicture = (k: MagicIcon): HTMLElement | null => picture(magicIcon(k));

const GROUNDS: Record<number, string> = {
  [T.GRASS]: '<path d="M3 12c.4-2 .2-3-.8-4.6M4.6 12c0-2.200.5-3.600 1.800-5M9.600 12.600c.2-1.600 0-2.600-.8-4M11.400 12.600c0-2 .6-3.200 2-4.400" fill="none" stroke="#4d6132" stroke-width="1.300" stroke-linecap="round"/>',
  [T.FOREST]: `<path d="M8 1.6l4.600 6.800H10l3.400 4.200H2.600L6 8.400H3.400z" fill="#5f7a3c" ${INK}/><path d="M8 12.600v2.400" stroke="#3b2a1a" stroke-width="1.800"/>`,
  [T.MOUNTAIN]: `<path d="M1 13.400L6.200 4l3 4.600 1.800-2.400 4 7.200z" fill="#a39a8c" ${INK}/><path d="M6.200 4l1.600 4-1.400-.6-1.600 1.200z" fill="#f3efe4"/>`,
  [T.WATER]: '<rect x="1" y="1" width="14" height="14" rx="2" fill="#7fa9b5"/><path d="M2.400 6c1.400-1.600 2.800-1.600 4.200 0s2.800 1.600 4.200 0 2.200-1.400 2.800-.8M2.400 10.600c1.400-1.600 2.800-1.600 4.200 0s2.800 1.600 4.200 0 2.200-1.400 2.800-.8" fill="none" stroke="#23434d" stroke-width="1.200" stroke-linecap="round"/>',
  [T.BRIDGE]: `<rect x="1" y="1" width="14" height="14" rx="2" fill="#7fa9b5"/><path d="M1 5h14v6H1z" fill="#a8743f" ${INK}/><path d="M4 5v6M7 5v6M10 5v6M13 5v6" stroke="#3b2a1a" stroke-width="1"/>`,
  [T.UNKNOWN]: '<rect x="1.700" y="1.700" width="12.600" height="12.600" rx="2" fill="#f3e8cc" stroke="#3b2a1a" stroke-width="1.300" stroke-dasharray="2.400 2"/>',
};
export function terrainPicture(t: number): HTMLElement {
  const el = h('span', { class: 'kuva', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 16 16">${GROUNDS[t] ?? ''}</svg>`;
  return el;
}

/** Hinta kuvina ja lukuina. Nollat jäävät pois. lacks = varat, joita on liian vähän: niiden määrä korostetaan. */
export function price(o: Partial<Record<IconName, number>>, lacks: readonly IconName[] = []): HTMLElement {
  const el = h('span', { class: 'hinta' });
  for (const name of ['gold', 'wood', 'food'] as const) {
    const n = o[name];
    if (n) el.append(h('span', { 'data-laji': name, ...(lacks.includes(name) ? { class: 'vajaa' } : {}), 'aria-label': `${n} ${LABELS[name]}` }, icon(name), String(n)));
  }
  return el;
}

/** Valmistusaika: sekunnit ja niiden oikealla puolella pieni kello. label kertoo ruudunlukijalle, mikä aika se on. */
export function duration(seconds: number, label: string): HTMLElement {
  const clock = magicPicture('clock');
  return h('span', { class: 'kesto', 'aria-label': `${label} ${seconds} ${tr('seconds', 'sekuntia')}` }, String(seconds), ...(clock ? [clock] : [' s']));
}

/** Kirjoittaa nappiin syyn, miksi sitä ei voi käyttää: puuttuvat varat kuvina tai lyhyt teksti. */
export function setProblem(el: HTMLElement, note: HTMLElement, problem: Shortage | null): void {
  setAttr(el, 'aria-disabled', String(!!problem));
  const key = problem?.text ?? '';
  if (note.dataset.key === key) return;
  note.dataset.key = key;
  if (!problem) note.replaceChildren();
  else if (problem.lacks.length) note.replaceChildren(tr('Need ', 'Puuttuu '), price(problem.missing));
  else note.replaceChildren(problem.text);
}
