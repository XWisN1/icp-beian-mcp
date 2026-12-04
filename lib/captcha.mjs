/**
 * Slider-captcha solver used by the MIIT ICP query endpoint.
 *
 * The endpoint returns:
 *   bigImage   - 500x190 background with a square cut-out filled by a flat,
 *                semi-transparent colour
 *   smallImage - the 70x70 puzzle piece that belongs in the hole
 *   height     - vertical offset of the hole
 *
 * The hole is the only sizeable perfectly flat region in the picture, so we
 * scan every possible x at the given y and pick the window with the lowest
 * RGB variance (ties are broken by brightness, because the cut-out overlay is
 * lighter than most of the artwork).
 */
import { PNG } from 'pngjs';

const MARGIN = 3;

export function decodePng(buffer) {
  return PNG.sync.read(buffer);
}

export function findGapX(bigPng, smallPng, height) {
  const big = decodePng(bigPng);
  const small = decodePng(smallPng);
  const w = small.width;
  const h = small.height;
  const y0 = Math.max(0, Math.min(big.height - h, Number.isFinite(height) ? Math.round(height) : 0));

  if (big.width <= w || big.height <= h) {
    throw new Error(`captcha image too small: ${big.width}x${big.height}, piece ${w}x${h}`);
  }

  const innerW = w - MARGIN * 2;
  const innerH = h - MARGIN * 2;
  const innerPixels = innerW * innerH;

  const candidates = [];

  for (let x = 0; x <= big.width - w; x++) {
    let sr = 0, sg = 0, sb = 0;
    let sr2 = 0, sg2 = 0, sb2 = 0;

    for (let dy = MARGIN; dy < h - MARGIN; dy++) {
      const row = (y0 + dy) * big.width;
      for (let dx = MARGIN; dx < w - MARGIN; dx++) {
        const i = (row + x + dx) * 4;
        const r = big.data[i];
        const g = big.data[i + 1];
        const b = big.data[i + 2];
        sr += r; sg += g; sb += b;
        sr2 += r * r; sg2 += g * g; sb2 += b * b;
      }
    }

    const variance =
      (sr2 / innerPixels - (sr / innerPixels) ** 2) +
      (sg2 / innerPixels - (sg / innerPixels) ** 2) +
      (sb2 / innerPixels - (sb / innerPixels) ** 2);
    const lum = (sr + sg + sb) / (innerPixels * 3);

    candidates.push({ x, variance, lum });
  }

  const minVariance = Math.min(...candidates.map((c) => c.variance));
  if (minVariance > 40) {
    throw new Error(`captcha hole not found (variance=${minVariance.toFixed(2)})`);
  }

  // A flat window can slide a few pixels inside the hole while staying flat.
  // Collect the contiguous plateau of (near-)perfect windows; its centre is
  // the hole's true x position.
  const flat = candidates.filter((c) => c.variance <= Math.max(minVariance + 0.5, 0.5));
  const runs = [];
  for (const c of flat) {
    const last = runs[runs.length - 1];
    if (last && c.x === last.maxX + 1) {
      last.maxX = c.x;
      last.lum += c.lum;
      last.n += 1;
      last.variance = Math.min(last.variance, c.variance);
    } else {
      runs.push({ minX: c.x, maxX: c.x, lum: c.lum, n: 1, variance: c.variance });
    }
  }

  runs.sort((a, b) => (b.lum / b.n) - (a.lum / a.n) || b.n - a.n);
  const run = runs[0];
  const centre = Math.round((run.minX + run.maxX) / 2);

  // Refine to the exact hole boundary: read the flat fill colour at the
  // centre, then find the contiguous run of columns that are almost entirely
  // that colour.
  const px = (x, y) => {
    const i = (y * big.width + x) * 4;
    return [big.data[i], big.data[i + 1], big.data[i + 2]];
  };
  const [fr, fg, fb] = px(Math.min(centre + Math.floor(w / 2), big.width - 1), y0 + Math.floor(h / 2));
  const from = Math.max(0, centre - 12);
  const to = Math.min(big.width - 1, centre + w + 12);
  const columnCounts = [];
  for (let x = from; x <= to; x++) {
    let n = 0;
    for (let y = y0; y < y0 + h; y++) {
      const [r, g, b] = px(x, y);
      if (Math.abs(r - fr) <= 2 && Math.abs(g - fg) <= 2 && Math.abs(b - fb) <= 2) n++;
    }
    columnCounts.push({ x, n });
  }
  const filled = columnCounts.filter((c) => c.n >= h * 0.6);
  const holeRuns = [];
  for (const c of filled) {
    const last = holeRuns[holeRuns.length - 1];
    if (last && c.x === last.maxX + 1) last.maxX = c.x;
    else holeRuns.push({ minX: c.x, maxX: c.x });
  }
  const hole = holeRuns.find((r) => r.minX - 5 <= centre && centre <= r.maxX + 5) || null;
  if (hole && hole.maxX - hole.minX >= w * 0.7) {
    return {
      x: hole.minX,
      variance: run.variance,
      brightness: run.lum / run.n,
      y: y0,
      size: { w, h },
      plateau: [run.minX, run.maxX],
      hole: [hole.minX, hole.maxX],
    };
  }

  return {
    x: centre,
    variance: run.variance,
    brightness: run.lum / run.n,
    y: y0,
    size: { w, h },
    plateau: [run.minX, run.maxX],
  };
}
