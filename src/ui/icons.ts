// Resurssien pienet kuvat ja hintamerkinnät.
import { h, setAttr } from './dom';
import type { Shortage } from './economy';

export type IconName = 'gold' | 'wood' | 'food';
const INK = 'stroke="#3b2a1a" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"';
const SHAPES: Record<IconName, string> = {
  gold: `<circle cx="8" cy="8" r="6.2" fill="#e2ad2b" ${INK}/><path d="M5 10.2V6.4l1.6 1.3L8 5.3l1.4 2.4L11 6.4v3.8z" fill="#fbe9a6" stroke="#7a5510" stroke-width=".8" stroke-linejoin="round"/>`,
  wood: `<path d="M4 4.6h8.2a3.4 3.4 0 0 1 0 6.8H4z" fill="#9a6437" ${INK}/><path d="M7.5 7h4M8.5 9.3h3.2" stroke="#5d3a1c" stroke-width="1" stroke-linecap="round"/><ellipse cx="4" cy="8" rx="2.5" ry="3.4" fill="#e6c48f" ${INK}/><ellipse cx="4" cy="8" rx=".9" ry="1.4" fill="none" stroke="#8a5c30" stroke-width=".8"/>`,
  food: `<path d="M2 10.2C2 6 5 3.6 8 3.6s6 2.4 6 6.6c0 1.2-.8 2-2 2H4c-1.2 0-2-.8-2-2z" fill="#d39a4e" ${INK}/><path d="M5.2 8.6l1.3-2M8 8.3l1-2.2M10.8 8.6l.7-1.7" stroke="#6b4218" stroke-width="1.1" stroke-linecap="round"/>`,
};
const LABELS: Record<IconName, string> = { gold: 'kultaa', wood: 'puuta', food: 'ruokaa' };

export function icon(name: IconName): HTMLElement {
  const el = h('span', { class: 'kuvake', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16">${SHAPES[name]}</svg>`;
  return el;
}

/** Hinta kuvina ja lukuina. Nollat jäävät pois. */
export function price(o: Partial<Record<IconName, number>>): HTMLElement {
  const el = h('span', { class: 'hinta' });
  for (const name of ['gold', 'wood', 'food'] as const) {
    const n = o[name];
    if (n) el.append(h('span', { 'data-laji': name, 'aria-label': `${n} ${LABELS[name]}` }, icon(name), String(n)));
  }
  return el;
}

/** Kirjoittaa nappiin syyn, miksi sitä ei voi käyttää: puuttuvat varat kuvina tai lyhyt teksti. */
export function setProblem(el: HTMLElement, note: HTMLElement, problem: Shortage | null): void {
  setAttr(el, 'aria-disabled', String(!!problem));
  const key = problem?.text ?? '';
  if (note.dataset.key === key) return;
  note.dataset.key = key;
  if (!problem) note.replaceChildren();
  else if (problem.lacks.length) note.replaceChildren('Puuttuu ', price(problem.missing));
  else note.replaceChildren(problem.text);
}
