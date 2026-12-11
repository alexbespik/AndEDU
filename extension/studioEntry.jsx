import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import '../src/styles/lab.css';
import Studio from './Studio';
import './studio.css';
import { getChatProvider, showChat } from './studioTransport.js';
import { applySkin, setPackSource } from '../src/lib/commissar.js';
import { extensionPackSource } from './voicePacks.js';

// Commissar mode plays voice packs the student imported into this browser (never the &.edu server's).
setPackSource(extensionPackSource);
applySkin();

const root = createRoot(document.getElementById('root'));
const html = document.documentElement;

// Follow the chat site's theme: content.js measures it each time the studio is shown.
function applyLook({ dark, background }) {
  html.dataset.theme = dark ? 'dark' : 'light';
  if (typeof background === 'string' && /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/.test(background)) {
    html.dataset.hostBg = '';
    html.style.setProperty('--host-bg', background);
  } else {
    delete html.dataset.hostBg;
    html.style.removeProperty('--host-bg');
  }
}

const site = await getChatProvider();
if (site.label) applyLook(site);
root.render(site.label ? <Studio provider={site.label} onShowChat={showChat} /> : <p role="alert">{site.error}</p>);
addEventListener('focus', () => {
  void getChatProvider().then((next) => { if (next.label) applyLook(next); });
});
