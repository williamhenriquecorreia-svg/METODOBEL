/**
 * 100% Local ISO/IEC 18004 QR Code Generator (Byte mode, ECC Level M).
 * Generates crisp local SVG QR matrices for `otpauth://` URIs without any external HTTP requests.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function getGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function computeEcc(data: Uint8Array, eccCount: number): Uint8Array {
  const gen = getGeneratorPoly(eccCount);
  const res = new Uint8Array(data.length + eccCount);
  res.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const factor = res[i];
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      res[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return res.slice(data.length);
}

// Level M capacity & RS block table for Versions 1..15
// [version, dataCodewords, ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw, alignCoords]
interface VersionSpec {
  version: number;
  totalData: number;
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  align: number[];
}

const VERSION_SPECS_M: VersionSpec[] = [
  { version: 1, totalData: 16, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, align: [] },
  { version: 2, totalData: 28, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, align: [6, 18] },
  { version: 3, totalData: 44, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, align: [6, 22] },
  { version: 4, totalData: 64, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, align: [6, 26] },
  { version: 5, totalData: 86, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, align: [6, 30] },
  { version: 6, totalData: 108, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, align: [6, 34] },
  { version: 7, totalData: 124, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, align: [6, 22, 38] },
  { version: 8, totalData: 154, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, align: [6, 24, 42] },
  { version: 9, totalData: 182, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, align: [6, 26, 46] },
  { version: 10, totalData: 216, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, align: [6, 28, 50] },
  { version: 11, totalData: 254, ecPerBlock: 30, g1Blocks: 1, g1Data: 50, g2Blocks: 4, g2Data: 51, align: [6, 30, 54] },
  { version: 12, totalData: 290, ecPerBlock: 22, g1Blocks: 6, g1Data: 36, g2Blocks: 2, g2Data: 37, align: [6, 32, 58] },
  { version: 13, totalData: 334, ecPerBlock: 22, g1Blocks: 8, g1Data: 37, g2Blocks: 1, g2Data: 38, align: [6, 34, 62] },
  { version: 14, totalData: 365, ecPerBlock: 24, g1Blocks: 4, g1Data: 40, g2Blocks: 5, g2Data: 41, align: [6, 26, 46, 66] },
  { version: 15, totalData: 415, ecPerBlock: 24, g1Blocks: 5, g1Data: 41, g2Blocks: 5, g2Data: 42, align: [6, 26, 48, 70] },
];

const VERSION_INFO_BITS: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
  11: 0x0bbf6,
  12: 0x0c762,
  13: 0x0d847,
  14: 0x0e60d,
  15: 0x0f928,
};

// Precomputed 15-bit BCH + 0x5412 mask for ECC Level M (00) and masks 0..7
const FORMAT_INFO_M: number[] = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

function selectVersion(byteLen: number): VersionSpec {
  for (const spec of VERSION_SPECS_M) {
    const countBits = spec.version >= 10 ? 16 : 8;
    const headerBytes = Math.ceil((4 + countBits) / 8);
    const totalBitsNeeded = 4 + countBits + byteLen * 8;
    if (totalBitsNeeded <= spec.totalData * 8 && byteLen + headerBytes <= spec.totalData) {
      return spec;
    }
  }
  throw new Error('Conteúdo excede capacidade suportada para QR Code local.');
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8);
  }

  const maxBits = spec.totalData * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < terminator; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(spec.totalData);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) {
      b = (b << 1) | bits[i + j];
    }
    codewords[idx++] = b;
  }

  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (idx < spec.totalData) {
    codewords[idx++] = pads[padIdx % 2];
    padIdx += 1;
  }

  return codewords;
}

function interleaveBlocks(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let b = 0; b < spec.g1Blocks; b += 1) {
    const slice = data.slice(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(slice);
    eccBlocks.push(computeEcc(slice, spec.ecPerBlock));
  }
  for (let b = 0; b < spec.g2Blocks; b += 1) {
    const slice = data.slice(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(slice);
    eccBlocks.push(computeEcc(slice, spec.ecPerBlock));
  }

  const result: number[] = [];
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) result.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ecc of eccBlocks) {
      result.push(ecc[i]);
    }
  }

  return new Uint8Array(result);
}

function placeFunctionPatterns(spec: VersionSpec): {
  size: number;
  modules: Int8Array; // 1 dark, 0 light, -1 unset
  reserved: Uint8Array; // 1 reserved
} {
  const size = spec.version * 4 + 17;
  const modules = new Int8Array(size * size).fill(-1);
  const reserved = new Uint8Array(size * size);

  const setModule = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r * size + c] = dark ? 1 : 0;
    reserved[r * size + c] = 1;
  };

  const drawFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inOuter &&
          (r === 0 ||
            r === 6 ||
            c === 0 ||
            c === 6 ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setModule(rr, cc, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  const coords = spec.align;
  for (const rCenter of coords) {
    for (const cCenter of coords) {
      if (
        (rCenter <= 8 && cCenter <= 8) ||
        (rCenter <= 8 && cCenter >= size - 9) ||
        (rCenter >= size - 9 && cCenter <= 8)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setModule(rCenter + dr, cCenter + dc, dark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    if (!reserved[6 * size + i]) setModule(6, i, i % 2 === 0);
    if (!reserved[i * size + 6]) setModule(i, 6, i % 2 === 0);
  }

  // Dark module
  setModule(size - 8, 8, true);

  // Reserve format info areas
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      reserved[8 * size + i] = 1;
      reserved[i * size + 8] = 1;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8 * size + (size - 1 - i)] = 1;
    if (i < 7) reserved[(size - 1 - i) * size + 8] = 1;
  }

  // Version info areas for v >= 7
  if (spec.version >= 7) {
    const vBits = VERSION_INFO_BITS[spec.version];
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      setModule(a, b, bit);
      setModule(b, a, bit);
    }
  }

  return { size, modules, reserved };
}

function placeDataBits(
  size: number,
  modules: Int8Array,
  reserved: Uint8Array,
  codewords: Uint8Array
): void {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let dir = -1; // up first
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = dir === -1 ? size - 1 - step : step;
      for (let colOffset = 0; colOffset < 2; colOffset += 1) {
        const c = right - colOffset;
        if (reserved[r * size + c]) continue;
        let bit = false;
        if (bitIndex < totalBits) {
          bit = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex += 1;
        }
        modules[r * size + c] = bit ? 1 : 0;
      }
    }
    dir = -dir;
  }
}

function maskBit(maskId: number, r: number, c: number): boolean {
  switch (maskId) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function applyFormatInfo(size: number, modules: Int8Array, maskId: number): void {
  const info = FORMAT_INFO_M[maskId];
  for (let i = 0; i < 15; i += 1) {
    const bit = ((info >>> i) & 1) === 1 ? 1 : 0;
    if (i < 6) modules[i * size + 8] = bit;
    else if (i < 8) modules[(i + 1) * size + 8] = bit;
    else modules[(size - 15 + i) * size + 8] = bit;

    if (i < 8) modules[8 * size + (size - i - 1)] = bit;
    else if (i < 9) modules[8 * size + (15 - i)] = bit;
    else modules[8 * size + (14 - i)] = bit;
  }
}

function computePenaltyScore(size: number, modules: Int8Array): number {
  let score = 0;

  // Rule 1: adjacent modules in row/column
  for (let r = 0; r < size; r += 1) {
    let runColor = -1;
    let runLen = 0;
    for (let c = 0; c < size; c += 1) {
      const color = modules[r * size + c];
      if (color === runColor) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = color;
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = -1;
    let runLen = 0;
    for (let r = 0; r < size; r += 1) {
      const color = modules[r * size + c];
      if (color === runColor) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = color;
        runLen = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r * size + c];
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        score += 3;
      }
    }
  }

  // Rule 4: balance dark vs light
  let darkCount = 0;
  for (let i = 0; i < modules.length; i += 1) {
    if (modules[i] === 1) darkCount += 1;
  }
  const pct = (darkCount * 100) / (size * size);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  score += k * 10;

  return score;
}

export interface QrMatrix {
  size: number;
  version: number;
  modules: boolean[][];
}

export function generateQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = selectVersion(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, spec);
  const stream = interleaveBlocks(dataCodewords, spec);
  const base = placeFunctionPatterns(spec);
  placeDataBits(base.size, base.modules, base.reserved, stream);

  let bestScore = Infinity;
  let bestModules = new Int8Array(base.modules);

  for (let maskId = 0; maskId < 8; maskId += 1) {
    const candidate = new Int8Array(base.modules);
    for (let r = 0; r < base.size; r += 1) {
      for (let c = 0; c < base.size; c += 1) {
        if (!base.reserved[r * base.size + c] && maskBit(maskId, r, c)) {
          candidate[r * base.size + c] ^= 1;
        }
      }
    }
    applyFormatInfo(base.size, candidate, maskId);
    const penalty = computePenaltyScore(base.size, candidate);
    if (penalty < bestScore) {
      bestScore = penalty;
      bestModules = candidate;
    }
  }

  const modules: boolean[][] = [];
  for (let r = 0; r < base.size; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < base.size; c += 1) {
      row.push(bestModules[r * base.size + c] === 1);
    }
    modules.push(row);
  }

  return { size: base.size, version: spec.version, modules };
}

export function generateQrSvgString(text: string, margin = 4): string {
  const { size, modules } = generateQrMatrix(text);
  const viewSize = size + margin * 2;
  const rects: string[] = [];

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) {
        rects.push(`M${c + margin},${r + margin}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges"><rect width="${viewSize}" height="${viewSize}" fill="#ffffff"/><path d="${rects.join('')}" fill="#09090b"/></svg>`;
}
