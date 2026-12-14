# StreetLens

StreetLens is a browser-only road-scene exploration prototype for vulnerable road-user safety. It combines a deterministic 3D simulation with optional on-device video detection. It has no application backend.

## Views

- **Overview** — platform status, capabilities, a 3D simulation preview, and one-click scenario launches.
- **Simulation** — deterministic swept-path, occlusion, trajectory, and hypothetical counterfactual demonstrations. Values shown here are simulation values.
- **Video Lab** — MP4/WebM preview, a one-click real traffic sample, frame stepping, local object detection, tracking overlays, confidence controls, live analysis summaries, CSV/JSON exports, and optional four-point ground-plane calibration.
- **Analysis** — tracks, sampled image-space paths, constant-velocity proximity candidates, and measurement provenance.
- **Report** — print-to-PDF and CSV export of current detections and available measurements.
- **Research** — surrogate safety definitions, intended datasets, and literature anchors.

## Technology

- Vite, React, TypeScript, Tailwind CSS
- Three.js, React Three Fiber, Drei for the explicitly labeled deterministic simulation
- MediaPipe Tasks Vision `1.4.0`, EfficientDet Lite0 COCO detector, Web Worker, and IoU/motion association for local video detection
- Node's built-in test runner through `tsx`

## Install and run

```powershell
git clone https://github.com/kayalvizhij-2008-it/StreetLens-Intelligent-Road-Safety-Traffic-Conflict-Analysis.git
cd StreetLens-Intelligent-Road-Safety-Traffic-Conflict-Analysis
npm install
npm run dev
```

The Vite development URL is `http://localhost:5173/`.

## Local video processing and privacy

Choose an MP4 or WebM file (up to 500 MB) in Video Lab. The browser creates an object URL and decodes frames locally. At most one frame is sampled per configured interval (300–2000 ms); input frames are resized to at most 640×360, transferred to a dedicated worker, and closed after inference. The worker performs detection and association without sending frame data to a server. No video-frame telemetry or frame contents are logged.

Use **Load sample video** to play real Golden Gate Bridge traffic footage hosted by Wikimedia Commons, then choose **Start local detection** to analyze it in the browser. The sample is credited to Editor under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) with its [Wikimedia Commons source page](https://commons.wikimedia.org/wiki/File:Traffic_on_bridge_at_night.webm). After detections appear, download the sampled results as CSV or a JSON report. Exports contain the last 80 sampled frames and label proximity cues as image-space review prompts, not collision predictions.

The detector is lazy: it loads only after **Start local detection**. On first use, the browser downloads the MediaPipe WebAssembly runtime from jsDelivr and the EfficientDet Lite0 model from Google Cloud Storage. These asset requests expose ordinary request metadata to those hosts, but StreetLens does not send video frames, thumbnails, detections, or clip names to them. The model and runtime remain in browser memory/cache. The source URLs and version are in `src/workers/detector.worker.ts`. To run without those hosts, serve matching MediaPipe WASM files and model weights locally and update `WASM_BASE` and the model URL there.

COCO classes are filtered to `person`, `car`, `bus`, and `motorcycle`. Detection confidence is the model score, not a calibrated probability. Inference uses a 640×360 input cap and an adjustable 300–2000 ms interval so video playback remains responsive on modest devices. If Web Workers, `createImageBitmap`, model download, WASM initialization, or video decoding fails, the Video Lab shows an error; it does not substitute simulated detections. The deterministic simulation remains available as a separate view.

The tracker uses same-class greedy IoU association with a constant-velocity centre estimate and a 1.6 second lost-track expiry. IDs can change after longer occlusion, clip seeks, or ambiguous overlaps. Seeking backwards resets the worker's temporal model state and active tracks.

## Analysis units and limitations

- Uncalibrated box positions are pixels. Motion is estimated in pixels/second between sampled frames.
- The image-space interaction candidate projects current bottom-centre box points with constant image velocity over 0–3 seconds. It flags pairs whose closest image-space gap is at most 7.5% of the frame diagonal. It is a review cue, not a collision prediction.
- Optional calibration fits a planar image-to-ground homography from four user-selected road points and their known ground X/Z coordinates in metres. This assumes a stable camera and planar road. The operator must provide trustworthy measurements and validate reprojection against additional surveyed points. Out-of-frame points and degenerate control points are rejected.
- With a valid homography, the UI can show projected ground positions and frame-to-frame speed estimates using detection-box bottom centres. These estimates remain sensitive to calibration error, detector jitter, object shape, camera motion, and non-planar roads.
- **PET and DRAC are not computed for uploaded videos.** A ground homography alone does not identify conflict-zone boundaries, reliable entry/exit intervals, object footprint occupancy, or validated motion inputs. The UI and exports mark these metrics unavailable. The simulation's PET/DRAC values are scenario-engine outputs and are labeled as simulated.

## Tests and build

```powershell
npm run typecheck
npm test
npm run check:kinematics
npm run build
```

There is no separate lint script configured in this starter project. The production output is written to `dist/`. Vite workers and the lazy-loaded 3D views are included in the build; the model weights are not bundled.

## Deployment

The frontend can be served as a static Vite site. In Vercel, use the repository root (`.`) as the project root, `npm run build` as the build command, and `dist` as the output directory. No environment variables or API keys are required. The view switcher uses client-side state rather than URL routes; worker assets are emitted by Vite. The deployed site must use HTTPS for consistent worker, WebAssembly, and browser media support. Ensure the deployment CSP allows the documented model and WASM hosts, or host those assets on the same origin and update the worker URLs.

