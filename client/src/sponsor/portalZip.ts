// A portal build: a small HTML5 zip that runs the hosted, sponsored game full screen.
// shortcut: the zip loads the game from Ketchup instead of carrying all 34 MB of assets; portals
// that require self-hosted files and their own SDK (Poki, CrazyGames, GameDistribution) need a
// full offline build later.

const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A plain (stored, uncompressed) zip. Enough for a few small files. */
export function zip(files: { name: string; data: Uint8Array }[]): Blob {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const { name, data } of files) {
    const path = new TextEncoder().encode(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, path.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, path.length, true);
    entry.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), path, data);
    central.push(new Uint8Array(entry.buffer), path);
    offset += 30 + path.length + data.length;
  }
  const size = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: 'application/zip' });
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function portalBuild({ title, brand, src, cover, steps, portal }: {
  title: string; brand: string; src: string; cover: string; steps: string[]; portal: string;
}): Promise<Blob> {
  const text = (value: string) => new TextEncoder().encode(value);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · sponsored by ${escape(brand)}</title>
<style>html,body{margin:0;height:100%;background:#101015}iframe{border:0;width:100%;height:100%;display:block}</style>
</head><body><iframe src="${escape(src)}" title="${escape(title)}" allow="autoplay; fullscreen; gamepad; accelerometer; gyroscope" allowfullscreen></iframe></body></html>
`;
  const readme = `${title} · sponsored by ${brand}\n\nBuilt for ${portal}. The game loads from Ketchup and reports rounds there,\nso the sponsor sees plays from ${portal} in the sponsor desk.\n\n${steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}\n`;
  const files = [{ name: 'index.html', data: text(html) }, { name: 'README.txt', data: text(readme) }];
  try {
    const image = await fetch(cover);
    if (image.ok) files.push({ name: `cover.${cover.split('.').pop()?.split('?')[0] || 'webp'}`, data: new Uint8Array(await image.arrayBuffer()) });
  } catch { /* cover is optional */ }
  return zip(files);
}
