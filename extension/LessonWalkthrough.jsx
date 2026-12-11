import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward, Sparkles, X } from 'lucide-react';
import prompts from 'virtual:andedu-lesson-prompt';
import { collectAnchors } from '../src/lib/explainAnchors.js';
import { showStep } from '../src/lib/explainFx.js';
import { speak, stopSpeech } from '../src/lib/speech.js';
import { buildWalkthroughPrompt, parseWalkthroughReply } from './lessonServices.js';

function Player({ steps, rootRef, onClose }) {
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState('paused');
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState('');
  const play = useRef(null);
  const step = steps[index];
  const playing = status === 'playing';
  const done = status === 'done';

  useEffect(() => {
    const root = rootRef.current;
    root.classList.add('explain-touring');
    play.current.focus({ preventScroll: true });
    return () => root.classList.remove('explain-touring');
  }, [rootRef]);

  useEffect(() => {
    const el = rootRef.current.querySelector(`[data-explain="${CSS.escape(step.anchor)}"]`);
    return showStep(el, { highlight: step.highlight, animation: step.animation, durationMs: Math.max(2500, step.say.length * 65 / speed) });
  }, [step, rootRef, speed]);

  // Captions work without a voice. Only Play enables narration; a skip or pause cancels even a pending voice lookup.
  useEffect(() => {
    if (!playing) return;
    let stale = false;
    function failed() {
      if (stale) return;
      setError('Local English speech unavailable. Use Previous and Next to read the captions.');
      setStatus('paused');
    }
    function advance() {
      if (stale) return;
      if (index + 1 === steps.length) setStatus('done');
      else setIndex(index + 1);
    }
    speak(step.say, 'en', { rate: 0.95 * speed, isStale: () => stale, onend: advance, onerror: failed })
      .then((result) => { if (!result.ok) failed(); }, failed);
    return () => { stale = true; stopSpeech(); };
  }, [index, playing, speed, step, steps.length]);

  function toggle() {
    setError('');
    if (done) setIndex(0);
    setStatus(playing ? 'paused' : 'playing');
  }
  function go(to) {
    if (done) setStatus('paused');
    setIndex(to);
  }

  return (
    <div className="explain-bar lesson-player" role="region" aria-label="Lesson walkthrough" onKeyDown={(e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && index > 0) go(index - 1);
      if (e.key === 'ArrowRight' && index < steps.length - 1) go(index + 1);
    }}>
      <div className="explain-progress" aria-hidden="true"><span style={{ width: `${100 * (index + 1) / steps.length}%` }} /></div>
      <div className="explain-body">
        <p className="explain-caption" aria-live={playing ? 'off' : 'polite'}>{step.say}</p>
        <div className="explain-meta" role="status">
          <span>{index + 1} / {steps.length}</span>
          <span>{error || (done ? 'Walkthrough complete' : playing ? 'Local English voice' : 'Use Play for local English narration')}</span>
        </div>
      </div>
      <div className="explain-controls">
        <button type="button" className="btn btn-quiet btn-icon" aria-label="Previous step" disabled={!index} onClick={() => go(index - 1)}><SkipBack size={16} /></button>
        <button type="button" ref={play} className="btn btn-primary explain-play" onClick={toggle}
          aria-label={playing ? 'Pause narration' : done ? 'Replay narration' : 'Play narration'}>
          {playing ? <Pause size={17} /> : done ? <RotateCcw size={17} /> : <Play size={17} />}
        </button>
        <button type="button" className="btn btn-quiet btn-icon" aria-label="Next step" disabled={index === steps.length - 1} onClick={() => go(index + 1)}><SkipForward size={16} /></button>
        <div className="explain-speed" role="group" aria-label="Narration speed">
          {[0.8, 1, 1.25].map((rate) => (
            <button type="button" key={rate} className="btn btn-sm btn-quiet" aria-pressed={speed === rate} onClick={() => setSpeed(rate)}>{rate}×</button>
          ))}
        </div>
        <button type="button" className="btn btn-quiet btn-icon" aria-label="Close walkthrough" onClick={onClose}><X size={16} /></button>
      </div>
    </div>
  );
}

export default function LessonWalkthrough({ topic, rootRef, provider, ask, onSaveTopic }) {
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const steps = topic.walkthrough;
  async function create() {
    const anchors = collectAnchors(rootRef.current);
    // Markdown composed exclusively of fenced code has no heading or paragraph blocks.
    if (!anchors.length) anchors.push({ id: 'lesson', kind: 'paragraph', text: topic.markdownContent.slice(0, 160) });
    let walkthrough;
    try {
      walkthrough = await ask({
        crumb: 'walkthrough', title: `Explain ${topic.title}`, submitLabel: 'Open walkthrough',
        prompt: (id) => buildWalkthroughPrompt(prompts, topic, anchors, id),
        parse: (raw, id) => parseWalkthroughReply(raw, id, anchors),
      });
    } catch { return; /* cancelled */ }
    onSaveTopic({ ...topic, walkthrough });
    setOpen(true);
  }
  function close() {
    setOpen(false);
    button.current.focus();
  }
  return (
    <div className="explain-cta">
      <button type="button" ref={button} className="btn btn-primary explain-btn" aria-expanded={open} aria-describedby="walkthrough-note"
        onClick={open ? close : steps?.length ? () => setOpen(true) : create}>
        <Sparkles size={16} aria-hidden="true" />{open ? 'Close walkthrough' : 'Explain it to me'}
      </button>
      <span className="hint" id="walkthrough-note">{steps?.length ? 'Follow the highlights with captions or a local browser voice.' : `${provider} writes a guided walkthrough with highlights, captions and optional local English narration.`}</span>
      {steps?.length > 0 && !open && <button type="button" className="btn btn-quiet btn-sm" onClick={create}>Rewrite with {provider}</button>}
      {open && steps?.length > 0 && <Player steps={steps} rootRef={rootRef} onClose={close} />}
    </div>
  );
}
