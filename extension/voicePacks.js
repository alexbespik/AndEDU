// Commissar voice packs in the extension: the student imports a pack folder (recorded clips plus manifest.json, the
// format voice_packs.py reads), the clips are kept in chrome.storage.local, and commissar.js plays them through
// setPackSource. Packs are never bundled with the extension. The checks mirror voice_packs.py.

export const EVENTS = ['on', 'off', 'tab', 'quizPass', 'quizFail', 'reward', 'streak', 'streakRisk', 'reviewDue',
  'quizStart', 'quizWin', 'quizLose', 'desert'];
const PACK_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/;
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}\.(mp3|ogg|wav|m4a|webm)$/;
const SUMMON_RE = /^[a-z]{3,20}$/;
const RESERVED_WORDS = new Set(['help', 'voices', 'voice', 'rough', 'mute', 'unmute', 'clear', 'exit', 'yarrik', 'auto']);
const MEDIA = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', webm: 'audio/webm' };
export const MAX_CLIPS_PER_EVENT = 200;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 256 * 1024;
export const MAX_PACK_BYTES = 60 * 1024 * 1024;

const INDEX = 'andedu:voices';
const clipKey = (id, file) => `andedu:voiceclip:${id}:${file}`;

/**
 * Checks a pack folder. `entries` are [{path: 'pack/file.mp3', size}] (a folder picker's webkitRelativePath), and
 * `manifestText` is the folder's manifest.json. Returns {id, name, summon?, events, files} with only the clips that
 * exist directly in the folder, or throws an Error the student can read.
 */
export function checkPack(entries, manifestText) {
  const root = entries[0]?.path.split('/')[0] ?? '';
  const id = root.toLowerCase();
  if (!PACK_RE.test(id)) throw new Error('The folder name must be lowercase letters, digits, - or _ (for example "commissar").');
  if (typeof manifestText !== 'string') throw new Error('The folder has no manifest.json.');
  if (manifestText.length > MAX_MANIFEST_BYTES) throw new Error('manifest.json is too large.');
  let data;
  try {
    data = JSON.parse(manifestText);
  } catch {
    throw new Error('manifest.json is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || !data.events || typeof data.events !== 'object' || Array.isArray(data.events)) {
    throw new Error('manifest.json needs an "events" object.');
  }
  // only plain audio files directly inside the pack folder count
  const sizes = new Map(entries.filter((e) => e.path.split('/').length === 2).map((e) => [e.path.split('/')[1], e.size]));
  const events = {};
  const files = new Set();
  for (const event of EVENTS) {
    const listed = data.events[event];
    if (!Array.isArray(listed)) continue;
    const ok = listed.slice(0, MAX_CLIPS_PER_EVENT).filter((f) => typeof f === 'string' && FILE_RE.test(f) && !f.includes('..')
      && sizes.has(f) && sizes.get(f) <= MAX_FILE_BYTES);
    if (ok.length) {
      events[event] = ok;
      ok.forEach((f) => files.add(f));
    }
  }
  if (!files.size) throw new Error('No clip listed in manifest.json was found in the folder.');
  const total = [...files].reduce((n, f) => n + sizes.get(f), 0);
  if (total > MAX_PACK_BYTES) throw new Error('The pack is larger than 60 MB.');
  const pack = { id, name: String(data.name || id).slice(0, 60), events, files: [...files] };
  if (typeof data.summon === 'string' && SUMMON_RE.test(data.summon) && !RESERVED_WORDS.has(data.summon)) pack.summon = data.summon;
  return pack;
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(',') + 1));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function listPacks() {
  const { [INDEX]: packs } = await chrome.storage.local.get(INDEX);
  return Array.isArray(packs) ? packs : [];
}

/** Imports the files of one folder (an <input webkitdirectory> FileList); replaces a pack with the same id. */
export async function importPack(fileList) {
  const all = [...fileList];
  const entries = all.map((f) => ({ path: f.webkitRelativePath || f.name, size: f.size }));
  const manifest = all.find((f) => (f.webkitRelativePath || '').split('/').length === 2 && f.name === 'manifest.json');
  if (manifest && manifest.size > MAX_MANIFEST_BYTES) throw new Error('manifest.json is too large.');
  const pack = checkPack(entries, manifest ? await manifest.text() : undefined);
  const byName = new Map(all.filter((f) => (f.webkitRelativePath || '').split('/').length === 2).map((f) => [f.name, f]));
  const clips = {};
  for (const name of pack.files) clips[clipKey(pack.id, name)] = await toBase64(byName.get(name));
  await removePack(pack.id);
  const { files: _files, ...meta } = pack;
  await chrome.storage.local.set({ ...clips, [INDEX]: [...(await listPacks()).filter((p) => p.id !== pack.id), { ...meta, files: pack.files }] });
  return meta;
}

export async function removePack(id) {
  const packs = await listPacks();
  const old = packs.find((p) => p.id === id);
  if (!old) return;
  await chrome.storage.local.remove((old.files || []).map((f) => clipKey(id, f)));
  await chrome.storage.local.set({ [INDEX]: packs.filter((p) => p.id !== id) });
}

/** The commissar.js pack source backed by this store. */
export const extensionPackSource = {
  list: () => listPacks().then((packs) => packs.map(({ files: _files, ...meta }) => meta)),
  async clip(pack, file) {
    const key = clipKey(pack.id, file);
    const { [key]: data } = await chrome.storage.local.get(key);
    if (typeof data !== 'string') throw new Error('missing clip');
    const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
    return new Blob([bytes], { type: MEDIA[file.split('.').pop()] });
  },
  silentWithoutPack: true,
};
