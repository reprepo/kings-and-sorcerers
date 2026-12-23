// Valikkojen testisivu ilman elävää taustaa ja palvelinta: aukeaa heti myös koneella, jolla ei ole näytönohjainta.
// Osoitteen valinnat: ?lang=fi|en  &view=alku|verkko  &room=<nimi alla olevasta listasta>  &error=<palvelimen virheen avain, esim. notReady>
// window.valikot: menu, online, lobby.set(patch) vaihtaa aulan tilan, calls (aulan kutsut)
import '@fontsource/im-fell-english/latin-400.css';
import '../src/ui/style.css';
import { netErrorText, setLang } from '../src/i18n';
import type { LobbyClient, LobbyState } from '../src/net/client';
import type { RoomView, SeatView } from '../src/net/protocol';
import { ensureInkFilters } from '../src/ui/ink';
import { OnlineMenu } from '../src/ui/lobby';
import { StartMenu } from '../src/ui/menus';
import { loadSettings, type Settings } from '../src/ui/settings';

const q = new URLSearchParams(location.search), ui = document.getElementById('ui')!;
let settings: Settings = { ...loadSettings(), language: q.get('lang') === 'en' ? 'en' : 'fi' };
setLang(settings.language);
ensureInkFilters();
document.body.style.background = '#55692f';

const seat = (o: Partial<SeatView>): SeatView => ({ team: 0, kind: 'human', name: '', faction: 'brute', level: null, ready: false, connected: true, host: false, ...o });
const LONG = 'Maximilian Pitkänimi XX'; // lähellä nimen enimmäispituutta
const base: RoomView = {
  code: 'KQWZM', phase: 'lobby', mode: 'duel', modes: ['duel', 'teams', 'ffa'], ai: true, speed: 1, mapKind: 'classic', mapSize: 'medium', teamSpawn: 'sides',
  seasons: true, dayNight: true, seats: [seat({ name: 'Aino', host: true, ready: true }), seat({ team: 1, kind: 'open', faction: 'noble' })], you: 0, customSeed: false, seed: null,
};
const teams: SeatView[] = [
  seat({ name: LONG, host: true, ready: true }), seat({ name: 'Veikko' }), seat({ kind: 'ai', name: 'AI', level: 'hard', ready: true, faction: 'noble' }),
  seat({ team: 1, name: 'Ulla Uusi', ready: true, faction: 'noble' }), seat({ team: 1, name: LONG, connected: false }), seat({ team: 1, kind: 'ai', name: 'AI', level: 'easy', ready: true }),
];
const chat: LobbyState['chat'] = [
  { id: 1, seat: 0, name: LONG, text: 'Hei kaikki! Aloitetaan, kun Veikko on valmis.' }, { id: 2, seat: 1, name: 'Veikko', text: 'Hetki vielä, vaihdan puolta.' },
  { id: 3, seat: 3, name: 'Ulla Uusi', text: 'Pelataanko tällä kertaa saaristossa vai mantereella? Minulle käy kumpi vain, mutta isompi kartta olisi mukava.' },
];
const online = (room: RoomView, o: Partial<LobbyState> = {}): Partial<LobbyState> => ({ connection: 'online', room, ...o });
const ROOMS: Record<string, Partial<LobbyState>> = {
  duel: online(base),
  duelGuest: online({ ...base, seats: [base.seats[0]!, seat({ team: 1, name: 'Veikko', faction: 'noble' })], you: 1 }, { chat: chat.slice(0, 2) }),
  teams: online({ ...base, mode: 'teams', mapSize: 'large', seats: teams }, { chat }),
  teamsGuest: online({ ...base, mode: 'teams', mapSize: 'large', seats: teams, you: 1 }, { chat }),
  teamsOpen: online({ ...base, mode: 'teams', seats: [teams[0]!, seat({ kind: 'open' }), seat({ team: 1, kind: 'open' }), seat({ team: 1, kind: 'closed' })] }),
  ffa: online({ ...base, mode: 'ffa', mapKind: 'archipelago', mapSize: 'large', seats: [teams[0]!, teams[1]!, teams[2]!, seat({ kind: 'open' }), seat({ kind: 'open' }), seat({ kind: 'closed' })] }, { chat }),
  rematch: online({ ...base, phase: 'over', seats: [seat({ name: 'Aino', host: true }), seat({ team: 1, name: 'Veikko', faction: 'noble', ready: true })] },
    { end: { result: 'won', reason: 'king', by: null, seed: 'abc123' }, chat: chat.slice(0, 2) }),
  retrying: online({ ...base, seats: [base.seats[0]!, seat({ team: 1, name: 'Veikko', faction: 'noble' })] }, { connection: 'retrying' }),
  connecting: { connection: 'connecting' },
  lost: { connection: 'retrying', hostAway: true },
  restoring: online({ ...base, phase: 'match' }, { status: { paused: null, waiting: [], pausesLeft: 0, restoring: 0.42 } }),
};

const calls: { name: string; args: unknown[] }[] = [];
let state: LobbyState = { connection: 'off', room: null, game: null, status: null, eliminated: null, end: null, matchPlayers: null, spectatorAllowed: null, chat: [], error: null, hostAway: false, hostQuiet: false };
const known: Record<string, unknown> = {
  get state() { return state; },
  canResume: false,
  set(patch: Partial<LobbyState>) { state = { ...state, ...patch }; onlineMenu.update(state); },
};
// Muut aulan kutsut vain kirjataan.
const lobby = new Proxy(known, { get: (o, k: string) => (k in o ? o[k] : (...args: unknown[]) => { calls.push({ name: k, args }); }) }) as unknown as LobbyClient & { set(p: Partial<LobbyState>): void };

const save = (s: Settings): void => {
  const lang = s.language !== settings.language;
  settings = s;
  if (lang) { setLang(s.language); menu.sync(s); menu.retranslate(); onlineMenu.retranslate(s); }
};
const go = (toOnline: boolean): void => { menu.el.hidden = toOnline; if (toOnline) onlineMenu.open(settings, ''); else { onlineMenu.el.hidden = true; menu.focus(); } };
const menu = new StartMenu(settings, { onchange: save, onstart: (seed) => calls.push({ name: 'start', args: [seed] }), ontutorial: (...args) => calls.push({ name: 'tutorial', args }), ononline: () => go(true) });
const onlineMenu = new OnlineMenu(lobby, ['cloudflare', 'supabase'], settings, save, () => go(false));
ui.append(menu.el, onlineMenu.el);
menu.setShowcase({ seed: 'a3srcsg' } as Parameters<StartMenu['setShowcase']>[0]);
const room = q.get('room');
go(q.get('view') === 'verkko' || room !== null);
const error = q.get('error') as Parameters<typeof netErrorText>[0] | null;
if (room !== null) lobby.set({ ...(ROOMS[room] ?? ROOMS.duel!), ...(error ? { error: netErrorText(error, 'en') } : {}) }); // palvelin lähettää virheet englanniksi
Object.assign(window, { valikot: { menu, online: onlineMenu, lobby, calls, ROOMS } });
