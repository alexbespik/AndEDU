import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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
    plugins: [react(), {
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
    resolve: { alias: [{ find: /^katex(?=\/|$)/, replacement: katexDir }] },
    build: {
      target: 'chrome120',
      outDir: 'dist',
      rolldownOptions: { input: path.join(here, 'studio.html') },
    },
  };
});
