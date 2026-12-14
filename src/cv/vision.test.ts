import assert from 'node:assert/strict';
import test from 'node:test';
import { findImageSpaceCandidates, projectToGround, solveHomography } from './analysis';
import { associateDetections } from './tracker';
import type { DetectionFrame, RawDetection } from './types';

const box = (x: number, y: number, width = 20, height = 30) => ({ x, y, width, height });
const detection = (x: number, category: RawDetection['category'] = 'person'): RawDetection => ({ category, confidence: 0.9, box: box(x, 20) });

test('IoU tracker keeps a stable identity and estimates image-space motion', () => {
  const first = associateDetections([detection(20)], [], 1000, 1);
  const next = associateDetections([detection(26)], first.tracks, 1500, first.nextId);
  assert.equal(first.detections[0].trackId, 'SL-001');
  assert.equal(next.detections[0].trackId, 'SL-001');
  assert.ok(Math.abs(next.detections[0].velocityPxPerSecond.x - 12) < 0.01);
});

test('expired tracks do not retain an identity after a long occlusion', () => {
  const first = associateDetections([detection(20)], [], 0, 1);
  const next = associateDetections([detection(20)], first.tracks, 3000, first.nextId);
  assert.equal(next.detections[0].trackId, 'SL-002');
});

test('four-point homography maps image coordinates to known ground coordinates', () => {
  const transform = solveHomography([
    { image: { x: 0, y: 0 }, ground: { x: 0, z: 0 } },
    { image: { x: 100, y: 0 }, ground: { x: 10, z: 0 } },
    { image: { x: 100, y: 100 }, ground: { x: 10, z: 10 } },
    { image: { x: 0, y: 100 }, ground: { x: 0, z: 10 } },
  ], 100, 100);
  assert.ok(transform);
  const projected = projectToGround({ x: 50, y: 25 }, transform);
  assert.ok(projected);
  assert.ok(Math.abs(projected.x - 5) < 0.001);
  assert.ok(Math.abs(projected.z - 2.5) < 0.001);
});

test('homography rejects duplicate or degenerate control points', () => {
  const points = [0, 1, 2, 3].map((index) => ({ image: { x: index * 20, y: 0 }, ground: { x: index * 2, z: 0 } }));
  assert.equal(solveHomography(points, 100, 100), null);
});

test('analysis labels constant-velocity proximity as image-space candidates only', () => {
  const moving = (trackId: string, category: RawDetection['category'], x: number, vx: number) => ({ ...detection(x, category), trackId, observedAtMs: 1000, velocityPxPerSecond: { x: vx, y: 0 } });
  const frame: DetectionFrame = { imageWidth: 640, imageHeight: 360, timestampMs: 1000, detections: [moving('SL-001', 'person', 20, 20), moving('SL-002', 'car', 170, -20)] };
  const candidates = findImageSpaceCandidates(frame, 3);
  assert.equal(candidates.length, 1);
  assert.ok(candidates[0].separationPx < 60);
  assert.equal(findImageSpaceCandidates({ ...frame, detections: [moving('SL-001', 'person', 20, 0), moving('SL-002', 'car', 400, 0)] }).length, 0);
});
