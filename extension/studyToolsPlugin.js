import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dataId = 'virtual:andedu-study-data';
const extractor = fileURLToPath(new URL('./extract_tools.py', import.meta.url));

export default function studyTools() {
  return {
    name: 'andedu-study-data',
    resolveId: (id) => id === dataId ? `\0${id}` : null,
    load(id) {
      if (id !== `\0${dataId}`) return null;
      this.addWatchFile(extractor);
      this.addWatchFile(fileURLToPath(new URL('../psychology.py', import.meta.url)));
      this.addWatchFile(fileURLToPath(new URL('../simspec.py', import.meta.url)));
      this.addWatchFile(fileURLToPath(new URL('../language_de.py', import.meta.url)));
      const json = execFileSync('python3', [extractor], { encoding: 'utf8' });
      return `export default ${JSON.stringify(JSON.parse(json))}`;
    },
  };
}
