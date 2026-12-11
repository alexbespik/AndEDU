import React, { useEffect, useRef, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { loadPacks, setPackSource, setVoice, useCommissar } from '../src/lib/commissar.js';
import { PageHead } from './ChatRequest.jsx';
import { extensionPackSource, importPack, listPacks, removePack } from './voicePacks.js';

const clipCount = (pack) => Object.values(pack.events).reduce((n, files) => n + files.length, 0);

/** Commissar voice packs kept in this browser: import a pack folder, choose the voice, remove a pack. */
export default function VoicePacks() {
  const commissar = useCommissar();
  const [packs, setPacks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const picker = useRef(null);

  async function refresh() {
    setPacks(await listPacks());
    setPackSource(extensionPackSource);  // drops cached clips of a replaced pack
    await loadPacks(true);
  }

  useEffect(() => {
    let open = true;
    listPacks().then((found) => { if (open) setPacks(found); }, () => {});
    // the folder picker attribute is not in React's list of known props
    picker.current?.setAttribute('webkitdirectory', '');
    return () => { open = false; };
  }, []);

  async function onPick(event) {
    const files = event.target.files;
    if (!files?.length) return;
    setBusy(true);
    setNote(null);
    try {
      const pack = await importPack(files);
      await refresh();
      setNote({ ok: true, text: `Imported “${pack.name}” (${clipCount(pack)} clips).` });
    } catch (failure) {
      setNote({ ok: false, text: failure instanceof Error ? failure.message : 'The pack could not be imported.' });
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  }

  async function onRemove(id) {
    await removePack(id);
    if (commissar.voice === id) setVoice('auto');
    await refresh();
  }

  const current = commissar.voice === 'auto' ? 'commissar' : commissar.voice;
  return (
    <section className="stack">
      <PageHead crumb="commissar" title="Voice packs" />
      <div className="panel stack-sm">
        <p>A voice pack is a folder of recorded clips with a <code>manifest.json</code>, the format &amp;.edu reads
          from <code>content/voice_packs/</code>. Packs stay in this browser; nothing is uploaded. A folder
          named <code>commissar</code> is the Commissar&apos;s own voice.</p>
        <div className="btn-row">
          <label className={`btn btn-primary${busy ? ' is-busy' : ''}`}>
            <Upload size={16} aria-hidden="true" />{busy ? 'Importing…' : 'Import a pack folder'}
            <input ref={picker} type="file" className="visually-hidden" onChange={onPick} disabled={busy} />
          </label>
        </div>
        {note && <p className={`notice ${note.ok ? 'notice-ok' : 'notice-bad'}`} role="status">{note.text}</p>}
      </div>
      {packs.length > 0 ? (
        <ul className="syllabus">
          {packs.map((pack) => (
            <li key={pack.id} className="class-row">
              <span className="class-num" aria-hidden="true">♪</span>
              <div className="stack-sm">
                <h3>{pack.name}</h3>
                <p className="hint">{pack.id} · {clipCount(pack)} clips{pack.summon ? ` · console word “${pack.summon}”` : ''}</p>
              </div>
              <div className="class-actions">
                {current === pack.id
                  ? <span className="status status-ready">In use</span>
                  : <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVoice(pack.id === 'commissar' ? 'auto' : pack.id)}>Use this voice</button>}
                <button type="button" className="btn btn-danger btn-sm" onClick={() => onRemove(pack.id)}>
                  <Trash2 size={14} aria-hidden="true" />Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="hint">No voice packs yet. Without one, Commissar mode changes the look and the tutor's tone but stays silent.</p>}
    </section>
  );
}
