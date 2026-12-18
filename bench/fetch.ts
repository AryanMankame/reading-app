/** Download the benchmark PDFs listed in manifest.json into pdfs/ and verify their SHA-256. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8')) as {
  documents: { id: string; url?: string; sha256: string; local?: string }[];
};
mkdirSync(join(here, 'pdfs'), { recursive: true });
let failed = 0;
for (const d of manifest.documents) {
  if (d.local || !d.url) continue;
  const file = join(here, 'pdfs', `${d.id}.pdf`);
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  if (existsSync(file) && sha(readFileSync(file)) === d.sha256) continue;
  const res = await fetch(d.url);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || sha(buf) !== d.sha256) {
    console.error(`${d.id}: download failed or checksum mismatch`);
    failed++;
    continue;
  }
  writeFileSync(file, buf);
  console.log(`${d.id}: ${buf.length} bytes`);
}
process.exit(failed ? 1 : 0);
