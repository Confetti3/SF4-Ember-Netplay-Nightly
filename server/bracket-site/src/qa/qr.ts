// A small QR code encoder for the site's own pages: byte mode (UTF-8), error
// correction level M, versions 1 to 10 (up to 213 bytes), drawn as inline SVG.
// It has no dependency and calls no outside service; the layout follows
// ISO/IEC 18004 and is checked in test/qr.test.ts against a decoder.

/** Per version: error correction codewords per block, then the blocks as [count, data codewords each]. Level M. */
const BLOCKS: ReadonlyArray<readonly [number, ReadonlyArray<readonly [number, number]>]> = [
  [10, [[1, 16]]],
  [16, [[1, 28]]],
  [26, [[1, 44]]],
  [18, [[2, 32]]],
  [24, [[2, 43]]],
  [16, [[4, 27]]],
  [18, [[4, 31]]],
  [22, [[2, 38], [2, 39]]],
  [22, [[3, 36], [2, 37]]],
  [26, [[4, 43], [1, 44]]],
];

/** Centres of the alignment patterns, per version (index 0 is version 1: none). */
const ALIGNMENT: ReadonlyArray<readonly number[]> = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

export const MAX_VERSION = BLOCKS.length;

const dataCodewords = (version: number) => BLOCKS[version - 1]![1].reduce((sum, [count, size]) => sum + count * size, 0);

/** The bytes a version holds in byte mode at level M (the length field is 8 bits up to version 9, then 16). */
export const capacity = (version: number) => dataCodewords(version) - (version < 10 ? 2 : 3);

/** The smallest version that holds `length` bytes; throws when the text is too long. */
export function versionFor(length: number): number {
  for (let version = 1; version <= MAX_VERSION; version++) if (length <= capacity(version)) return version;
  throw new RangeError(`a QR code holds at most ${capacity(MAX_VERSION)} bytes here, not ${length}`);
}

// Arithmetic in GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
const multiply = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a]! + LOG[b]!]!);

/** The error correction codewords of one block. */
export function reedSolomon(data: readonly number[], count: number): number[] {
  // Generator: (x - a^0)(x - a^1)...(x - a^(count-1)), highest power first, leading 1 left out.
  let generator = [1];
  for (let i = 0; i < count; i++) {
    const next = new Array<number>(generator.length + 1).fill(0);
    generator.forEach((coefficient, at) => {
      next[at] ^= coefficient;
      next[at + 1]! ^= multiply(coefficient, EXP[i]!);
    });
    generator = next;
  }
  const rest = new Array<number>(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift()!;
    rest.push(0);
    for (let i = 0; i < count; i++) rest[i]! ^= multiply(generator[i + 1]!, factor);
  }
  return rest;
}

/** The 15 format bits for level M and a mask: 5 data bits, 10 BCH bits, then the fixed XOR mask. */
export function formatBits(mask: number): number {
  const data = (0b00 << 3) | mask;
  let rest = data;
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
  return ((data << 10) | rest) ^ 0x5412;
}

/** The 18 version bits (versions 7 and up). */
export function versionBits(version: number): number {
  let rest = version;
  for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
  return (version << 12) | rest;
}

/** The codewords of a version holding `bytes`: header, bytes, terminator and padding, then split, protected and interleaved. */
export function codewords(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const put = (value: number, width: number) => {
    for (let i = width - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  const total = dataCodewords(version) * 8;
  put(0, Math.min(4, total - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < total / 8; pad ^= 0xec ^ 0x11) data.push(pad);

  const [ecCount, groups] = BLOCKS[version - 1]!;
  const blocks: number[][] = [];
  let at = 0;
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i++) {
      blocks.push(data.slice(at, at + size));
      at += size;
    }
  }
  const ecs = blocks.map((block) => reedSolomon(block, ecCount));
  const out: number[] = [];
  const longest = Math.max(...blocks.map((block) => block.length));
  for (let i = 0; i < longest; i++) for (const block of blocks) if (i < block.length) out.push(block[i]!);
  for (let i = 0; i < ecCount; i++) for (const ec of ecs) out.push(ec[i]!);
  return out;
}

const MASKS: ReadonlyArray<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The size of a version's square, in modules. */
export const sizeOf = (version: number) => 17 + 4 * version;

class Grid {
  readonly size: number;
  readonly dark: boolean[][];
  readonly fixed: boolean[][];

  constructor(size: number) {
    this.size = size;
    this.dark = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }

  /** A module of a function pattern (never masked). Coordinates outside the square are ignored. */
  set(x: number, y: number, dark: boolean): void {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return;
    this.dark[y]![x] = dark;
    this.fixed[y]![x] = true;
  }
}

function finder(grid: Grid, cx: number, cy: number): void {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      grid.set(cx + dx, cy + dy, distance !== 2 && distance !== 4);
    }
  }
}

function functionPatterns(grid: Grid, version: number): void {
  const size = grid.size;
  for (let i = 0; i < size; i++) {
    grid.set(6, i, i % 2 === 0);
    grid.set(i, 6, i % 2 === 0);
  }
  finder(grid, 3, 3);
  finder(grid, size - 4, 3);
  finder(grid, 3, size - 4);
  const centres = ALIGNMENT[version - 1]!;
  const last = centres.length - 1;
  centres.forEach((cy, row) =>
    centres.forEach((cx, column) => {
      if ((row === 0 && column === 0) || (row === 0 && column === last) || (row === last && column === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) grid.set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  drawFormat(grid, 0);
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      grid.set(a, b, bit);
      grid.set(b, a, bit);
    }
  }
}

function drawFormat(grid: Grid, mask: number): void {
  const size = grid.size;
  const bits = formatBits(mask);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) grid.set(8, i, bit(i));
  grid.set(8, 7, bit(6));
  grid.set(8, 8, bit(7));
  grid.set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) grid.set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) grid.set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) grid.set(8, size - 15 + i, bit(i));
  grid.set(8, size - 8, true);
}

/** Lay the codewords in the zigzag of two-column strips from the bottom right, skipping the timing column. */
function place(grid: Grid, words: readonly number[]): void {
  let bit = 0;
  const total = words.length * 8;
  for (let right = grid.size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let n = 0; n < grid.size; n++) {
      const y = ((right + 1) & 2) === 0 ? grid.size - 1 - n : n;
      for (let k = 0; k < 2; k++) {
        const x = right - k;
        if (grid.fixed[y]![x]) continue;
        grid.dark[y]![x] = bit < total && ((words[bit >>> 3]! >>> (7 - (bit & 7))) & 1) === 1;
        bit++;
      }
    }
  }
}

/** The four penalty rules of the standard; the lowest score picks the mask. */
function penalty(dark: readonly (readonly boolean[])[]): number {
  const size = dark.length;
  let score = 0;
  const lines = [...dark, ...Array.from({ length: size }, (_, x) => dark.map((row) => row[x]!))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += 3 + run - 5;
        run = 1;
      }
    }
    for (let i = 0; i + 11 <= size; i++) {
      const window = line.slice(i, i + 11).map(Number).join("");
      if (window === "10111010000" || window === "00001011101") score += 40;
    }
  }
  for (let y = 0; y + 1 < size; y++) {
    for (let x = 0; x + 1 < size; x++) {
      const value = dark[y]![x];
      if (value === dark[y]![x + 1] && value === dark[y + 1]![x] && value === dark[y + 1]![x + 1]) score += 3;
    }
  }
  const total = size * size;
  const count = dark.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
  score += (Math.ceil(Math.abs(count * 20 - total * 10) / total) - 1) * 10;
  return score;
}

/** The finished matrix of `text`: `true` is a dark module. The quiet zone is not included. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = versionFor(bytes.length);
  const words = codewords(bytes, version);
  const grid = new Grid(sizeOf(version));
  functionPatterns(grid, version);
  place(grid, words);
  const raw = grid.dark.map((row) => [...row]);
  let best: boolean[][] | undefined;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const trial = new Grid(grid.size);
    functionPatterns(trial, version);
    for (let y = 0; y < grid.size; y++) {
      for (let x = 0; x < grid.size; x++) {
        if (grid.fixed[y]![x]) trial.dark[y]![x] = grid.dark[y]![x]!;
        else trial.dark[y]![x] = raw[y]![x]! !== MASKS[mask]!(x, y);
      }
    }
    drawFormat(trial, mask);
    const score = penalty(trial.dark);
    if (score < bestScore) {
      bestScore = score;
      best = trial.dark;
    }
  }
  return best!;
}

/**
 * The code as an inline SVG: black modules on a white square with the
 * four-module quiet zone scanners need, whatever the page's colours. `label`
 * is read aloud by screen readers.
 */
export function qrSvg(text: string, label: string): string {
  const matrix = qrMatrix(text);
  const quiet = 4;
  const size = matrix.length + quiet * 2;
  let path = "";
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      if (!row[x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && row[end]) end++;
      path += `M${x + quiet} ${y + quiet}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  });
  const alt = label.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
  return `<svg class="qa-qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${alt}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
