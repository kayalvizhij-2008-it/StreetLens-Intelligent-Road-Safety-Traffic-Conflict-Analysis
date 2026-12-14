import type { ImageBox, RawDetection, TrackState, TrackedDetection } from './types';

const centerOf = (box: ImageBox) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

function intersectionOverUnion(a: ImageBox, b: ImageBox): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}

export function associateDetections(
  detections: RawDetection[],
  previousTracks: TrackState[],
  timestampMs: number,
  nextId: number,
): { detections: TrackedDetection[]; tracks: TrackState[]; nextId: number } {
  const candidates: { detectionIndex: number; trackIndex: number; score: number }[] = [];
  detections.forEach((detection, detectionIndex) => {
    const current = centerOf(detection.box);
    previousTracks.forEach((track, trackIndex) => {
      if (track.category !== detection.category) return;
      const dt = Math.max(0, (timestampMs - track.lastSeenMs) / 1000);
      if (dt > 1.6) return;
      const predicted = {
        x: track.center.x + track.velocityPxPerSecond.x * dt,
        y: track.center.y + track.velocityPxPerSecond.y * dt,
      };
      const distance = Math.hypot(current.x - predicted.x, current.y - predicted.y);
      const maxDistance = Math.max(44, Math.hypot(detection.box.width, detection.box.height) * 1.25);
      const iou = intersectionOverUnion(detection.box, track.box);
      if (iou >= 0.08 || distance <= maxDistance) {
        candidates.push({ detectionIndex, trackIndex, score: iou * 2 + Math.max(0, 1 - distance / maxDistance) });
      }
    });
  });

  candidates.sort((a, b) => b.score - a.score);
  const usedDetections = new Set<number>();
  const usedTracks = new Set<number>();
  const matched = new Map<number, TrackState>();
  for (const candidate of candidates) {
    if (usedDetections.has(candidate.detectionIndex) || usedTracks.has(candidate.trackIndex)) continue;
    usedDetections.add(candidate.detectionIndex);
    usedTracks.add(candidate.trackIndex);
    matched.set(candidate.detectionIndex, previousTracks[candidate.trackIndex]);
  }

  let currentId = nextId;
  const tracked: TrackedDetection[] = [];
  const tracks: TrackState[] = [];
  detections.forEach((detection, index) => {
    const center = centerOf(detection.box);
    const previous = matched.get(index);
    const dt = previous ? Math.max(0.001, (timestampMs - previous.lastSeenMs) / 1000) : 0;
    const velocity = previous
      ? { x: (center.x - previous.center.x) / dt, y: (center.y - previous.center.y) / dt }
      : { x: 0, y: 0 };
    const trackId = previous?.id ?? `SL-${String(currentId++).padStart(3, '0')}`;
    tracked.push({ ...detection, trackId, observedAtMs: timestampMs, velocityPxPerSecond: velocity });
    tracks.push({ id: trackId, category: detection.category, box: detection.box, center, velocityPxPerSecond: velocity, lastSeenMs: timestampMs });
  });

  previousTracks.forEach((track, index) => {
    if (!usedTracks.has(index) && timestampMs - track.lastSeenMs <= 1600) tracks.push(track);
  });
  return { detections: tracked, tracks, nextId: currentId };
}
