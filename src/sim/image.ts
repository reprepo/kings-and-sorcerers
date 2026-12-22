// Ottelun tilan kuva, jonka voi tallentaa ja avata toisella sivulla (luojan paluu, server/journal.ts). snapshot.ts palauttaa
// tilan samoihin olioihin, mutta uudella sivulla oliot ovat uusia: kuva kirjoitetaan juurista alkaen luetteloksi, ja se avataan
// samalla tavalla luodun ottelun päälle. Vain ne oliot säilyvät samoina, joista simulaation ja tekoälyn funktiot pitävät
// kiinni sulkeumissaan: joissa tai joiden alla on funktio tai luokan olio, sekä pelaajat käsityksineen. Kaikki muu luodaan
// uutena. Tila viittaa nimittäin myös pelin yhteisiin vakioihin (hinnat, loitsujen oletukset), eikä kuva saa kirjoittaa
// niiden päälle.
import { unbindChartBounds } from './chart';
import type { Chart } from './types';

/** Pelkkää dataa: kelpaa IndexedDB:hen sellaisenaan. */
export interface StateImage {
  kinds: Uint8Array;         // jokaisen olion laji (K)
  sizes: Uint32Array;        // olion muoto (objektit), pituus (taulukot, Map ja Set) tai tavutaulukon numero
  tags: Uint8Array;          // arvojen lajit (V) peräkkäin olioiden järjestyksessä
  nums: Float64Array;        // luvut, viitatut oliot ja merkkijonojen numerot samassa järjestyksessä
  words: string[];
  shapes: { keys: string[]; type: string }[]; // objektin kentät ja luokka
  bytes: (Uint8Array | Int32Array | Float64Array | Uint32Array | Int16Array | Uint16Array | Int8Array | Float32Array)[];
}
const enum K { object, array, map, set, typed, frozen }
const enum V { number, ref, word, undefined, null, true, false, code }
type Bag = Record<string, unknown>;
/** Pelaajat ja heidän käsityksensä: ottelun paikka (game.ts) pitää niistä kiinni. */
const PLAYERS = 'players', BELIEF = 'belief';
/** Uuden olion kentistä enintään näin monta tulee JSON.parsesta (V8: vähintään 128 kentän JSON-oliosta tulee hidas). */
const JSON_FIELDS = 120;

const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null;
const kindOf = (o: object): K => ArrayBuffer.isView(o) ? K.typed : Array.isArray(o) ? K.array : o instanceof Map ? K.map : o instanceof Set ? K.set : Object.isFrozen(o) ? K.frozen : K.object;
const typeOf = (o: object): string => { const p: unknown = Object.getPrototypeOf(o); return p === Object.prototype || p === null ? '' : (p as object).constructor.name; };
/** Olion kentät. Laskettu kenttä ei ole tilaa. */
function fieldsOf(o: object): string[] {
  const keys = Object.keys(o);
  for (let i = 0; i < keys.length; i++) {
    const d = Object.getOwnPropertyDescriptor(o, keys[i]!)!;
    if (!('value' in d)) return keys.filter((k) => 'value' in Object.getOwnPropertyDescriptor(o, k)!);
  }
  return keys;
}

/** Kirjoittaa kaiken, mihin juurista pääsee, leveysjärjestyksessä. */
export function takeImage(roots: readonly object[]): StateImage {
  const ids = new Map<object, number>(), all: object[] = [], kinds: number[] = [], sizes: number[] = [], tags: number[] = [], nums: number[] = [];
  const words: string[] = [], wordIds = new Map<string, number>(), shapes: StateImage['shapes'] = [], shapeIds = new Map<string, number>(), bytes: StateImage['bytes'] = [];
  const idOf = (o: object): number => { let id = ids.get(o); if (id === undefined) { id = all.length; ids.set(o, id); all.push(o); } return id; };
  const put = (v: unknown): void => {
    if (typeof v === 'number') { tags.push(V.number); nums.push(v); }
    else if (isObject(v)) { tags.push(V.ref); nums.push(idOf(v)); }
    else if (typeof v === 'string') {
      let id = wordIds.get(v);
      if (id === undefined) { id = words.length; wordIds.set(v, id); words.push(v); }
      tags.push(V.word); nums.push(id);
    } else tags.push(v === undefined ? V.undefined : v === null ? V.null : v === true ? V.true : v === false ? V.false : V.code);
  };
  for (const r of roots) idOf(r);
  for (let i = 0; i < all.length; i++) {
    const o = all[i]!, kind = kindOf(o);
    kinds.push(kind);
    if (kind === K.typed) { sizes.push(bytes.length); bytes.push((o as Uint8Array).slice()); }
    else if (kind === K.array) { sizes.push((o as unknown[]).length); for (const v of o as unknown[]) put(v); }
    else if (kind === K.map) { sizes.push((o as Map<unknown, unknown>).size); for (const [k, v] of o as Map<unknown, unknown>) { put(k); put(v); } }
    else if (kind === K.set) { sizes.push((o as Set<unknown>).size); for (const v of o as Set<unknown>) put(v); }
    else {
      const keys = fieldsOf(o), type = typeOf(o), name = `${type}|${keys.join()}`;
      let id = shapeIds.get(name);
      if (id === undefined) { id = shapes.length; shapeIds.set(name, id); shapes.push({ keys, type }); }
      sizes.push(id);
      for (const k of keys) put((o as Bag)[k]);
    }
  }
  return { kinds: Uint8Array.from(kinds), sizes: Uint32Array.from(sizes), tags: Uint8Array.from(tags), nums: Float64Array.from(nums), words, shapes, bytes };
}

/** Avaa kuvan juurien päälle. Heittää virheen, ennen kuin mikään muuttuu, jos kuva ei sovi tähän otteluun. */
export function openImage(im: StateImage, roots: readonly object[]): void {
  const n = im.kinds.length, made: object[] = new Array<object>(n), live = new Uint8Array(n), claimed = new Set<object>(), protos = new Map<string, object>();
  // Olion arvot alkavat näistä kohdista.
  const tagAt = new Uint32Array(n), numAt = new Uint32Array(n);
  for (let i = 0, t = 0, u = 0; i < n; i++) {
    tagAt[i] = t; numAt[i] = u;
    const k = im.kinds[i]!, size = im.sizes[i]!;
    const count = k === K.typed ? 0 : k === K.map ? 2 * size : k === K.array || k === K.set ? size : im.shapes[size]!.keys.length;
    for (const end = t + count; t < end; t++) if (im.tags[t]! <= V.word) u++;
  }
  const isBag = (i: number): boolean => im.kinds[i] === K.object || im.kinds[i] === K.frozen;
  // Uusi tavallinen olio saa kenttänsä valmiiksi oikeassa järjestyksessä JSON.parsesta. Jos kentät lisättäisiin tyhjään olioon
  // laskettuina avaimina, V8 tekisi noin 12 kentän jälkeen oliosta hitaan hajautustaulun, ja samoin JSON.parse vähintään 128 kentästä
  // (joukoissa on 128 kenttää: askel hidastui luojan paluun jälkeen). Siksi JSON:ssa on enintään 120 kenttää, ja loput lisätään perään.
  const blanks = new Map<number, string>();
  const blank = (shape: number, keys: readonly string[]): object => {
    let json = blanks.get(shape);
    if (json === undefined) { json = `{${keys.slice(0, JSON_FIELDS).map((k) => `${JSON.stringify(k)}:0`).join(',')}}`; blanks.set(shape, json); }
    const o = JSON.parse(json) as Bag;
    for (let k = JSON_FIELDS; k < keys.length; k++) o[keys[k]!] = 0;
    return o;
  };
  /** Käy läpi olion kentät, joissa on toinen olio. */
  const links = (i: number, see: (key: string, to: number) => void): void => {
    const { keys } = im.shapes[im.sizes[i]!]!;
    for (let k = 0, t = tagAt[i]!, u = numAt[i]!; k < keys.length; k++, t++) {
      if (im.tags[t] === V.ref) see(keys[k]!, im.nums[u]!);
      if (im.tags[t]! <= V.word) u++;
    }
  };
  // Oliot, joissa tai joiden alla on funktio tai luokan olio. Luettelo on leveysjärjestyksessä, joten lopusta alkuun riittää yleensä kerran.
  const bound = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!isBag(i)) continue;
    const { keys, type } = im.shapes[im.sizes[i]!]!, t = tagAt[i]!;
    if (type || keys.some((_k, k) => im.tags[t + k] === V.code)) bound[i] = 1;
  }
  for (let more = true; more;) {
    more = false;
    for (let i = n - 1; i >= 0; i--) if (!bound[i] && isBag(i)) links(i, (_key, to) => { if (bound[to] && !bound[i]) { bound[i] = 1; more = true; } });
  }
  const claim = (i: number, o: unknown): void => {
    if (!isBag(i) || !isObject(o) || made[i] || claimed.has(o) || kindOf(o) !== im.kinds[i] || typeOf(o) !== im.shapes[im.sizes[i]!]!.type) return;
    claimed.add(o); made[i] = o; live[i] = 1;
  };
  roots.forEach((r, i) => { claim(i, r); if (!made[i]) throw new Error('Kuva on eri ottelusta.'); });
  // Samat polut samoihin olioihin, samassa järjestyksessä kuin kirjoitettaessa.
  for (let i = 0; i < n; i++) {
    if (!live[i]) continue;
    const o = made[i] as Bag, type = typeOf(o);
    if (type) protos.set(type, Object.getPrototypeOf(o) as object);
    links(i, (key, to) => {
      const old = o[key];
      if (key === PLAYERS && Array.isArray(old) && im.kinds[to] === K.array) for (let k = 0; k < im.sizes[to]!; k++) claim(im.nums[numAt[to]! + k]!, old[k]);
      else if (bound[to] || key === BELIEF) claim(to, old);
    });
  }
  for (let i = 0; i < n; i++) {
    const bag = isBag(i);
    if (live[i] && bag) continue;
    if (!bag) { made[i] = im.kinds[i] === K.typed ? im.bytes[im.sizes[i]!]! : im.kinds[i] === K.array ? [] : im.kinds[i] === K.map ? new Map() : new Set(); continue; }
    const { keys, type } = im.shapes[im.sizes[i]!]!, proto = type ? protos.get(type) : Object.prototype;
    if (!proto) throw new Error(`Kuvassa on tuntematon luokka ${type}.`);
    for (let k = 0; k < keys.length; k++) if (im.tags[tagAt[i]! + k] === V.code) throw new Error(`Kuvassa on funktio kentässä ${keys[k]}.`);
    made[i] = type ? Object.create(proto) as object : blank(im.sizes[i]!, keys);
  }
  for (let i = 0; i < n; i++) {
    let t = tagAt[i]!, u = numAt[i]!;
    const next = (): unknown => {
      switch (im.tags[t++]) {
        case V.number: return im.nums[u++];
        case V.ref: return made[im.nums[u++]!];
        case V.word: return im.words[im.nums[u++]!];
        case V.undefined: return undefined;
        case V.null: return null;
        case V.true: return true;
        default: return false;
      }
    };
    const o = made[i]!, size = im.sizes[i]!;
    switch (im.kinds[i]) {
      case K.typed: break;
      case K.array: for (let k = 0; k < size; k++) (o as unknown[]).push(next()); break;
      case K.map: for (let k = 0; k < size; k++) { const key = next(); (o as Map<unknown, unknown>).set(key, next()); } break;
      case K.set: for (let k = 0; k < size; k++) (o as Set<unknown>).add(next()); break;
      default: {
        if (live[i] && im.kinds[i] === K.frozen) break; // muuttumaton ja samalla polulla: sama olio
        const { keys } = im.shapes[size]!;
        if (live[i]) {
          // Myös kenttien järjestys on tilaa. Väärässä järjestyksessä olevat lisätään uudestaan.
          const had = fieldsOf(o), was = { ...(o as Bag) };
          let same = 0;
          while (same < keys.length && had[same] === keys[same]) same++;
          for (const k of had.slice(same)) delete (o as Bag)[k];
          for (const k of keys) { if (im.tags[t] === V.code) { t++; (o as Bag)[k] = was[k]; } else (o as Bag)[k] = next(); }
        } else for (const k of keys) (o as Bag)[k] = next();
        if ((o as Bag).seenAt instanceof Int32Array && (o as Bag).marks instanceof Map) unbindChartBounds(o as unknown as Chart);
      }
    }
  }
  for (let i = 0; i < n; i++) if (im.kinds[i] === K.frozen && !live[i]) Object.freeze(made[i]);
}
