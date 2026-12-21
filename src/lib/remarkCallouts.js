// Remark plugin for GitHub-style callouts: a blockquote whose first line is [!NOTE], [!TIP], [!IMPORTANT], [!WARNING]
// or [!CAUTION] becomes <aside class="callout callout-note"> with a title row. Text after the marker on the same line
// replaces the default title. Any other blockquote is left alone. Styles: the "callouts" block in lab.css.

export const CALLOUTS = Object.freeze({ note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution' });
const MARKER = /^\[!(note|tip|important|warning|caution)\][ \t]*([^\n]*)(?:\n|$)/i;

function convert(node) {
  const first = node.children?.[0];
  const lead = first?.type === 'paragraph' ? first.children?.[0] : null;
  const match = lead?.type === 'text' ? lead.value.match(MARKER) : null;
  if (!match) return;
  const type = match[1].toLowerCase();
  lead.value = lead.value.slice(match[0].length);
  if (!lead.value) first.children.shift();
  if (!first.children.length) node.children.shift();
  node.data = { ...node.data, hName: 'aside', hProperties: { className: ['callout', `callout-${type}`], role: 'note' } };
  node.children.unshift({
    type: 'paragraph',
    data: { hName: 'div', hProperties: { className: ['callout-title'] } },
    children: [{ type: 'text', value: match[2].trim().slice(0, 120) || CALLOUTS[type] }],
  });
}

export default function remarkCallouts() {
  const walk = (node) => {
    for (const child of node.children || []) {
      if (child.type === 'blockquote') convert(child);
      walk(child);
    }
  };
  return walk;
}
