// Render the GeldFlow logo to PNG/ICO with Electron (run: npx electron scripts/make-icons.cjs).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const svg = (size, pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b6cff"/><stop offset="1" stop-color="#5a32f0"/></linearGradient></defs>
<rect x="${pad}" y="${pad}" width="${100 - 2 * pad}" height="${100 - 2 * pad}" rx="${(100 - 2 * pad) * 0.26}" fill="url(#g)"/>
<g transform="translate(50 50) scale(${(100 - 2 * pad) / 100 * 2.9}) translate(-12 -12)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
<path d="M4 15.5c2.6-5.2 5.2 1.8 7.8-3.4S16.5 6.5 20 9"/><path d="M4 19.5h16" opacity=".55"/></g></svg>`;

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, buf }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o); dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2); dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(buf.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += buf.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.buf)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 512, height: 512, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const render = async (size, pad) => {
    win.setContentSize(size, size);
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<html><body style="margin:0;background:transparent;overflow:hidden">${svg(size, pad)}</body></html>`));
    await new Promise((r) => setTimeout(r, 250));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    return img.resize({ width: size, height: size, quality: 'best' }).toPNG();
  };
  const root = path.join(__dirname, '..');
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  const big = await render(512, 6);
  fs.writeFileSync(path.join(root, 'assets', 'icon.png'), big);
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), big);
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const pngs = [];
  for (const s of sizes) pngs.push({ size: s, buf: await render(s, s <= 32 ? 1 : 4) });
  const icoBuf = ico(pngs);
  fs.writeFileSync(path.join(root, 'assets', 'icon.ico'), icoBuf);
  fs.writeFileSync(path.join(root, 'build', 'icon.ico'), icoBuf);
  fs.writeFileSync(path.join(root, 'assets', 'tray.png'), await render(32, 1));
  console.log('icons written');
  app.quit();
});
