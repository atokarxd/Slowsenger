import { PathPoint, smoothPath } from './smooth-path';

/** The curve's pieces, as their start, two handles and end. */
function pieces(path: string): PathPoint[][] {
  const numbers = path.replace(/[MC]/g, ' ').trim().split(/\s+/).map(Number);
  const points: PathPoint[] = [];
  for (let i = 0; i < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
  const result: PathPoint[][] = [];
  for (let i = 0; i + 3 < points.length; i += 3) result.push(points.slice(i, i + 4));
  return result;
}

/** Where a piece is at t (0..1). */
function at([a, b, c, d]: PathPoint[], t: number): PathPoint {
  const u = 1 - t;
  const mix = (k: 'x' | 'y') => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
  return { x: mix('x'), y: mix('y') };
}

const week = (...ys: number[]) => ys.map((y, i) => ({ x: (i * 100) / (ys.length - 1), y }));

describe('smoothPath', () => {
  it('goes through every point with curves, not corners', () => {
    const points = week(75, 50, 100, 0, 25, 62.5, 37.5);
    const path = smoothPath(points);
    expect(path.startsWith('M0.00 75.00 C')).toBe(true);
    expect(path.match(/C/g)).toHaveLength(6);
    expect(pieces(path).map((piece) => piece[3])).toEqual(points.slice(1).map((p) => ({ x: +p.x.toFixed(2), y: p.y })));
  });

  it('never bends past the two days it joins', () => {
    const points = week(75, 50, 100, 0, 25, 62.5, 37.5);
    for (const [i, piece] of pieces(smoothPath(points)).entries()) {
      const [low, high] = [Math.min(points[i].y, points[i + 1].y), Math.max(points[i].y, points[i + 1].y)];
      for (let t = 0; t <= 1; t += 0.05) {
        const { y } = at(piece, t);
        expect(y).toBeGreaterThanOrEqual(low - 0.01);
        expect(y).toBeLessThanOrEqual(high + 0.01);
      }
    }
  });

  it('is flat at a peak, and stays flat where nothing changes', () => {
    const [, second] = pieces(smoothPath(week(50, 0, 50)));
    expect(second[1].y).toBe(0); // leaves the peak flat
    expect(smoothPath(week(100, 100, 100))).toBe('M0.00 100.00 C16.67 100.00 33.33 100.00 50.00 100.00 C66.67 100.00 83.33 100.00 100.00 100.00');
  });

  it('copes with one or two points', () => {
    expect(smoothPath([])).toBe('');
    expect(smoothPath([{ x: 0, y: 40 }])).toBe('M0.00 40.00');
    expect(smoothPath([{ x: 0, y: 100 }, { x: 100, y: 0 }])).toBe('M0.00 100.00 C33.33 66.67 66.67 33.33 100.00 0.00');
  });
});
