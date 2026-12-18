/** A point of a line, in the SVG's own units. */
export interface PathPoint {
  x: number;
  y: number;
}

const n2 = (value: number) => value.toFixed(2);

/**
 * A smooth line through the points, without corners, that never bends past them: between two days it
 * stays between their two values, so a count never seems to dip below zero or rise above its highest day.
 * Monotone cubic interpolation (Fritsch–Carlson, as d3's curveMonotoneX). The points go left to right.
 */
export function smoothPath(points: readonly PathPoint[]): string {
  const count = points.length;
  if (!count) return '';
  const start = `M${n2(points[0].x)} ${n2(points[0].y)}`;
  if (count === 1) return start;

  // The slope of each piece between two points
  const slopes = points.slice(1).map((point, i) => (point.y - points[i].y) / (point.x - points[i].x || 1));

  // The direction the line passes each point in: flat at a peak or a dip, never steeper than its neighbours
  const tangents = points.map(() => 0);
  for (let i = 1; i < count - 1; i++) {
    const [before, after] = [slopes[i - 1], slopes[i]];
    const [left, right] = [points[i].x - points[i - 1].x, points[i + 1].x - points[i].x];
    const mean = (before * right + after * left) / (left + right);
    tangents[i] = (Math.sign(before) + Math.sign(after)) * Math.min(Math.abs(before), Math.abs(after), Math.abs(mean) / 2) || 0;
  }
  if (count === 2) {
    tangents[0] = tangents[1] = slopes[0];
  } else {
    tangents[0] = (3 * slopes[0] - tangents[1]) / 2;
    tangents[count - 1] = (3 * slopes[count - 2] - tangents[count - 2]) / 2;
  }

  let path = start;
  for (let i = 0; i < count - 1; i++) {
    const [from, to] = [points[i], points[i + 1]];
    const third = (to.x - from.x) / 3;
    path +=
      ` C${n2(from.x + third)} ${n2(from.y + third * tangents[i])}` +
      ` ${n2(to.x - third)} ${n2(to.y - third * tangents[i + 1])}` +
      ` ${n2(to.x)} ${n2(to.y)}`;
  }
  return path;
}
