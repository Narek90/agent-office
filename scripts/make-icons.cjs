// Draws resources/*.ico from the logo. Run "npm run icons" after changing the logo.
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { app, BrowserWindow, nativeImage } = require('electron');

const seat = (r, you, width) => {
  const a = r * Math.sin((70 * Math.PI) / 180), b = r * Math.cos((70 * Math.PI) / 180);
  const n = (v) => v.toFixed(2), arc = (x1, y1, x2, y2) => `M${n(32 + x1)} ${n(32 + y1)}A${r} ${r} 0 0 1 ${n(32 + x2)} ${n(32 + y2)}`;
  const line = (d, colour, move = '') => `<path d="${d}" ${move} stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`;
  return line(arc(b, -a, a, -b), '#FFE14A', `transform="translate(${you} ${-you})"`)
    + line(arc(a, b, b, a), '#A9EBCF') + line(arc(-b, a, -a, b), '#A9EBCF') + line(arc(-a, -b, -b, -a), '#A9EBCF');
};
const wrap = (size, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none"><rect width="64" height="64" rx="26" fill="#0B7350"/>${inner}</svg>`;
// Small sizes use a simpler drawing with thicker lines, so that it does not blur.
const drawing = (size) => size <= 32
  ? wrap(size, `<circle cx="32" cy="32" r="10" fill="#fff"/>${seat(21.5, 2.83, 8.5)}`)
  : wrap(size, `<g transform="translate(10.24 10.24) scale(.68)"><circle cx="32" cy="32" r="13" fill="#fff"/>${seat(24.5, 2.26, 8)}</g>`);

/** Small images are stored as bitmaps: every part of Windows reads those. */
function bitmapEntry(png, size) {
  const pixels = nativeImage.createFromBuffer(png).toBitmap();
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); header.writeInt32LE(size, 4); header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12); header.writeUInt16LE(32, 14);
  const rows = [];
  for (let y = size - 1; y >= 0; y--) rows.push(pixels.subarray(y * size * 4, (y + 1) * size * 4));
  return Buffer.concat([header, ...rows, Buffer.alloc(Math.ceil(size / 32) * 4 * size)]);
}
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    head[at] = size % 256; head[at + 1] = size % 256;
    head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8); head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('about:blank');
  const render = async (size) => {
    const source = `data:image/svg+xml,${encodeURIComponent(drawing(size))}`;
    const url = await window.webContents.executeJavaScript(`(async () => {
      const image = new Image(); image.src = ${JSON.stringify(source)}; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = ${size};
      canvas.getContext('2d').drawImage(image, 0, 0); return canvas.toDataURL('image/png');
    })()`);
    const png = Buffer.from(url.split(',')[1], 'base64');
    return { size, data: size >= 256 ? png : bitmapEntry(png, size) };
  };
  const make = async (name, sizes) => writeFileSync(join(__dirname, '../resources', name), ico(await Promise.all(sizes.map(render))));
  await make('icon.ico', [16, 24, 32, 48, 64, 256]);
  await make('tray.ico', [16, 20, 24, 32]);
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
