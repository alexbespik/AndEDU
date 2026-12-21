import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import studyTools from './studyToolsPlugin.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const katexDir = path.dirname(createRequire(import.meta.resolve('rehype-katex')).resolve('katex/package.json'));
const virtualId = 'virtual:andedu-lesson-prompt';

export default defineConfig(({ mode }) => {
  if (mode === 'bridge') {
    return {
      root: here,
      publicDir: false,
      build: {
        target: 'chrome120',
        outDir: 'dist',
        emptyOutDir: false,
        lib: { entry: path.join(here, 'content.js'), name: 'AndEduChat', formats: ['iife'], fileName: () => 'content.js' },
      },
    };
  }
  return {
    root: here,
    base: './',
    plugins: [react(), studyTools(), mode === 'debugger' && {
      // Chrome forbids debugger in optional_permissions. Rebuild in place to keep the unpacked ID and library.
      name: 'andedu-debugger-manifest',
      writeBundle({ dir }) {
        const manifest = JSON.parse(readFileSync(path.join(here, 'public/manifest.json'), 'utf8'));
        manifest.name += ' (debugger edition)';
        manifest.permissions.push('debugger');
        writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
      },
    }, {
      // the outline maps of History > Map and map_pins practice (OutlineMap fetches /maps/<name>.svg)
      name: 'andedu-maps',
      writeBundle({ dir }) {
        cpSync(path.resolve(here, '../public/maps'), path.join(dir, 'maps'), { recursive: true });
      },
    }, {
      name: 'andedu-lesson-prompt',
      resolveId: (id) => id === virtualId ? `\0${id}` : null,
      load(id) {
        if (id !== `\0${virtualId}`) return null;
        this.addWatchFile(path.resolve(here, '../server.py'));
        this.addWatchFile(path.join(here, 'extract_prompt.py'));
        const prompt = execFileSync('python3', [path.join(here, 'extract_prompt.py')], { encoding: 'utf8' });
        return `export default ${JSON.stringify(JSON.parse(prompt))}`;
      },
    }],
    resolve: { alias: [
      { find: /^katex(?=\/|$)/, replacement: katexDir },
      { find: /^(?:\.\.\/)+lib\/engage(?:\.js)?$/, replacement: path.join(here, 'progress.js') },
      // server calls from app components: answered through the chat where a chat can (apiShim.js)
      { find: /^(?:\.\.\/)+lib\/api(?:\.js)?$/, replacement: path.join(here, 'apiShim.js') },
    ] },
    build: {
      target: 'chrome120',
      outDir: 'dist',
      rolldownOptions: { input: path.join(here, 'studio.html') },
    },
  };
});
