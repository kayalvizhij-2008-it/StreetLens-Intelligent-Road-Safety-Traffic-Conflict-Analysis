import type { ConflictCandidate, DetectionFrame, Homography, TrackedDetection } from './types';

export function findImageSpaceCandidates(frame: DetectionFrame, horizonSeconds = 3): ConflictCandidate[] {
  const diagonal = Math.hypot(frame.imageWidth, frame.imageHeight);
  const proximityThreshold = diagonal * 0.075;
  const output: ConflictCandidate[] = [];
  const agents = frame.detections;
  for (let i = 0; i < agents.length; i++) {
    for (let j = i + 1; j < agents.length; j++) {
      const a = agents[i];
      const b = agents[j];
      const ax = a.box.x + a.box.width / 2;
      const ay = a.box.y + a.box.height;
      const bx = b.box.x + b.box.width / 2;
      const by = b.box.y + b.box.height;
      const rx = bx - ax;
      const ry = by - ay;
      const vx = b.velocityPxPerSecond.x - a.velocityPxPerSecond.x;
      const vy = b.velocityPxPerSecond.y - a.velocityPxPerSecond.y;
      const speedSquared = vx * vx + vy * vy;
      const closestApproachSeconds = speedSquared < 1 ? 0 : Math.max(0, Math.min(horizonSeconds, -(rx * vx + ry * vy) / speedSquared));
      const separationPx = Math.hypot(rx + vx * closestApproachSeconds, ry + vy * closestApproachSeconds);
      if (separationPx <= proximityThreshold) output.push({ firstTrackId: a.trackId, secondTrackId: b.trackId, firstClass: a.category, secondClass: b.category, closestApproachSeconds, separationPx });
    }
  }
  return output;
}

export function solveHomography(points: { image: { x: number; y: number }; ground: { x: number; z: number } }[], imageWidth: number, imageHeight: number): Homography | null {
  if (points.length !== 4 || imageWidth <= 0 || imageHeight <= 0) return null;
  const uniqueImagePoints = new Set(points.map((point) => `${point.image.x.toFixed(1)},${point.image.y.toFixed(1)}`));
  const uniqueGroundPoints = new Set(points.map((point) => `${point.ground.x.toFixed(3)},${point.ground.z.toFixed(3)}`));
  if (uniqueImagePoints.size !== 4 || uniqueGroundPoints.size !== 4) return null;
  const maxImageArea = triangleArea(points.map((point) => point.image));
  const maxGroundArea = triangleArea(points.map((point) => ({ x: point.ground.x, y: point.ground.z })));
  if (maxImageArea < 20 || maxGroundArea < 0.05) return null;
  const equations: number[][] = [];
  for (const point of points) {
    const { x: u, y: v } = point.image;
    const { x, z } = point.ground;
    equations.push([u, v, 1, 0, 0, 0, -x * u, -x * v, x]);
    equations.push([0, 0, 0, u, v, 1, -z * u, -z * v, z]);
  }
  for (let column = 0; column < 8; column++) {
    let pivot = column;
    for (let row = column + 1; row < 8; row++) if (Math.abs(equations[row][column]) > Math.abs(equations[pivot][column])) pivot = row;
    if (Math.abs(equations[pivot][column]) < 1e-10) return null;
    [equations[column], equations[pivot]] = [equations[pivot], equations[column]];
    const divisor = equations[column][column];
    for (let k = column; k <= 8; k++) equations[column][k] /= divisor;
    for (let row = 0; row < 8; row++) {
      if (row === column) continue;
      const factor = equations[row][column];
      for (let k = column; k <= 8; k++) equations[row][k] -= factor * equations[column][k];
    }
  }
  const values = equations.map((row) => row[8]).concat(1);
  if (values.some((value) => !Number.isFinite(value))) return null;
  return { values, imageWidth, imageHeight };
}

export function projectToGround(point: { x: number; y: number }, homography: Homography): { x: number; z: number } | null {
  if (point.x < 0 || point.y < 0 || point.x > homography.imageWidth || point.y > homography.imageHeight) return null;
  const h = homography.values;
  const denominator = h[6] * point.x + h[7] * point.y + h[8];
  if (!Number.isFinite(denominator) || Math.abs(denominator) < 1e-8) return null;
  const x = (h[0] * point.x + h[1] * point.y + h[2]) / denominator;
  const z = (h[3] * point.x + h[4] * point.y + h[5]) / denominator;
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
}

function triangleArea(points: { x: number; y: number }[]): number {
  let maximum = 0;
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) for (let k = j + 1; k < points.length; k++) {
    const a = points[i], b = points[j], c = points[k];
    maximum = Math.max(maximum, Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))/2);
  }
  return maximum;
}

export function calibratedSpeedMetersPerSecond(current: TrackedDetection, previous: TrackedDetection, homography: Homography): number | null {
  const dt = (current.observedAtMs - previous.observedAtMs) / 1000;
  if (dt <= 0) return null;
  const a = projectToGround({ x: current.box.x + current.box.width / 2, y: current.box.y + current.box.height }, homography);
  const b = projectToGround({ x: previous.box.x + previous.box.width / 2, y: previous.box.y + previous.box.height }, homography);
  if (!a || !b) return null;
  return Math.hypot(a.x - b.x, a.z - b.z) / dt;
}
