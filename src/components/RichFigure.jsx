import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Code2, Copy, Maximize2, Minus, Plus, X } from 'lucide-react';
import MermaidViewer from './MermaidViewer';
import { prepareSvg } from '../lib/richSvg';
import { safeMermaid } from '../lib/mermaidSafety';
import { useModalFocus } from '../lib/useModalFocus';

// A diagram (```mermaid) or drawing (```svg) inside lesson Markdown: drawn in place, with a full-screen view that
// zooms and scrolls for large pictures, and the source on request (copyable, and shown when the picture can't be drawn).

const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4];

function mermaidTitle(source) {
  // "title X" (charts), "title: X" (front matter) or "pie title X"
  return (source.match(/^\s*(?:pie\s+(?:showData\s+)?)?title:?\s+(.+)$/m)?.[1] || '').replace(/^["']|["']$/g, '').trim().slice(0, 160);
}

function Lightbox({ html, title, onClose }) {
  const panel = useRef(null);
  const canvas = useRef(null);
  const [zoom, setZoom] = useState(2);  // index into ZOOMS; 1 = fit the window's width
  useModalFocus(true, panel, onClose);
  useEffect(() => { if (canvas.current) canvas.current.innerHTML = html; }, [html]);
  const step = (by) => setZoom((z) => Math.min(ZOOMS.length - 1, Math.max(0, z + by)));
  function keys(event) {
    if (event.key === '+' || event.key === '=') step(1);
    else if (event.key === '-') step(-1);
    else if (event.key === '0') setZoom(2);
    else return;
    event.preventDefault();
  }
  return createPortal(
    <div className="figure-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="figure-dialog" role="dialog" aria-modal="true" aria-label={title} ref={panel} tabIndex={-1} onKeyDown={keys}>
        <div className="figure-dialog-bar">
          <strong className="figure-dialog-title">{title}</strong>
          <div className="btn-row" role="group" aria-label="Zoom">
            <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={() => step(-1)} disabled={zoom === 0} aria-label="Zoom out">
              <Minus size={14} />
            </button>
            <button type="button" className="btn btn-quiet btn-sm num" onClick={() => setZoom(2)} aria-label="Fit to the window">
              {Math.round(ZOOMS[zoom] * 100)}%
            </button>
            <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={() => step(1)} disabled={zoom === ZOOMS.length - 1} aria-label="Zoom in">
              <Plus size={14} />
            </button>
            <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={onClose} aria-label="Close">
              <X size={14} />
            </button>
          </div>
        </div>
        <div className="figure-dialog-body">
          <div className="figure-dialog-canvas" ref={canvas} style={{ width: `${ZOOMS[zoom] * 100}%` }} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Drawing({ drawing }) {
  return (
    <img className="rich-drawing" src={drawing.src} alt={drawing.title || 'Drawing'} width={drawing.width} height={drawing.height}
      style={{ width: `min(100%, ${drawing.width}px)` }} />
  );
}

export default function RichFigure({ kind, source }) {
  const body = useRef(null);
  const [view, setView] = useState('picture');  // picture | source
  const [failed, setFailed] = useState('');
  const [enlarged, setEnlarged] = useState(null);  // the drawn picture's markup while the full-screen view is open
  const [copied, setCopied] = useState(false);
  const drawing = useMemo(() => (kind === 'svg' ? prepareSvg(source) : null), [kind, source]);
  const title = (kind === 'svg' ? drawing?.title : mermaidTitle(source)) || (kind === 'svg' ? 'Drawing' : 'Diagram');
  const refused = kind === 'mermaid' && !safeMermaid(source) ? 'This diagram uses links, HTML or settings, which are not drawn.' : '';
  const broken = failed || drawing?.error || refused;
  const markFailed = useCallback(() => setFailed('Mermaid could not draw this diagram.'), []);

  useEffect(() => { setFailed(''); }, [source]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
    } catch { /* the page refused the clipboard; the source stays selectable */ }
  }

  const sourceView = <pre className="rich-figure-source"><code>{source}</code></pre>;
  let picture;
  if (broken) picture = <><p className="diagram-error" role="status">{broken} Its source is below.</p>{sourceView}</>;
  else if (view === 'source') picture = sourceView;
  else if (kind === 'svg') picture = <Drawing drawing={drawing} />;
  else {
    picture = (
      <MermaidViewer bare chart={source} label={title}
        fallback={<FailedDiagram onFail={markFailed} />} />
    );
  }

  return (
    <figure className="rich-figure">
      <div className={`rich-figure-body${view === 'source' || broken ? ' is-source' : ''}`} ref={body}>{picture}</div>
      <figcaption className="rich-figure-bar">
        <span className="rich-figure-title">{title}</span>
        <div className="btn-row">
          {!broken && view === 'picture' && (
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEnlarged(body.current?.innerHTML || '')}>
              <Maximize2 size={14} aria-hidden="true" />Enlarge
            </button>
          )}
          {!broken && (
            <button type="button" className="btn btn-quiet btn-sm" aria-pressed={view === 'source'}
              onClick={() => { setView(view === 'source' ? 'picture' : 'source'); setCopied(false); }}>
              <Code2 size={14} aria-hidden="true" />Source
            </button>
          )}
          {(view === 'source' || broken) && (
            <button type="button" className="btn btn-quiet btn-sm" onClick={copy}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>
      </figcaption>
      {enlarged !== null && <Lightbox html={enlarged} title={title} onClose={() => setEnlarged(null)} />}
    </figure>
  );
}

/** Rendered by MermaidViewer when it gives up: tells the figure to switch to its source view. */
function FailedDiagram({ onFail }) {
  useEffect(() => { onFail(); }, [onFail]);
  return null;
}
