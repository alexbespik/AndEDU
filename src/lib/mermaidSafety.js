// Model-written Mermaid (concept maps, ```mermaid fences in lessons) is drawn with securityLevel "strict", but
// Mermaid's label sanitizer keeps media and form tags, which could load from or post to another site. So interaction,
// links, config directives, front matter and every HTML tag but a line break are refused outright.

/** True when a Mermaid source may be drawn. */
export function safeMermaid(src) {
  const text = typeof src === 'string' ? src.trim() : '';
  if (!text || text.length > 8000 || /\bon\w*\s*=|href|\bclick\b|javascript:|%%\s*\{|^---/im.test(text)) return false;
  return !/<\/?[a-z!?]/i.test(text.replace(/<br\s*\/?>/gi, ''));
}
