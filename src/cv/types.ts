export type RoadUserClass = 'person' | 'car' | 'bus' | 'motorcycle';

export interface ImageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RawDetection {
  category: RoadUserClass;
  confidence: number;
  box: ImageBox;
}

export interface TrackedDetection extends RawDetection {
  trackId: string;
  observedAtMs: number;
  velocityPxPerSecond: { x: number; y: number };
}

export interface TrackState {
  id: string;
  category: RoadUserClass;
  box: ImageBox;
  center: { x: number; y: number };
  velocityPxPerSecond: { x: number; y: number };
  lastSeenMs: number;
}

export interface DetectionFrame {
  detections: TrackedDetection[];
  imageWidth: number;
  imageHeight: number;
  timestampMs: number;
}

export type VisionWorkerRequest =
  | { type: 'initialize'; modelUrl: string; scoreThreshold: number }
  | { type: 'frame'; bitmap: ImageBitmap; timestampMs: number; scoreThreshold: number }
  | { type: 'threshold'; scoreThreshold: number }
  | { type: 'dispose' };

export type VisionWorkerResponse =
  | { type: 'status'; status: 'loading' | 'ready'; message: string }
  | { type: 'progress'; loaded: number; total: number | null }
  | { type: 'detections'; frame: DetectionFrame }
  | { type: 'error'; message: string };

export interface CalibrationPoint {
  image: { x: number; y: number };
  ground: { x: number; z: number };
}

export interface Homography {
  values: number[];
  imageWidth: number;
  imageHeight: number;
}

export interface ConflictCandidate {
  firstTrackId: string;
  secondTrackId: string;
  firstClass: RoadUserClass;
  secondClass: RoadUserClass;
  closestApproachSeconds: number;
  separationPx: number;
}
