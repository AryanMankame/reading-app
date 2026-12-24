/** After the build: write sw.js with the list of all files of this version. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

export function offline(): Plugin {
  let out = '';
  return {
    name: 'offline',
    apply: 'build',
    configResolved(config) {
      out = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => relative(out, join(f.parentPath, f.name)).split(sep).join('/'))
        .filter((f) => f !== 'sw.js' && !f.endsWith('.map'))
        .sort();
      const template = readFileSync(join(import.meta.dirname, 'sw.js'), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      writeFileSync(
        join(out, 'sw.js'),
        template.replace('self.__FILES__', JSON.stringify(files)).replace('self.__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 12))),
      );
    },
  };
}
