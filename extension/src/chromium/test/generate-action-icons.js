'use strict';

/* eslint-disable no-bitwise */

// From the extension tooling root:
// node ./src/chromium/test/generate-action-icons.js

const Fs = require('fs');
const Path = require('path');
const Zlib = require('zlib');

const ICON_DIRECTORY = Path.resolve(__dirname, '..', '..', 'assets', 'icons');
const BRAND_ICON_PATH = Path.resolve(ICON_DIRECTORY, '..', 'brand', 'icon-512.png');
const VARIANT_SIZES = Object.freeze({
  active: Object.freeze([16, 19, 20, 32, 38, 48, 64, 128]),
  off: Object.freeze([16, 19, 20, 32, 38]),
  external: Object.freeze([16, 19, 20, 32, 38]),
  busy: Object.freeze([16, 19, 20, 32, 38]),
  warning: Object.freeze([16, 19, 20, 32, 38]),
  loading: Object.freeze([16, 19, 20, 32, 38]),
});
// The shield and every glyph share a 96-unit drawing grid. The small
// toolbar sizes need larger nodes and thicker marks to survive downsampling.
const PALETTES = Object.freeze({
  active: ['3375d9', '2259bd', '12377e'],
  off: ['edf2f8', 'c5ceda', '9baabf'],
  loading: ['edf2f8', 'c5ceda', '9baabf'],
  busy: ['3375d9', '2259bd', '12377e'],
  warning: ['d98d22', 'ab570e', '733314'],
  external: ['7861af', '594188', '392b65'],
});
const CRC_TABLE = createCrcTable();

function createCrcTable() {

  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;

}

function crc32(buffer) {

  let crc = 0xffffffff;
  for (const value of buffer) {
    crc = CRC_TABLE[(crc ^ value) & 0xff] ^ crc >>> 8;
  }
  return (crc ^ 0xffffffff) >>> 0;

}

function createChunk(type, data) {

  const typeBuffer = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuffer, data]);
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  typeBuffer.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(body), data.length + 8);
  return chunk;

}

function encodePng(width, height, pixels) {

  const stride = width * 4;
  const rows = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (stride + 1);
    rows[rowOffset] = 0;
    Buffer.from(
        pixels.buffer,
        pixels.byteOffset + y * stride,
        stride,
    ).copy(rows, rowOffset + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    createChunk('IHDR', header),
    createChunk('IDAT', Zlib.deflateSync(rows, {level: 9})),
    createChunk('IEND', Buffer.alloc(0)),
  ]);

}

function gradient(stops, x0, y0, x1, y1) {

  const colors = stops.map((hex) => hex.match(/../g).map((part) => parseInt(part, 16)));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = dx * dx + dy * dy;
  // The lookup table keeps interpolation out of the supersampled pixel loop.
  const table = Array.from({length: 1025}, (_, i) => {
    const t = i * (colors.length - 1) / 1024;
    const index = Math.min(Math.floor(t), colors.length - 2);
    return colors[index].map((value, channel) =>
      Math.round(value + (colors[index + 1][channel] - value) * (t - index)));
  });
  return (x, y) => {
    const amount = ((x - x0) * dx + (y - y0) * dy) / length;
    return table[Math.round(1024 * Math.max(0, Math.min(1, amount)))];
  };

}

function cubic(a, b, c, d, t) {

  const u = 1 - t;
  return u * u * u * a + 3 * u * t * (u * b + t * c) + t * t * t * d;

}

// Each side consists of two curves monotone in y. Intersect one side per
// scanline and mirror the span so even and odd dimensions stay centered.
function shieldRadius(y) {

  if (y < 2 || y > 94) return 0;
  const top = y <= 16;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 16; ++i) {
    const t = (low + high) / 2;
    const height = top ? cubic(2, 10, 13.5, 16, t) : cubic(16, 53, 73, 94, t);
    if (height < y) low = t;
    else high = t;
  }
  return top ? cubic(0, 12, 24, 40.5, high) : cubic(40.5, 42.5, 33, 0, high);

}

function createHighResolutionIcon(variant, size) {

  const small = size < 30;
  const supersampling = small ? 8 : 4;
  const width = size * supersampling;
  const scale = width / 96;
  const pixels = new Uint8Array(width * width * 4);
  const muted = variant === 'off' || variant === 'loading';
  const rim = gradient(muted ? ['8494a9', '3a4b64'] : ['467bbf', '0e244c'], 30, 2, 63, 94);
  const body = gradient(PALETTES[variant], 30, 2, 63, 94);
  const inset = small ? 0.965 : 0.943;
  const white = [255, 255, 255];
  const mark = muted ? [70, 89, 116] : [249, 252, 255];

  function paint(x, y, color) {
    const offset = (y * width + x) * 4;
    pixels[offset] = color[0];
    pixels[offset + 1] = color[1];
    pixels[offset + 2] = color[2];
    pixels[offset + 3] = 255;
  }

  for (let y = 0; y < width; ++y) {
    const row = (y + 0.5) / scale;
    const outer = shieldRadius(row);
    const inner = inset * shieldRadius(48 + (row - 48) / inset);
    for (let x = 0; x < width; ++x) {
      const col = (x + 0.5) / scale;
      const distance = Math.abs(col - 48);
      if (distance < outer) paint(x, y, (distance < inner ? body : rim)(col, row));
    }
  }

  // A zero-length round stroke is a disc.
  function stroke(x1, y1, x2, y2, thickness, color) {
    const radius = thickness / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = dx * dx + dy * dy || 1;
    const left = Math.max(0, Math.floor((Math.min(x1, x2) - radius) * scale));
    const top = Math.max(0, Math.floor((Math.min(y1, y2) - radius) * scale));
    const right = Math.min(width, Math.ceil((Math.max(x1, x2) + radius) * scale));
    const bottom = Math.min(width, Math.ceil((Math.max(y1, y2) + radius) * scale));
    for (let y = top; y < bottom; ++y) {
      for (let x = left; x < right; ++x) {
        const col = (x + 0.5) / scale;
        const row = (y + 0.5) / scale;
        const t = Math.max(0, Math.min(1, ((col - x1) * dx + (row - y1) * dy) / length));
        if ((col - x1 - t * dx) ** 2 + (row - y1 - t * dy) ** 2 <= radius ** 2) {
          paint(x, y, typeof color === 'function' ? color(col, row) : color);
        }
      }
    }
  }

  function disc(x, y, radius, color) {
    stroke(x, y, x, y, radius * 2, color);
  }

  function curve(point, thickness, color) {
    let [x, y] = point(0);
    for (let i = 1; i <= 48; ++i) {
      const [nextX, nextY] = point(i / 48);
      stroke(x, y, nextX, nextY, thickness, color);
      x = nextX;
      y = nextY;
    }
  }

  if (variant === 'active') {
    const weight = small ? 11 : 8.4;
    const radius = small ? 15 : 12.1;
    stroke(48, 83, 48, 59, weight, mark);
    for (const x of [27, 69]) {
      const left = x < 48;
      const stops = left ? ['f9fcff', 'ffafb1', 'dc4659'] : ['f9fcff', '73e4bc', '08a478'];
      curve((t) => [cubic(48, 48, x, x, t), cubic(60, 46, 49, 33, t)],
          weight, gradient(stops, 48, 56, left ? 30 : 66, left ? 43 : 41));
      disc(x, 33, radius + 0.9, [18, 47, 100]);
      const fill = left ? ['fc6471', 'd0314b'] : ['18bc8b', '00795f'];
      disc(x, 33, radius, small ? left ? [218, 53, 74] : [0, 133, 104] :
        gradient(fill, x - 5, 21, x + 5, 45));
    }
    const a = small ? 6.6 : 4.7;
    const pen = small ? 5.7 : 3.85;
    stroke(27 - a, 33 - a, 27 + a, 33 + a, pen, white);
    stroke(27 - a, 33 + a, 27 + a, 33 - a, pen, white);
    // Keep three bright samples along the tick at 16 px.
    const jointX = small ? 68 : 67;
    const jointY = small ? 39 : 37.6;
    const tick = small ? 6.5 : pen;
    stroke(small ? 62 : 62.5, 33, jointX, jointY, tick, white);
    stroke(jointX, jointY, small ? 76 : 75.5, small ? 27 : 28.5, tick, white);
  } else if (variant === 'off') {
    for (const x of [37, 59]) stroke(x, 33, x, 59, 10, mark);
  } else if (variant === 'warning') {
    stroke(48, 27, 48, 48, 10, mark);
    disc(48, 64, 5.5, mark);
  } else if (variant === 'external') {
    stroke(33, 53, 63, 23, 7.5, mark);
    stroke(42, 23, 63, 23, 7.5, mark);
    stroke(63, 23, 63, 44, 7.5, mark);
    stroke(32, 66, 56, 66, 7.5, mark);
  } else if (variant === 'busy') {
    for (const x of [27, 48, 69]) disc(x, 42, 6, mark);
  } else {
    curve((t) => {
      const angle = 2.77 + t * 4.08;
      return [47.76 + 18 * Math.cos(angle), 43.46 + 18 * Math.sin(angle)];
    }, 8, mark);
  }
  return {pixels, width, supersampling};

}

function downsample(source, targetSize, supersampling) {

  const target = new Uint8Array(targetSize * targetSize * 4);
  const samples = supersampling * supersampling;
  for (let y = 0; y < targetSize; y += 1) {
    for (let x = 0; x < targetSize; x += 1) {
      let alpha = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let offsetY = 0; offsetY < supersampling; offsetY += 1) {
        for (let offsetX = 0; offsetX < supersampling; offsetX += 1) {
          const sourceX = x * supersampling + offsetX;
          const sourceY = y * supersampling + offsetY;
          const offset = (sourceY * source.width + sourceX) * 4;
          const pixelAlpha = source.pixels[offset + 3];
          alpha += pixelAlpha;
          red += source.pixels[offset] * pixelAlpha;
          green += source.pixels[offset + 1] * pixelAlpha;
          blue += source.pixels[offset + 2] * pixelAlpha;
        }
      }
      const targetOffset = (y * targetSize + x) * 4;
      target[targetOffset + 3] = Math.round(alpha / samples);
      if (alpha > 0) {
        target[targetOffset] = Math.round(red / alpha);
        target[targetOffset + 1] = Math.round(green / alpha);
        target[targetOffset + 2] = Math.round(blue / alpha);
      }
    }
  }
  return target;

}

function renderActionIcon(variant, size) {

  const source = createHighResolutionIcon(variant, size);
  return encodePng(
      size,
      size,
      downsample(source, size, source.supersampling),
  );

}

function getActionIconFileName(variant, size) {

  return `action-${variant}-${size}.png`;

}

function getExpectedActionIcons() {

  return Object.entries(VARIANT_SIZES).flatMap(([variant, sizes]) =>
    sizes.map((size) => ({
      variant,
      size,
      fileName: getActionIconFileName(variant, size),
    })),
  );

}

function writeActionIcons() {

  Fs.mkdirSync(ICON_DIRECTORY, {recursive: true});
  for (const icon of getExpectedActionIcons()) {
    Fs.writeFileSync(
        Path.join(ICON_DIRECTORY, icon.fileName),
        renderActionIcon(icon.variant, icon.size),
    );
  }

}

if (require.main === module) {
  writeActionIcons();
  Fs.mkdirSync(Path.dirname(BRAND_ICON_PATH), {recursive: true});
  Fs.writeFileSync(BRAND_ICON_PATH, renderActionIcon('active', 512));
  console.log(
      `Generated ${getExpectedActionIcons().length} icons and a 512px brand export.`,
  );
}

module.exports = {
  BRAND_ICON_PATH,
  ICON_DIRECTORY,
  VARIANT_SIZES,
  getActionIconFileName,
  getExpectedActionIcons,
  renderActionIcon,
  writeActionIcons,
};
