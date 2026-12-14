/// <reference lib="webworker" />
import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';
import { associateDetections } from '../cv/tracker';
import type { RawDetection, TrackState, VisionWorkerRequest, VisionWorkerResponse } from '../cv/types';

const scope = self as DedicatedWorkerGlobalScope;
const WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const SUPPORTED = new Set(['person', 'car', 'bus', 'motorcycle']);
let detector: ObjectDetector | null = null;
let tracks: TrackState[] = [];
let nextId = 1;
let modelTask: Promise<void> | null = null;
let lastThreshold = -1;
let visionFileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
let modelBytes: Uint8Array | null = null;
let lastVideoTimestampMs = -1;

function post(message: VisionWorkerResponse) { scope.postMessage(message); }

async function initialize(modelUrl: string, scoreThreshold: number) {
  if (modelTask) return modelTask;
  modelTask = (async () => {
    post({ type: 'status', status: 'loading', message: 'Loading local vision runtime and detector model…' });
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
    visionFileset = fileset;
    const response = await fetch(modelUrl, { cache: 'force-cache' });
    if (!response.ok || !response.body) throw new Error(`Model download failed (HTTP ${response.status}).`);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    const totalHeader = Number(response.headers.get('content-length'));
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      chunks.push(value);
      loaded += value.byteLength;
      post({ type: 'progress', loaded, total: Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : null });
    }
    const bytes = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    modelBytes = bytes;
    detector = await ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: bytes },
      runningMode: 'VIDEO',
      scoreThreshold,
      maxResults: 30,
      categoryAllowlist: [...SUPPORTED],
    });
    post({ type: 'status', status: 'ready', message: 'Local detector ready · frames stay in this browser.' });
  })();
  return modelTask;
}

async function processFrame(bitmap: ImageBitmap, timestampMs: number, threshold: number) {
  try {
    if (!detector) throw new Error('Detector is not ready.');
    if (timestampMs <= lastVideoTimestampMs) {
      tracks = [];
      detector.close();
      if (!visionFileset || !modelBytes) throw new Error('The detector could not reset after seeking in the clip.');
      detector = await ObjectDetector.createFromOptions(visionFileset, {
        baseOptions: { modelAssetBuffer: modelBytes }, runningMode: 'VIDEO', scoreThreshold: threshold, maxResults: 30, categoryAllowlist: [...SUPPORTED],
      });
      lastVideoTimestampMs = -1;
      lastThreshold = threshold;
    }
    if (lastThreshold !== threshold) {
      await detector.setOptions({ scoreThreshold: threshold });
      lastThreshold = threshold;
    }
    const result = detector.detectForVideo(bitmap, timestampMs);
    lastVideoTimestampMs = timestampMs;
    const raw: RawDetection[] = result.detections.flatMap((detection) => {
      const bounds = detection.boundingBox;
      const category = detection.categories.find((item) => SUPPORTED.has(item.categoryName.toLowerCase()));
      if (!bounds || !category) return [];
      const label = category.categoryName.toLowerCase() as RawDetection['category'];
      return [{ category: label, confidence: category.score, box: { x: bounds.originX, y: bounds.originY, width: bounds.width, height: bounds.height } }];
    });
    const associated = associateDetections(raw, tracks, timestampMs, nextId);
    tracks = associated.tracks;
    nextId = associated.nextId;
    post({ type: 'detections', frame: { detections: associated.detections, imageWidth: bitmap.width, imageHeight: bitmap.height, timestampMs } });
  } finally {
    bitmap.close();
  }
}

scope.onmessage = (event: MessageEvent<VisionWorkerRequest>) => {
  const message = event.data;
  if (message.type === 'initialize') {
    void initialize(message.modelUrl, message.scoreThreshold).catch((error: unknown) => {
      post({ type: 'error', message: error instanceof Error ? error.message : 'The vision model could not be initialized.' });
    });
  } else if (message.type === 'frame') {
    void processFrame(message.bitmap, message.timestampMs, message.scoreThreshold).catch((error: unknown) => {
      post({ type: 'error', message: error instanceof Error ? error.message : 'Frame inference failed.' });
    });
  } else if (message.type === 'dispose') {
    detector?.close();
    detector = null;
    tracks = [];
    modelTask = null;
    visionFileset = null;
    modelBytes = null;
    lastVideoTimestampMs = -1;
    lastThreshold = -1;
  } else if (message.type === 'threshold') {
    if (detector) {
      lastThreshold = message.scoreThreshold;
      void detector.setOptions({ scoreThreshold: message.scoreThreshold }).catch((error: unknown) => {
        post({ type: 'error', message: error instanceof Error ? error.message : 'Could not change the confidence threshold.' });
      });
    }
  }
};

export {};
