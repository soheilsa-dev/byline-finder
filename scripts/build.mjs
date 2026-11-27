// Reproducible XPI build: zips addon/ with fixed timestamps and sorted entries, prints SHA-256.
// Usage: node scripts/build.mjs [srcDir] [outName]   (no dependencies; Node 18+)
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'fs';
import { join, relative, posix, sep, basename } from 'path';
import { deflateRawSync, crc32 } from 'zlib';
import { createHash } from 'crypto';

const src = process.argv[2] || 'addon';
const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
const out = join('build', process.argv[3] || `byline-finder-${manifest.version}.xpi`);
const walk = d => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]);
const files = walk(src).map(f => [relative(src, f).split(sep).join(posix.sep), f]).sort(([a], [b]) => a.localeCompare(b));

const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1; // fixed 2026-01-01 for reproducibility
const locals = [], centrals = [];
let offset = 0;
for (const [name, path] of files) {
  const data = readFileSync(path), comp = deflateRawSync(data, { level: 9 }), nameBuf = Buffer.from(name, 'utf8');
  const crc = crc32(data) >>> 0;
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
  head.writeUInt16LE(DOS_TIME, 10); head.writeUInt16LE(DOS_DATE, 12); head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26);
  locals.push(head, nameBuf, comp);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
  c.writeUInt16LE(DOS_TIME, 12); c.writeUInt16LE(DOS_DATE, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20);
  c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
  centrals.push(c, nameBuf);
  offset += 30 + nameBuf.length + comp.length;
}
const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
mkdirSync('build', { recursive: true });
const xpi = Buffer.concat([...locals, cd, end]);
writeFileSync(out, xpi);
const sha = createHash('sha256').update(xpi).digest('hex');
writeFileSync(out + ".sha256", `${sha}  ${basename(out)}
`);
console.log(`${out}  ${files.length} files  ${xpi.length} bytes\nSHA-256 ${sha}`);
