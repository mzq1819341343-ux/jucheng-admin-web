/**
 * 版本 1–4、纠错 L、掩码 0 的二维码。只用来画预览绑定码，不连外部服务。
 */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);

{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}

function mul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

const VERSION_L: Record<number, { ec: number; data: number }> = {
  1: { ec: 7, data: 19 },
  2: { ec: 10, data: 34 },
  3: { ec: 15, data: 55 },
  4: { ec: 20, data: 80 },
};

const ALIGN: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
};

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= mul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: number[], ecLen: number): number[] {
  const gen = rsGenerator(ecLen);
  const out = new Array<number>(data.length + ecLen).fill(0);
  for (let i = 0; i < data.length; i += 1) out[i] = data[i];
  for (let i = 0; i < data.length; i += 1) {
    const coef = out[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j += 1) out[i + j] ^= mul(gen[j], coef);
  }
  return out.slice(data.length);
}

function bchTypeInfo(data: number): number {
  let d = data << 10;
  const gen = 0x537;
  while (bitLength(d) - bitLength(gen) >= 0) {
    d ^= gen << (bitLength(d) - bitLength(gen));
  }
  return ((data << 10) | d) ^ 0x5412;
}

function bitLength(n: number): number {
  let len = 0;
  let v = n;
  while (v !== 0) {
    len += 1;
    v >>>= 1;
  }
  return len;
}

function encodeBytes(payload: Uint8Array, dataWords: number): number[] {
  const bits: number[] = [];
  const push = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((value >> i) & 1);
  };
  push(0b0100, 4);
  push(payload.length, 8);
  for (const byte of payload) push(byte, 8);
  const cap = dataWords * 8;
  const term = Math.min(4, Math.max(0, cap - bits.length));
  for (let i = 0; i < term; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const bytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i + j];
    bytes.push(value);
  }
  let pad = 0;
  while (bytes.length < dataWords) {
    bytes.push(pad % 2 === 0 ? 0xec : 0x11);
    pad += 1;
  }
  return bytes;
}

function pickVersion(byteLength: number): number {
  for (const version of [1, 2, 3, 4]) {
    const cap = VERSION_L[version].data - 2;
    if (byteLength <= cap) return version;
  }
  throw new Error("qr payload too long");
}

export function qrMatrix(text: string): boolean[][] {
  const payload = new TextEncoder().encode(text);
  const version = pickVersion(payload.length);
  const spec = VERSION_L[version];
  const size = 21 + (version - 1) * 4;
  const dark: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const paint = (row: number, col: number, on: boolean) => {
    dark[row][col] = on;
    reserved[row][col] = true;
  };

  const finder = (row: number, col: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const edge = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        paint(row + r, col + c, edge || core);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);

  const separator = (row: number, col: number, height: number, width: number) => {
    for (let r = 0; r < height; r += 1) {
      for (let c = 0; c < width; c += 1) paint(row + r, col + c, false);
    }
  };
  separator(7, 0, 1, 8);
  separator(0, 7, 8, 1);
  separator(7, size - 8, 1, 8);
  separator(0, size - 8, 8, 1);
  separator(size - 8, 0, 1, 8);
  separator(size - 8, 7, 8, 1);

  for (let i = 0; i < size; i += 1) {
    if (!reserved[6][i]) paint(6, i, i % 2 === 0);
    if (!reserved[i][6]) paint(i, 6, i % 2 === 0);
  }

  const centers = ALIGN[version];
  for (const cy of centers) {
    for (const cx of centers) {
      let blocked = false;
      for (let r = -2; r <= 2 && !blocked; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          if (reserved[cy + r]?.[cx + c]) blocked = true;
        }
      }
      if (blocked) continue;
      for (let r = -2; r <= 2; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          const on = Math.max(Math.abs(r), Math.abs(c)) === 2 || (r === 0 && c === 0);
          paint(cy + r, cx + c, on);
        }
      }
    }
  }

  paint(size - 8, 8, true);

  const reserveFormat = (row: number, col: number) => {
    reserved[row][col] = true;
  };
  for (let i = 0; i < 15; i += 1) {
    if (i < 6) reserveFormat(i, 8);
    else if (i < 8) reserveFormat(i + 1, 8);
    else reserveFormat(size - 15 + i, 8);
    if (i < 8) reserveFormat(8, size - i - 1);
    else if (i < 9) reserveFormat(8, 15 - i);
    else reserveFormat(8, 14 - i);
  }

  const data = encodeBytes(payload, spec.data);
  const ec = rsRemainder(data, spec.ec);
  const bits: number[] = [];
  for (const byte of [...data, ...ec]) {
    for (let i = 7; i >= 0; i -= 1) bits.push((byte >> i) & 1);
  }

  let bit = 0;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = col - j;
        const upward = ((col + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (reserved[y][x]) continue;
        const on = bit < bits.length && bits[bit] === 1;
        bit += 1;
        dark[y][x] = (y + x) % 2 === 0 ? !on : on;
      }
    }
  }

  const format = bchTypeInfo((1 << 3) | 0);
  for (let i = 0; i < 15; i += 1) {
    const on = ((format >> i) & 1) === 1;
    if (i < 6) dark[i][8] = on;
    else if (i < 8) dark[i + 1][8] = on;
    else dark[size - 15 + i][8] = on;
    if (i < 8) dark[8][size - i - 1] = on;
    else if (i < 9) dark[8][15 - i] = on;
    else dark[8][14 - i] = on;
  }
  dark[size - 8][8] = true;
  return dark;
}

export function qrSvg(text: string, modulePx = 4): string {
  const matrix = qrMatrix(text);
  const quiet = 4;
  const n = matrix.length + quiet * 2;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img">`,
    `<rect width="${n}" height="${n}" fill="#ffffff"/>`,
  ];
  for (let row = 0; row < matrix.length; row += 1) {
    for (let col = 0; col < matrix.length; col += 1) {
      if (!matrix[row][col]) continue;
      parts.push(`<rect x="${col + quiet}" y="${row + quiet}" width="1" height="1" fill="#0f2c59"/>`);
    }
  }
  parts.push("</svg>");
  void modulePx;
  return parts.join("");
}
