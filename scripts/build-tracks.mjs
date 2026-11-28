#!/usr/bin/env node

import {readdir, readFile, writeFile} from 'node:fs/promises';
import {join, extname, basename, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'public', 'music');
const OUT = join(DIR, 'tracks.json');
const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.flac']);

function decode(buf, enc){
  let s;
  if (enc === 1 || enc === 2) {               // UTF-16, with a byte-order mark (1) or big-endian without one (2)
    let le = enc === 1, i = 0;
    if (buf[0] === 0xff && buf[1] === 0xfe) { le = true; i = 2; } else if (buf[0] === 0xfe && buf[1] === 0xff) { le = false; i = 2; }
    const b = Buffer.from(buf.subarray(i, i + ((buf.length - i) & ~1)));
    if (!le) b.swap16();
    s = b.toString('utf16le');
  } else s = buf.toString(enc === 3 ? 'utf8' : 'latin1');
  return s.split('\0')[0].trim();
}
const synchsafe = (b, o) => (b[o] & 127) << 21 | (b[o + 1] & 127) << 14 | (b[o + 2] & 127) << 7 | (b[o + 3] & 127);

function readTags(b){
  const tags = {};
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'ID3') {
    const ver = b[3], flags = b[5], end = Math.min(b.length, 10 + synchsafe(b, 6));
    let o = 10;
    if (flags & 0x40 && ver >= 3) o += ver === 4 ? synchsafe(b, o) : b.readUInt32BE(o) + 4;   // skip an extended header
    const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
    while (o + hdr <= end) {
      const id = b.toString('latin1', o, o + idLen);
      if (!/^[A-Z0-9]+$/.test(id)) break;      // padding: no more frames
      const size = ver === 2 ? b.readUIntBE(o + 3, 3) : ver === 4 ? synchsafe(b, o + 4) : b.readUInt32BE(o + 4);
      const body = b.subarray(o + hdr, o + hdr + size);
      if (body.length) {
        if ((id === 'TIT2' || id === 'TT2') && !tags.title) tags.title = decode(body.subarray(1), body[0]);
        if ((id === 'TPE1' || id === 'TP1') && !tags.artist) tags.artist = decode(body.subarray(1), body[0]);
      }
      o += hdr + size;
    }
  }
  if ((!tags.title || !tags.artist) && b.length > 128 && b.toString('latin1', b.length - 128, b.length - 125) === 'TAG') {
    const v1 = (a, n) => b.toString('latin1', b.length - 128 + a, b.length - 128 + a + n).split('\0')[0].trim();
    tags.title ||= v1(3, 30); tags.artist ||= v1(33, 30);
  }
  return tags;
}
const fromName = f => basename(f, extname(f)).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, c => c.toUpperCase());

const files = (await readdir(DIR, {withFileTypes: true}))
  .filter(d => d.isFile() && AUDIO.has(extname(d.name).toLowerCase()))
  .map(d => d.name).sort((a, b) => a.localeCompare(b));

const tracks = [];
for (const file of files) {
  let tags = {};
  try { tags = readTags(await readFile(join(DIR, file))); } catch (e) { console.warn(`  couldn't read tags in ${file}: ${e.message}`); }
  const t = {file, title: (tags.title || fromName(file)).slice(0, 60)};
  if (tags.artist) t.artist = tags.artist.slice(0, 40);
  tracks.push(t);
  console.log(`  ${file}  →  ${t.title}${t.artist ? ' · ' + t.artist : ''}`);
}
await writeFile(OUT, JSON.stringify({updated: new Date().toISOString(), tracks}, null, 2) + '\n');
console.log(`tracks.json: ${tracks.length} track${tracks.length === 1 ? '' : 's'}`);
