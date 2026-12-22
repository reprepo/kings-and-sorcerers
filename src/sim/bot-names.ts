// Bottien hauskat nimet. Nimi arvotaan ottelun siemenestä, joten verkkopelissä kaikki näkevät samat nimet,
// ja uusi ottelu tuo uudet nimet. Nimet ovat samat molemmilla kielillä.
import { Rng } from './rng';

export const BOT_NAMES: readonly string[] = [
  'Duck', 'Dung', 'Rook', 'Toad', 'Mole', 'Gnat', 'Slug', 'Bog', 'Moss', 'Grub',
  'Turnip', 'Pickle', 'Badger', 'Crumb', 'Wart', 'Snail', 'Muffin', 'Goose', 'Pudding', 'Ferret',
  'Stump', 'Clod', 'Prawn', 'Leek', 'Weasel', 'Gravy', 'Noodle', 'Biscuit', 'Sprout', 'Mutton',
  'Parsnip', 'Cabbage', 'Ox', 'Newt', 'Lump', 'Crow', 'Herring', 'Sludge', 'Tadpole', 'Burp',
];

/** count eri nimeä siemenen mukaan. taken = ihmispelaajien nimet: samaa nimeä (kirjainkoosta välittämättä) ei arvota botille. */
export function pickBotNames(seed: string, count: number, taken: readonly string[] = []): string[] {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  const pool = BOT_NAMES.filter((n) => !used.has(n.toLowerCase()));
  const rng = new Rng(`${seed}/botnames`), out: string[] = [];
  for (let i = 0; i < count; i++) {
    if (!pool.length) { out.push(`${BOT_NAMES[i % BOT_NAMES.length]} ${Math.floor(i / BOT_NAMES.length) + 2}`); continue; }
    out.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
  }
  return out;
}

/** Botin nimi ottelussa: vaikeustaso perässä, jotta sen tunnistaa. Taso on kieletön, ja shownName (i18n.ts) kääntää sen näytölle. */
export const botTitle = (name: string, level: 'easy' | 'normal' | 'hard'): string => `${name} (${level})`;
