// Huoneen luojan ottelun tallennus selaimeen, jotta vahingossa suljettu sivu voi palata samaan otteluun (server/journal.ts).
// Tallennus on IndexedDB:ssä, koska luojan palvelin pyörii Web Workerissa, jossa localStoragea ei ole. Syötteet kirjoitetaan
// joka askeleen jälkeen paloina, ja jokaisen palan kanssa samassa tapahtumassa askel, johon asti kirjaus on ehjä. Kesken olevan
// kirjoituksen aikana kertyneet askeleet kirjoitetaan yhtenä palana sen valmistuttua, joten kirjoituksia ei kasaannu jonoon.
import type { ClockState, Journal, JournalEntry, JournalState, MatchRecord, SavedImage, SavedMatch } from '../server/journal';
import { HOST_RETURN_MS } from './protocol';
import type { OnlineServer } from './servers';

declare const __PELI_VERSIO__: string | undefined;
/** Pelin versio. Kirjaus toistuu samana vain samalla koodilla, joten toisen version tallennusta ei palauteta. */
export const BUILD: string = typeof __PELI_VERSIO__ === 'string' ? __PELI_VERSIO__ : 'kehitys';

const FLUSH_MS = 1_000;          // tallennus myös ilman askelia (tauko, odotus), jotta aika ja kello pysyvät tuoreina
const TOUCH_MS = 30_000;       // palautuksen aikana tallennuksen aika uudistetaan näin usein, jottei se vanhene kesken pitkän toiston
const MAX_ENTRIES = 200_000; // tätä pidempää kirjausta ei säilytetä (noin 20 Mt), eikä luoja voi silloin palata

/** Tallennuksen tiedot. Kirjauspalat ovat erikseen. */
export interface SaveMeta {
  id: string;
  build: string;
  savedAt: number;           // Date.now() viimeisessä tallennuksessa
  tick: number;              // askel, johon asti kirjaus on ehjä
  check: string;             // ottelun tilan tunniste tuolla askeleella
  clock?: ClockState;        // tauot ja odotusajat
  seq: number;               // seuraavan kirjauspalan numero
  count: number;             // kirjattuja syötteitä
  server: OnlineServer;
  key: string;               // Cloudflare-välittäjän luoja-avain, jolla sama koodi saadaan takaisin
  token: string;             // luojan oma paikka huoneessa
  record: MatchRecord;
}
export interface SaveDb {
  /** Kirjoittaa tiedot ja palan yhdessä: kesken jäänyt kirjoitus ei jätä ristiriitaista tallennusta. */
  write(meta: SaveMeta, chunk: { seq: number; entries: JournalEntry[] } | null, image?: SavedImage | null): Promise<void>;
  load(id: string): Promise<{ meta: SaveMeta; entries: JournalEntry[]; image?: SavedImage } | null>;
  list(): Promise<SaveMeta[]>;
  remove(id: string): Promise<void>;
}
/** Mitä luojan palvelin tarvitsee tallennukseen. restore = sivu avattiin uudestaan, ja tallennettu ottelu palautetaan. */
export interface HostSave { id: string; restore: boolean; db: SaveDb }
export interface SaveJournal extends Journal {
  /** Lukee tallennuksen palautusta varten. null = ei ole tai se on toisen version. */
  load(): Promise<(SavedMatch & { meta: SaveMeta }) | null>;
}

const randomHex = (n: number): string => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
export const newSaveId = (): string => randomHex(8);
const tokenOf = (r: MatchRecord): string => { const s = r.room.seats[r.room.host]; return s?.kind === 'human' ? s.token : ''; };

/** Kirjanpito tallennuspaikkaan. Hub kutsuu tätä (journal.ts). */
export function createSaveJournal(db: SaveDb, id: string, net: { server: OnlineServer; key: () => string }, flushMs = FLUSH_MS): SaveJournal {
  let record: MatchRecord | null = null, state: (() => JournalState) | null = null;
  let picture: SavedImage | null = null; // seuraavan tallennuksen kuva
  let pictures = true;                   // false = kuvat eivät mahdu tallennuspaikkaan, ja pelkkä kirjaus riittää
  let pending: JournalEntry[] = [], seq = 0, count = 0, ok = false;
  let held = false; // palvelin sammui yhteyden katkettua: tallennus jää ennalleen, eikä siihen enää kirjoiteta
  let timer: ReturnType<typeof setInterval> | null = null;
  let chain: Promise<void> = Promise.resolve();
  let writing = false, again = false; // kirjoitus on kesken / sen aikana pyydettiin uutta
  const stop = (): void => {
    ok = false;
    touch = null;
    pending = []; picture = null;
    writing = again = false;
    if (timer) { clearInterval(timer); timer = null; }
  };
  /** Kirjoitukset järjestyksessä. Epäonnistunut kirjoitus lopettaa tallennuksen: puutteellinen kirjaus ei kelpaa. */
  const queue = (job: () => Promise<void>): void => {
    chain = chain.then(job).catch((e: unknown) => {
      if (ok) console.warn('Ottelun tallennus epäonnistui, joten luoja ei voi palata siihen:', e);
      stop();
      return db.remove(id).catch(() => { /* ei voi mitään */ });
    });
  };
  let touch: (() => void) | null = null; // palautus on kesken: tallennus säilyy ennallaan, vain aika uudistuu
  /**
   * Kirjoittaa kertyneet syötteet ja tilan. Jos edellinen kirjoitus on vielä kesken, tämä tehdään sen valmistuttua
   * silloisella tilalla: tallennus on aina yhden tapahtuman verran ehjä, eikä hidas levy kasaa kirjoituksia jonoon.
   */
  const write = (): void => {
    if (ok && touch && !state) { touch(); return; }
    if (!ok || !record || !state) return;
    if (writing) { again = true; return; }
    const st = state(), entries = pending, rec = record, im = picture;
    pending = []; picture = null;
    const chunk = entries.length > 0 ? { seq: seq++, entries } : null;
    const meta: SaveMeta = { id, build: BUILD, savedAt: Date.now(), tick: st.tick, check: st.check, ...(st.clock ? { clock: st.clock } : {}), seq, count, server: net.server, key: net.key(), token: tokenOf(rec), record: rec };
    writing = true;
    queue(async () => {
      if (!ok) return; // tallennus lopetettiin ennen vuoroa
      let saved = false;
      if (im && pictures) {
        try { await db.write(meta, chunk, im); saved = true; } catch (e) { pictures = false; console.warn('Ottelun kuva ei tallentunut, joten paluu toistaa ottelun alusta tai edellisestä kuvasta:', e); }
      }
      if (!saved) await db.write(meta, chunk);
      writing = false;
      if (again) { again = false; write(); }
    });
  };
  const flush = (): void => { if (!held) write(); };
  const tick = (): void => { if (timer) clearInterval(timer); timer = setInterval(flush, flushMs); };
  return {
    get live() { return ok && !held; },
    begin(rec, st) {
      stop();
      held = false;
      record = rec; state = st; seq = 0; count = 0; ok = true;
      queue(() => db.remove(id)); // edellisen ottelun palat pois
      flush();
      tick();
    },
    resume(st) {
      if (!record || held) return;
      state = st; ok = true; touch = null;
      flush();
      tick();
    },
    add(e) {
      if (!ok || !state || held) return;
      pending.push(e);
      if (++count > MAX_ENTRIES) { stop(); queue(() => db.remove(id)); }
    },
    image(im) {
      if (!ok || !state || !pictures) return;
      picture = im;
      flush();
    },
    flush,
    keep() {
      if (held) return;
      if (timer) { clearInterval(timer); timer = null; }
      write(); // viimeiset syötteet talteen (palautuksen aikana vain aika uudistuu)
      touch = null;
      held = true;
    },
    end() {
      const was = record !== null;
      stop();
      record = state = null;
      if (was) queue(() => db.remove(id));
    },
    async load() {
      const got = await db.load(id);
      if (!got || got.meta.build !== BUILD) return null;
      held = false;
      record = got.meta.record; seq = got.meta.seq; count = got.meta.count; state = null;
      ok = true; // tallennus on ehjä, vaikka ottelu vasta palautuu: sivun sulkeutuessa luoja voi palata yhä
      // Paluuaika alkaa alusta. Poistettua tallennusta ei kirjoiteta takaisin.
      touch = () => queue(async () => { if ((await db.list()).some((m) => m.id === id)) await db.write({ ...got.meta, savedAt: Date.now() }, null); });
      touch();
      if (timer) clearInterval(timer);
      timer = setInterval(() => touch?.(), TOUCH_MS);
      return { record: got.meta.record, entries: got.entries, tick: got.meta.tick, check: got.meta.check, ...(got.meta.clock ? { clock: got.meta.clock } : {}), ...(got.image ? { image: got.image } : {}), meta: got.meta };
    },
  };
}

/** Tallennuspaikka muistissa (testit, ja selain ilman IndexedDB:tä ei tallenna mitään pysyvää). */
export function memorySaveDb(): SaveDb & { metas: Map<string, SaveMeta> } {
  const metas = new Map<string, SaveMeta>(), chunks = new Map<string, Map<number, JournalEntry[]>>(), images = new Map<string, SavedImage>();
  const copy = <T>(v: T): T => structuredClone(v);
  return {
    metas,
    async write(meta, chunk, image) {
      if (image) images.set(meta.id, copy(image));
      if (chunk) { const of = chunks.get(meta.id) ?? new Map<number, JournalEntry[]>(); of.set(chunk.seq, copy(chunk.entries)); chunks.set(meta.id, of); }
      metas.set(meta.id, copy(meta));
    },
    async load(id) {
      const meta = metas.get(id);
      if (!meta) return null;
      const of = chunks.get(id) ?? new Map<number, JournalEntry[]>();
      const entries = [...of].filter(([n]) => n < meta.seq).sort((a, b) => a[0] - b[0]).flatMap(([, e]) => copy(e));
      const image = images.get(id);
      return { meta: copy(meta), entries, ...(image ? { image: copy(image) } : {}) };
    },
    async list() { return [...metas.values()].map(copy); },
    async remove(id) { metas.delete(id); chunks.delete(id); images.delete(id); },
  };
}

const DB_NAME = 'peli-isanta', META = 'ottelut', LOG = 'kirjaus';

/** Selaimen IndexedDB. Toimii myös Web Workerissa. */
export function idbSaveDb(factory: IDBFactory | undefined = globalThis.indexedDB): SaveDb {
  let opening: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => (opening ??= new Promise<IDBDatabase>((ok, no) => {
    if (!factory) { no(new Error('Selaimessa ei ole IndexedDB:tä.')); return; }
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => { const d = req.result; d.createObjectStore(META, { keyPath: 'id' }); d.createObjectStore(LOG); };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error ?? new Error('IndexedDB ei auennut.'));
  }).catch((e: unknown) => { opening = null; throw e; }));
  const run = async (mode: IDBTransactionMode, work: (meta: IDBObjectStore, log: IDBObjectStore) => void): Promise<void> => {
    const d = await open();
    await new Promise<void>((ok, no) => {
      const t = d.transaction([META, LOG], mode);
      t.oncomplete = () => ok();
      t.onerror = () => no(t.error ?? new Error('IndexedDB-kirjoitus epäonnistui.'));
      t.onabort = () => no(t.error ?? new Error('IndexedDB-kirjoitus keskeytyi.'));
      work(t.objectStore(META), t.objectStore(LOG));
    });
  };
  const imageKey = (id: string): IDBValidKey => [id, 'kuva']; // kirjauspalojen numeroiden ulkopuolella
  const range = (id: string): IDBKeyRange => IDBKeyRange.bound([id, 0], [id, Infinity]);
  return {
    write: (meta, chunk, image) => run('readwrite', (m, l) => { if (image) l.put(image, imageKey(meta.id)); if (chunk) l.put(chunk.entries, [meta.id, chunk.seq]); m.put(meta); }),
    async load(id) {
      let meta: SaveMeta | undefined, keys: IDBValidKey[] = [], values: JournalEntry[][] = [], image: SavedImage | undefined;
      await run('readonly', (m, l) => {
        const a = m.get(id), b = l.getAllKeys(range(id)), c = l.getAll(range(id)), d = l.get(imageKey(id));
        d.onsuccess = () => { image = d.result as SavedImage | undefined; };
        a.onsuccess = () => { meta = a.result as SaveMeta | undefined; };
        b.onsuccess = () => { keys = b.result; };
        c.onsuccess = () => { values = c.result as JournalEntry[][]; };
      });
      if (!meta) return null;
      const limit = meta.seq, entries: JournalEntry[] = [];
      values.forEach((v, i) => { if ((keys[i] as [string, number])[1] < limit) for (const e of v) entries.push(e); }); // avaimen mukaan järjestyksessä
      return { meta, entries, ...(image ? { image } : {}) };
    },
    async list() {
      let all: SaveMeta[] = [];
      await run('readonly', (m) => { const r = m.getAll(); r.onsuccess = () => { all = r.result as SaveMeta[]; }; });
      return all;
    },
    remove: (id) => run('readwrite', (m, l) => { m.delete(id); l.delete(range(id)); l.delete(imageKey(id)); }),
  };
}

// ---- Yksi luoja kerrallaan ----
// Luojan välilehti pitää lukkoa niin kauan kuin se on auki. Toinen välilehti ei siis ota käynnissä olevaa ottelua itselleen.
interface LockManagerLike {
  request(name: string, cb: () => Promise<void>): Promise<unknown>;
  query(): Promise<{ held?: { name?: string }[] }>;
}
const lockManager = (): LockManagerLike | null => {
  try { return (globalThis.navigator as { locks?: LockManagerLike } | undefined)?.locks ?? null; } catch { return null; }
};
const lockName = (id: string): string => `peli-isanta-${id}`;
/** Pitää lukkoa, kunnes palautettu funktio kutsutaan tai sivu sulkeutuu. */
export function holdHostLock(id: string): () => void {
  const locks = lockManager();
  if (!locks) return () => {};
  let release = (): void => {};
  const held = new Promise<void>((ok) => { release = ok; });
  void locks.request(lockName(id), () => held).catch(() => { /* ei lukkoja */ });
  return () => release();
}
async function heldLocks(): Promise<Set<string>> {
  const locks = lockManager();
  if (!locks) return new Set();
  try { return new Set(((await locks.query()).held ?? []).map((l) => l.name ?? '')); } catch { return new Set(); }
}

/**
 * Tallennettu ottelu, johon luoja voi palata: uusin, jota mikään auki oleva välilehti ei pyöritä ja joka on tuore.
 * Vanhentuneet ja toisen version tallennukset poistetaan.
 */
export async function findResumable(db: SaveDb = idbSaveDb(), now = Date.now(), held?: Set<string>): Promise<SaveMeta | null> {
  const list = await db.list(), busy = held ?? await heldLocks();
  let best: SaveMeta | null = null;
  for (const m of list) {
    if (busy.has(lockName(m.id))) continue;
    if (m.build !== BUILD || now - m.savedAt > HOST_RETURN_MS || !m.token) { void db.remove(m.id).catch(() => {}); continue; }
    if (!best || m.savedAt > best.savedAt) best = m;
  }
  return best;
}
