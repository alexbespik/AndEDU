// Smooth grade colour: below 60 red, 80 yellow, 90 and up green, blended in between.
// Lightness comes from --grade-l so dark mode can use lighter tones.
const STOPS = [[0, 0], [60, 0], [80, 48], [90, 135], [100, 135]];

export function gradeColor(percent) {
  if (percent === null || percent === undefined || Number.isNaN(Number(percent))) return undefined;
  const p = Math.max(0, Math.min(100, Number(percent)));
  let hue = STOPS[STOPS.length - 1][1];
  for (let i = 1; i < STOPS.length; i += 1) {
    const [x1, h1] = STOPS[i];
    const [x0, h0] = STOPS[i - 1];
    if (p <= x1) { hue = x1 === x0 ? h1 : h0 + ((h1 - h0) * (p - x0)) / (x1 - x0); break; }
  }
  return `hsl(${hue.toFixed(0)} 68% var(--grade-l, 36%))`;
}

export const gradeStyle = (percent) => {
  const color = gradeColor(percent);
  return color ? { color } : undefined;
};
