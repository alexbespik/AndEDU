// Model-written SVG drawings (```svg / ~~~svg fences in lesson Markdown). The drawing is shown as an <img> of a data:
// URL, so the browser renders it in secure static mode: no scripts, no event handlers, no external fetches. Cleaning
// below only keeps that picture well-formed and sized; it is not the security boundary.

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
export const MAX_SVG_CHARS = 60_000;
const DROP = new Set(['script', 'foreignObject', 'iframe', 'image', 'audio', 'video', 'canvas', 'object', 'embed']);
const MAX_SIDE = 4000;

function numbers(value) {
  return String(value ?? '').trim().split(/[\s,]+/).map(Number);
}

/** Drops scripting and external references (still useless inside an <img>, but they would clutter "Copy"). */
function clean(el) {
  for (const child of [...el.children]) {
    if (DROP.has(child.localName)) child.remove();
    else clean(child);
  }
  for (const { name, value } of [...el.attributes]) {
    const lower = name.toLowerCase();
    const external = (lower === 'href' || lower === 'xlink:href') && !value.trim().startsWith('#');
    if (lower.startsWith('on') || external || /url\(\s*['"]?(?!#)/i.test(value)) el.removeAttribute(name);
  }
}

/**
 * {src, width, height, title} for an <img>, or {error} when the text is not one drawable <svg> element.
 * Needs the browser's DOMParser and XMLSerializer.
 */
export function prepareSvg(source) {
  let text = String(source ?? '').trim().replace(/^<\?xml[^>]*\?>\s*/, '').replace(/^(?:<!--[\s\S]*?-->\s*)+/, '');
  if (!text) return { error: 'The drawing is empty.' };
  if (text.length > MAX_SVG_CHARS) return { error: 'The drawing is too large to show.' };
  if (/<!(DOCTYPE|ENTITY)/i.test(text)) return { error: 'The drawing uses a DOCTYPE, which is not allowed.' };
  // models often leave out the namespaces; without them the browser sees plain XML, not a picture
  if (/^<svg\b/.test(text) && !/^<svg\b[^>]*\sxmlns\s*=/.test(text)) text = text.replace(/^<svg\b/, `<svg xmlns="${SVG_NS}"`);
  if (/\sxlink:/.test(text) && !/\sxmlns:xlink\s*=/.test(text)) text = text.replace(/^<svg\b/, `<svg xmlns:xlink="${XLINK_NS}"`);
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length || svg.localName !== 'svg' || svg.namespaceURI !== SVG_NS) {
    return { error: 'The drawing is not valid SVG.' };
  }
  clean(svg);
  let box = numbers(svg.getAttribute('viewBox'));
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) {
    const w = parseFloat(svg.getAttribute('width'));
    const h = parseFloat(svg.getAttribute('height'));
    if (!(w > 0 && h > 0)) return { error: 'The drawing has no size (no viewBox, width or height).' };
    box = [0, 0, w, h];
    svg.setAttribute('viewBox', box.join(' '));
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(box[2], box[3]));
  const width = Math.round(box[2] * scale);
  const height = Math.round(box[3] * scale);
  // the <img> needs an intrinsic size; CSS scales it down to the column
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  if (!svg.hasAttribute('font-family')) svg.setAttribute('font-family', 'IBM Plex Sans, Segoe UI, system-ui, sans-serif');
  const title = (svg.querySelector('title')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const xml = new XMLSerializer().serializeToString(svg);
  return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`, width, height, title };
}

/** The title of an SVG drawing without parsing it (for prompts and anchors). */
export function svgTitle(source) {
  return (String(source ?? '').match(/<title[^>]*>([^<]{1,160})<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
}
