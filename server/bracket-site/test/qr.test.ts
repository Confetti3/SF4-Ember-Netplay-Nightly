// The QR encoder (src/qa/qr.ts): known vectors, a full matrix compared to one made by another
// implementation, and a minimal decoder that reads every version's matrix back.
import assert from "node:assert/strict";
import { test } from "node:test";

import { capacity, codewords, formatBits, MAX_VERSION, qrMatrix, qrSvg, reedSolomon, sizeOf, versionBits, versionFor } from "../src/qa/qr.ts";

test("versions are picked from the byte length at level M", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(capacity), [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
  assert.equal(versionFor(0), 1);
  assert.equal(versionFor(14), 1);
  assert.equal(versionFor(15), 2);
  assert.equal(versionFor(62), 4);
  assert.equal(versionFor(63), 5);
  assert.equal(versionFor(213), MAX_VERSION);
  assert.throws(() => versionFor(214), /at most 213 bytes/);
  assert.equal(sizeOf(1), 21);
  assert.equal(sizeOf(10), 57);
});

test("format bits for level M match the standard's table, and version bits its known words", () => {
  const table = ["101010000010010", "101000100100101", "101111001111100", "101101101001011", "100010111111001", "100000011001110", "100111110010111", "100101010100000"];
  table.forEach((bits, mask) => assert.equal(formatBits(mask), parseInt(bits, 2), `mask ${mask}`));
  assert.equal(versionBits(7), 0x07c94);
  assert.equal(versionBits(8), 0x085bc);
  assert.equal(versionBits(10), 0x0a4d3);
});

test("Reed-Solomon gives the standard's example codewords (version 1-M, HELLO WORLD)", () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(reedSolomon(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test("byte-mode data is the header, the bytes, the terminator and the 236/17 padding", () => {
  const words = codewords(new TextEncoder().encode("Ember"), 1);
  assert.equal(words.length, 26);
  // 0100 | 00000101 | 45 6d 62 65 72 | 0000 -> 40 54 56 d6 26 57 20, then padding.
  assert.deepEqual(words.slice(0, 7), [0x40, 0x54, 0x56, 0xd6, 0x26, 0x57, 0x20]);
  assert.deepEqual(words.slice(7, 16), [236, 17, 236, 17, 236, 17, 236, 17, 236]);
});

// "Ember" at version 1-M, drawn by another implementation (node-qrcode) and checked with OpenCV's reader.
const EMBER = [
  "#######..#....#######",
  "#.....#.#...#.#.....#",
  "#.###.#...#.#.#.###.#",
  "#.###.#..##...#.###.#",
  "#.###.#.#.#.#.#.###.#",
  "#.....#..#..#.#.....#",
  "#######.#.#.#.#######",
  "...........##........",
  "#.#.#.#..#.#....#..#.",
  "#####...#.#...#...###",
  "...#..##....#...#####",
  "..#.#..#.##...#......",
  "####.###....#.#.#..##",
  "........##.#.#.#.#.#.",
  "#######....#.###...##",
  "#.....#....###.##....",
  "#.###.#.##.#.###...##",
  "#.###.#..##...##...#.",
  "#.###.#.#.#.#...###.#",
  "#.....#..##...###..#.",
  "#######.#.#.#.#.##.##",
];

test("a whole matrix equals the one another implementation drew", () => {
  assert.deepEqual(
    qrMatrix("Ember").map((row) => row.map((dark) => (dark ? "#" : ".")).join("")),
    EMBER,
  );
});

/** A minimal reader: format bits, unmask, zigzag, de-interleave, Reed-Solomon check, byte-mode text. */
function decode(matrix: boolean[][]): string {
  const size = matrix.length;
  const version = (size - 17) / 4;
  assert.ok(Number.isInteger(version), "a square of a version's size");
  const at = (x: number, y: number) => (matrix[y]![x] ? 1 : 0);
  // The format word is written twice; both copies must agree and be a valid level M word.
  let first = 0;
  const firstCells: [number, number][] = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  firstCells.forEach(([x, y], i) => (first |= at(x, y) << i));
  let second = 0;
  for (let i = 0; i < 8; i++) second |= at(size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) second |= at(8, size - 15 + i) << i;
  assert.equal(first, second, "both format copies agree");
  const mask = [0, 1, 2, 3, 4, 5, 6, 7].find((each) => formatBits(each) === first);
  assert.notEqual(mask, undefined, "the format word is level M with a mask");
  assert.equal(at(8, size - 8), 1, "the dark module");
  const masks = [
    (x: number, y: number) => (x + y) % 2 === 0,
    (_x: number, y: number) => y % 2 === 0,
    (x: number) => x % 3 === 0,
    (x: number, y: number) => (x + y) % 3 === 0,
    (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  // Where data may be: not a finder with its gap and format strips, not timing, not alignment, not version info.
  const centres = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]][version - 1]!;
  const isFunction = (x: number, y: number) => {
    if ((x < 9 && y < 9) || (x >= size - 8 && y < 9) || (x < 9 && y >= size - 8)) return true;
    if (x === 6 || y === 6) return true;
    if (version >= 7 && ((x >= size - 11 && y < 6) || (y >= size - 11 && x < 6))) return true;
    return centres.some((cx, i) => centres.some((cy, j) => !((i === 0 && j === 0) || (i === 0 && j === centres.length - 1) || (i === centres.length - 1 && j === 0)) && Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2));
  };
  const bits: number[] = [];
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let n = 0; n < size; n++) {
      const y = upward ? size - 1 - n : n;
      for (const x of [right, right - 1]) if (!isFunction(x, y)) bits.push(at(x, y) ^ (masks[mask!]!(x, y) ? 1 : 0));
    }
    upward = !upward;
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  // De-interleave with the version's block layout, then check every block's error correction.
  const layout: Record<number, [number, number[][]]> = {
    1: [10, [[1, 16]]], 2: [16, [[1, 28]]], 3: [26, [[1, 44]]], 4: [18, [[2, 32]]], 5: [24, [[2, 43]]], 6: [16, [[4, 27]]], 7: [18, [[4, 31]]], 8: [22, [[2, 38], [2, 39]]], 9: [22, [[3, 36], [2, 37]]], 10: [26, [[4, 43], [1, 44]]],
  } as never;
  const [ecCount, groups] = layout[version]!;
  const sizes = groups.flatMap(([count, length]) => new Array<number>(count!).fill(length!));
  const blocks = sizes.map(() => [] as number[]);
  let position = 0;
  for (let i = 0; i < Math.max(...sizes); i++) for (const [b, length] of sizes.entries()) if (i < length) blocks[b]!.push(bytes[position++]!);
  const ecs = sizes.map(() => [] as number[]);
  for (let i = 0; i < ecCount; i++) for (const ec of ecs) ec.push(bytes[position++]!);
  blocks.forEach((block, b) => assert.deepEqual(reedSolomon(block, ecCount), ecs[b], `block ${b} error correction`));
  const data = blocks.flat();
  const stream = data.map((byte) => byte.toString(2).padStart(8, "0")).join("");
  assert.equal(stream.slice(0, 4), "0100", "byte mode");
  const width = version < 10 ? 8 : 16;
  const length = parseInt(stream.slice(4, 4 + width), 2);
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = parseInt(stream.slice(4 + width + i * 8, 12 + width + i * 8), 2);
  return new TextDecoder().decode(out);
}

test("the matrix of each version reads back as its text", () => {
  const samples = ["Ember", "https://brackets.ember.example/desk/qa/organizer/check", "é-ü-日本語 ok", "x".repeat(62), "y".repeat(100), "z".repeat(122), "w".repeat(152), "v".repeat(180), "u".repeat(213)];
  const versions = new Set<number>();
  for (const text of samples) {
    const matrix = qrMatrix(text);
    versions.add((matrix.length - 17) / 4);
    assert.equal(decode(matrix), text);
  }
  assert.ok(versions.has(1) && versions.has(4) && versions.has(7) && versions.has(10), "versions with version info and a long length field are covered");
});

test("the SVG is inline, black on white with a quiet zone, and labels itself", () => {
  const svg = qrSvg("https://x.example/a", 'Code for "x" & <y>');
  assert.match(svg, /^<svg [^>]*viewBox="0 0 (\d+) \1"/);
  const size = Number(/viewBox="0 0 (\d+)/.exec(svg)![1]);
  assert.equal(size, qrMatrix("https://x.example/a").length + 8);
  assert.match(svg, /<rect [^>]*fill="#fff"/);
  assert.match(svg, /aria-label="Code for &#34;x&#34; &#38; &#60;y&#62;"/);
  assert.doesNotMatch(svg, /href=|<image|<script/);
});
