import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const decode = value => value.replace(/&#(x[\da-f]+|\d+);/gi, (_, code) => String.fromCodePoint(code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code)))
  .replace(/&(amp|lt|gt|quot|apos|nbsp|copy);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©' })[name]);
const plain = value => decode(value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
function attributes(source) {
  const result = {};
  for (const match of source.matchAll(/([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g)) result[match[1].toLowerCase()] = decode(match[3]);
  return result;
}

// Read only distributable HTML. Never execute application scripts or inspect a live session.
export async function manualUiInventory(projectRoot) {
  const frontend = path.join(projectRoot, 'frontend');
  const files = [];
  for (const directory of ['', 'pages']) {
    for (const entry of await readdir(path.join(frontend, directory), { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.html')) files.push(path.posix.join(directory, entry.name));
    }
  }
  const pages = [];
  for (const filename of files.sort()) {
    const html = (await readFile(path.join(frontend, filename), 'utf8')).replace(/<!--[\s\S]*?-->/g, '');
    const controls = [];
    for (const match of html.matchAll(/<(button|summary|a)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)) {
      const attrs = attributes(match[2]);
      if (match[1].toLowerCase() === 'a' && !attrs.href) continue;
      const heading = /<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(match[3]);
      controls.push({ id: attrs.id || '', label: plain(heading?.[1] || match[3]) || attrs['aria-label'] || attrs.title || '',
        href: attrs.href || '', handler: attrs.onclick || '', type: attrs.type || '', tag: match[1].toLowerCase() });
    }
    const labels = [...html.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/gi)].map(match => ({ attrs: attributes(match[1]), html: match[2], text: plain(match[2]) }));
    const fields = [];
    for (const match of html.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)) {
      const attrs = attributes(match[2]); const type = attrs.type || match[1].toLowerCase();
      if (['hidden', 'submit'].includes(type)) continue;
      const label = labels.find(item => item.attrs.for === attrs.id) || labels.find(item => item.html.includes(`id="${attrs.id}"`));
      fields.push({ id: attrs.id || '', label: label?.text || attrs['aria-label'] || attrs.placeholder || attrs.id || '', type,
        required: /(?:^|\s)required(?:\s|$)/i.test(match[2]) });
    }
    pages.push({ page: filename, controls, fields });
  }
  return pages;
}
