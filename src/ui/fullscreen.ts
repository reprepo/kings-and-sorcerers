// Selaimen koko näyttö -tila (Fullscreen API). F11 on selaimen oma tila, jota sivu ei näe eikä voi poistaa.
import { tr } from '../i18n';
import { button, setButtonLabel, show } from './dom';

export const FULLSCREEN_KEY = 'F11';
const CLS = 'koko-naytto';

export const fullscreenSupported = (): boolean => typeof document !== 'undefined' && !!document.fullscreenEnabled;
export const isFullscreen = (): boolean => typeof document !== 'undefined' && !!document.fullscreenElement;

/** Pyytää koko näyttöä. Selain sallii sen vain käyttäjän painalluksen jälkeen. */
export function enterFullscreen(): Promise<boolean> {
  if (isFullscreen()) return Promise.resolve(true);
  if (!fullscreenSupported()) return Promise.resolve(false);
  try {
    return document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => true, () => false);
  } catch {
    return Promise.resolve(false);
  }
}

export function exitFullscreen(): Promise<void> {
  if (!isFullscreen()) return Promise.resolve();
  return document.exitFullscreen().catch(() => { /* tila oli jo poistumassa */ });
}

export function toggleFullscreen(): void {
  if (isFullscreen()) void exitFullscreen();
  else void enterFullscreen();
}

// ---- Automaattinen koko näyttö ottelun alkaessa ----

// Näppäimet, joista selain ei anna lupaa koko näyttöön tai jotka se käsittelee itse.
const IGNORED_KEYS = new Set(['Escape', 'F11', 'Shift', 'Control', 'Alt', 'Meta']);
const ACTIVATION_EVENTS = ['keydown', 'mousedown', 'pointerup', 'touchend'] as const;
let pending: ((e: Event) => void) | null = null;

/** Lopettaa odottavan koko näyttö -pyynnön (esim. kun ottelusta poistutaan). */
export function cancelAutoFullscreen(): void {
  if (!pending) return;
  for (const t of ACTIVATION_EVENTS) removeEventListener(t, pending, true);
  pending = null;
}

/**
 * Siirtyy koko näyttöön ottelun alkaessa. Jos selain ei vielä anna lupaa
 * (verkkopeli alkaa toisen pelaajan painalluksesta), yritetään uudestaan
 * seuraavasta painalluksesta.
 */
export function autoFullscreen(): void {
  cancelAutoFullscreen();
  if (isFullscreen() || !fullscreenSupported()) return;
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  if (activation && !activation.isActive) { waitForGesture(); return; }
  void enterFullscreen().then((ok) => { if (!ok) waitForGesture(); });
}

function waitForGesture(): void {
  cancelAutoFullscreen();
  const handler = (e: Event): void => {
    if (e instanceof KeyboardEvent && IGNORED_KEYS.has(e.key)) return;
    if (pending !== handler) return;
    if (isFullscreen()) { cancelAutoFullscreen(); return; }
    void enterFullscreen().then((ok) => { if (ok && pending === handler) cancelAutoFullscreen(); });
  };
  pending = handler;
  for (const t of ACTIVATION_EVENTS) addEventListener(t, handler, true);
}

// ---- Nappi ----

const label = (): string => isFullscreen() ? tr('Exit fullscreen', 'Poistu koko näytöstä') : tr('Fullscreen', 'Koko näyttö');

const sync = (b: HTMLButtonElement): void => setButtonLabel(b, label(), FULLSCREEN_KEY);

let listening = false;

/** Koko näyttö -vaihtokytkin. Teksti päivittyy, kun tila vaihtuu mistä tahansa syystä (myös Esc). */
export function fullscreenButton(): HTMLButtonElement {
  if (!listening && typeof document !== 'undefined') {
    listening = true;
    document.addEventListener('fullscreenchange', () => {
      for (const b of document.querySelectorAll<HTMLButtonElement>(`button.${CLS}`)) sync(b);
    });
  }
  const b = button(label(), () => toggleFullscreen(), {
    key: FULLSCREEN_KEY, cls: CLS,
    help: tr('Shows the game on the whole screen.', 'Näyttää pelin koko näytöllä.'),
  });
  sync(b);
  show(b, fullscreenSupported());
  return b;
}
