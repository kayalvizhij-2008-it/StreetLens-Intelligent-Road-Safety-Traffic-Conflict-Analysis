import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, Camera, Check, Download, ExternalLink, FileVideo2, FolderOpen, LoaderCircle, Pause, Play, RotateCcw, ShieldCheck, SkipBack, SkipForward, Upload, X } from 'lucide-react';
import { findImageSpaceCandidates, solveHomography } from '../cv/analysis';
import type { CalibrationPoint, DetectionFrame, Homography, VisionWorkerResponse } from '../cv/types';

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float32/1/efficientdet_lite0.tflite';
const MAX_FILE_BYTES = 500 * 1024 * 1024;
const SAMPLE_VIDEO_URL = 'https://upload.wikimedia.org/wikipedia/commons/4/4d/Traffic_on_bridge_at_night.webm';
const SAMPLE_VIDEO_NAME = 'Golden Gate Bridge traffic · Wikimedia Commons';
const SAMPLE_VIDEO_PAGE = 'https://commons.wikimedia.org/wiki/File:Traffic_on_bridge_at_night.webm';

interface Props {
  videoUrl: string | null;
  clipName: string;
  history: DetectionFrame[];
  onVideoUrlChange: (url: string | null) => void;
  onClipNameChange: (name: string) => void;
  onFrameChange: (frame: DetectionFrame | null) => void;
  onCalibrationChange: (value: Homography | null) => void;
}

function downloadText(filename: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function drawFrame(canvas: HTMLCanvasElement, video: HTMLVideoElement, frame: DetectionFrame | null, threshold: number, showBoxes: boolean, showIds: boolean) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  }
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, rect.width, rect.height);
  if (!frame || !video.videoWidth || !video.videoHeight || (!showBoxes && !showIds)) return;
  const scale = Math.min(rect.width / frame.imageWidth, rect.height / frame.imageHeight);
  const offsetX = (rect.width - frame.imageWidth * scale) / 2;
  const offsetY = (rect.height - frame.imageHeight * scale) / 2;
  context.font = '600 12px Inter, sans-serif';
  context.lineWidth = 2;
  for (const detection of frame.detections) {
    if (detection.confidence < threshold) continue;
    const x = offsetX + detection.box.x * scale;
    const y = offsetY + detection.box.y * scale;
    const width = detection.box.width * scale;
    const height = detection.box.height * scale;
    if (showBoxes) {
      context.strokeStyle = detection.category === 'person' || detection.category === 'motorcycle' ? '#f3bd69' : '#62c4a4';
      context.strokeRect(x, y, width, height);
      const label = `${detection.category.toUpperCase()}  ${Math.round(detection.confidence * 100)}%`;
      const labelWidth = context.measureText(label).width + 10;
      context.fillStyle = 'rgba(5, 12, 11, .88)';
      context.fillRect(x, Math.max(0, y - 20), labelWidth, 19);
      context.fillStyle = '#f8f3e8';
      context.fillText(label, x + 5, Math.max(14, y - 6));
    }
    if (showIds) {
      context.fillStyle = 'rgba(5, 12, 11, .88)';
      context.fillRect(x, y + height, Math.max(54, context.measureText(detection.trackId).width + 12), 19);
      context.fillStyle = '#91e0c4';
      context.fillText(detection.trackId, x + 5, y + height + 14);
    }
  }
}

export function VideoLabView({ videoUrl, clipName, history, onVideoUrlChange, onClipNameChange, onFrameChange, onCalibrationChange }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const busyRef = useRef(false);
  const startedRef = useRef(false);
  const lastCaptureAtRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  const frameRef = useRef<DetectionFrame | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [statusText, setStatusText] = useState('Detector not loaded');
  const [progress, setProgress] = useState<{ loaded: number; total: number | null } | null>(null);
  const [frame, setFrame] = useState<DetectionFrame | null>(null);
  const [threshold, setThreshold] = useState(0.45);
  const [intervalMs, setIntervalMs] = useState(600);
  const [showBoxes, setShowBoxes] = useState(true);
  const [showIds, setShowIds] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [calibrationPoints, setCalibrationPoints] = useState<CalibrationPoint[]>([]);
  const [homography, setHomography] = useState<Homography | null>(null);
  const [groundX, setGroundX] = useState('0');
  const [groundZ, setGroundZ] = useState('0');
  const [calibrationMode, setCalibrationMode] = useState(false);

  const onFrame = useCallback((next: DetectionFrame | null) => {
    frameRef.current = next;
    setFrame(next);
    onFrameChange(next);
  }, [onFrameChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const render = () => drawFrame(canvas, video, frame, threshold, showBoxes, showIds);
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    render();
    return () => observer.disconnect();
  }, [frame, threshold, showBoxes, showIds, videoUrl]);

  useEffect(() => {
    if (!videoUrl) return;
    const video = videoRef.current;
    if (!video) return;
    let raf = 0;
    let live = true;
    const tick = async (now: number) => {
      if (!live) return;
      const currentVideo = videoRef.current;
      const worker = workerRef.current;
      if (startedRef.current && status === 'ready' && currentVideo && worker && !busyRef.current && currentVideo.readyState >= 2 && now - lastCaptureAtRef.current >= intervalMs && Math.abs(currentVideo.currentTime - lastVideoTimeRef.current) > 0.001) {
        busyRef.current = true;
        lastCaptureAtRef.current = now;
        lastVideoTimeRef.current = currentVideo.currentTime;
        try {
          const width = currentVideo.videoWidth;
          const height = currentVideo.videoHeight;
          if (width && height) {
            const factor = Math.min(1, 640 / width, 360 / height);
            const bitmap = await createImageBitmap(currentVideo, { resizeWidth: Math.max(1, Math.round(width * factor)), resizeHeight: Math.max(1, Math.round(height * factor)), resizeQuality: 'medium' });
            if (workerRef.current === worker) worker.postMessage({ type: 'frame', bitmap, timestampMs: currentVideo.currentTime * 1000, scoreThreshold: threshold }, [bitmap]);
            else bitmap.close();
          }
        } catch (captureError) {
          setStatus('error');
          setStatusText(captureError instanceof Error ? captureError.message : 'Could not read this video frame.');
        } finally { busyRef.current = false; }
      }
      raf = requestAnimationFrame((time) => void tick(time));
    };
    raf = requestAnimationFrame((time) => void tick(time));
    return () => { live = false; cancelAnimationFrame(raf); };
  }, [videoUrl, status, intervalMs, threshold]);

  useEffect(() => {
    if (!startedRef.current || status !== 'ready') return;
    workerRef.current?.postMessage({ type: 'threshold', scoreThreshold: threshold });
  }, [threshold, status]);

  useEffect(() => () => {
    workerRef.current?.postMessage({ type: 'dispose' });
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  const stopDetector = useCallback(() => {
    startedRef.current = false;
    busyRef.current = false;
    workerRef.current?.postMessage({ type: 'dispose' });
    workerRef.current?.terminate();
    workerRef.current = null;
    setStatus('idle');
    setStatusText('Detector not loaded');
    setProgress(null);
    lastVideoTimeRef.current = -1;
  }, []);

  const clearClip = useCallback(() => {
    stopDetector();
    onVideoUrlChange(null);
    onClipNameChange('');
    setError('');
    setCalibrationPoints([]);
    setHomography(null);
    setCalibrationMode(false);
    onCalibrationChange(null);
    onFrame(null);
    if (videoRef.current) videoRef.current.pause();
    if (inputRef.current) inputRef.current.value = '';
  }, [onCalibrationChange, onClipNameChange, onFrame, onVideoUrlChange, stopDetector]);

  const acceptFile = useCallback((file?: File) => {
    if (!file) return;
    const extensionOk = /\.(mp4|webm)$/i.test(file.name);
    const typeOk = ['video/mp4', 'video/webm'].includes(file.type);
    if (!extensionOk || (file.type && !typeOk)) { setError('Choose an MP4 or WebM video.'); return; }
    if (file.size > MAX_FILE_BYTES) { setError('This file is over the 500 MB limit. Choose a smaller clip.'); return; }
    clearClip();
    onClipNameChange(file.name);
    onVideoUrlChange(URL.createObjectURL(file));
    setError('');
  }, [clearClip, onClipNameChange, onVideoUrlChange]);

  const startDetection = useCallback(() => {
    if (!videoUrl) return;
    if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') {
      setStatus('error');
      setStatusText('This browser does not support the local vision worker required for video detection.');
      return;
    }
    stopDetector();
    try {
      const worker = new Worker(new URL('../workers/detector.worker.ts', import.meta.url), { type: 'module', name: 'streetlens-local-detector' });
      workerRef.current = worker;
      startedRef.current = true;
      setStatus('loading');
      setStatusText('Starting local vision worker…');
      worker.onmessage = (event: MessageEvent<VisionWorkerResponse>) => {
        if (workerRef.current !== worker) return;
        const message = event.data;
        if (message.type === 'status') { setStatus(message.status); setStatusText(message.message); if (message.status === 'ready') lastVideoTimeRef.current = -1; }
        else if (message.type === 'progress') setProgress({ loaded: message.loaded, total: message.total });
        else if (message.type === 'detections') onFrame(message.frame);
        else if (message.type === 'error') { setStatus('error'); setStatusText(message.message); startedRef.current = false; }
      };
      worker.onerror = (event) => { setStatus('error'); setStatusText(event.message || 'The vision worker failed to initialize.'); startedRef.current = false; };
      worker.postMessage({ type: 'initialize', modelUrl: MODEL_URL, scoreThreshold: threshold });
    } catch (workerError) {
      setStatus('error');
      setStatusText(workerError instanceof Error ? workerError.message : 'Worker initialization failed.');
    }
  }, [onFrame, stopDetector, threshold, videoUrl]);

  const placeCalibrationPoint = useCallback((event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!calibrationMode || !frame || !videoRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = Math.min(rect.width / frame.imageWidth, rect.height / frame.imageHeight);
    const offsetX = (rect.width - frame.imageWidth * scale) / 2;
    const offsetY = (rect.height - frame.imageHeight * scale) / 2;
    const image = { x: (event.clientX - rect.left - offsetX) / scale, y: (event.clientY - rect.top - offsetY) / scale };
    if (image.x < 0 || image.y < 0 || image.x > frame.imageWidth || image.y > frame.imageHeight) return;
    const point = { image, ground: { x: Number(groundX), z: Number(groundZ) } };
    setCalibrationPoints((previous) => [...previous.slice(0, 3), point]);
    setCalibrationMode(false);
  }, [calibrationMode, frame, groundX, groundZ]);

  const finishCalibration = () => {
    if (!frame || calibrationPoints.length !== 4) return;
    const result = solveHomography(calibrationPoints, frame.imageWidth, frame.imageHeight);
    setHomography(result);
    onCalibrationChange(result);
    if (!result) setError('These reference points do not form a valid ground-plane transform. Pick four distinct, non-collinear road points.');
    else setError('');
  };

  const loadingPercent = progress?.total ? Math.min(100, Math.round(progress.loaded / progress.total * 100)) : null;
  const sampledDetections = history.flatMap((sample) => sample.detections.map((detection) => ({
    timestampSeconds: Number((sample.timestampMs / 1000).toFixed(3)),
    trackId: detection.trackId,
    category: detection.category,
    confidence: Number(detection.confidence.toFixed(4)),
    box: detection.box,
    velocityPxPerSecond: detection.velocityPxPerSecond,
  })));
  const trackIds = new Set(sampledDetections.map((detection) => detection.trackId));
  const candidateCount = history.reduce((count, sample) => count + findImageSpaceCandidates(sample).length, 0);
  const classCounts = sampledDetections.reduce<Record<string, number>>((counts, detection) => {
    counts[detection.category] = (counts[detection.category] || 0) + 1;
    return counts;
  }, {});
  const downloadAnalysis = (format: 'csv' | 'json') => {
    if (!history.length) return;
    const safeName = (clipName || 'streetlens-analysis').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
    if (format === 'csv') {
      const rows = [
        ['timestamp_seconds', 'track_id', 'class', 'confidence', 'box_x_px', 'box_y_px', 'box_width_px', 'box_height_px', 'velocity_x_px_s', 'velocity_y_px_s'],
        ...history.flatMap((sample) => sample.detections.map((detection) => [
          (sample.timestampMs / 1000).toFixed(3), detection.trackId, detection.category,
          detection.confidence.toFixed(4), detection.box.x, detection.box.y, detection.box.width,
          detection.box.height, detection.velocityPxPerSecond.x.toFixed(2), detection.velocityPxPerSecond.y.toFixed(2),
        ])),
      ];
      downloadText(`${safeName}-detections.csv`, 'text/csv;charset=utf-8', rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n'));
      return;
    }
    downloadText(`${safeName}-analysis.json`, 'application/json;charset=utf-8', JSON.stringify({
      clip: clipName,
      analyzedAt: new Date().toISOString(),
      detector: 'MediaPipe EfficientDet Lite0 · COCO',
      processing: 'Video frames are analyzed locally in this browser.',
      summary: { sampledFrames: history.length, sampledDetections: sampledDetections.length, uniqueTracks: trackIds.size, imageSpaceProximityCues: candidateCount, classCounts },
      measurementLimits: 'Proximity cues use image-space motion only. Physical distances, collision probability, PET, and DRAC are not inferred from uncalibrated video.',
      sampleSource: clipName === SAMPLE_VIDEO_NAME ? { url: SAMPLE_VIDEO_URL, attribution: 'Editor, CC BY 3.0', license: 'https://creativecommons.org/licenses/by/3.0/' } : undefined,
      frames: history,
    }, null, 2));
  };
  const loadSampleVideo = () => {
    clearClip();
    onClipNameChange(SAMPLE_VIDEO_NAME);
    onVideoUrlChange(SAMPLE_VIDEO_URL);
    setError('');
  };
  return <main className="ambient-wash mx-auto min-h-[calc(100vh-64px)] max-w-[1600px] px-4 py-6 sm:px-6">
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4"><div><p className="font-mono text-[10px] tracking-[.2em] text-emerald-300">LOCAL PERCEPTION WORKSPACE</p><h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">Video Lab</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">Run an object detector on this device. Frames are decoded in your browser and transferred only to a local worker.</p></div><div className="inline-flex items-center gap-2 rounded-lg border border-emerald-300/20 bg-emerald-950/30 px-3 py-2 font-mono text-[10px] text-emerald-100"><ShieldCheck size={14}/> VIDEO STAYS ON DEVICE</div></header>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(310px,.75fr)]">
      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3"><div className="flex min-w-0 items-center gap-2"><FileVideo2 size={17} className="shrink-0 text-amber-200"/><span className="truncate text-xs font-medium text-slate-200">{clipName || 'No clip loaded'}</span></div><div className="flex gap-2"><button type="button" onClick={loadSampleVideo} className="focus-ring inline-flex items-center gap-1.5 rounded-md border border-amber-300/25 bg-amber-300/10 px-2.5 py-1.5 text-[11px] text-amber-100 hover:bg-amber-300/15"><Play size={13}/> Load sample video</button>{videoUrl&&<button type="button" onClick={clearClip} className="focus-ring inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/5"><X size={13}/> Remove clip</button>}</div></div>
        <div onDragOver={(event)=>{event.preventDefault();setIsDragging(true)}} onDragLeave={()=>setIsDragging(false)} onDrop={(event)=>{event.preventDefault();setIsDragging(false);acceptFile(event.dataTransfer.files[0])}} className={`relative mx-3 mt-3 flex aspect-video items-center justify-center overflow-hidden rounded-lg border bg-[#05090a] ${isDragging?'border-amber-300/70 bg-amber-300/5':'border-white/10'}`}>
          {videoUrl ? <><video ref={videoRef} key={videoUrl} src={videoUrl} crossOrigin={videoUrl.startsWith('http')?'anonymous':undefined} muted={videoUrl===SAMPLE_VIDEO_URL} autoPlay={videoUrl===SAMPLE_VIDEO_URL} controls playsInline preload="metadata" onError={()=>setError('The browser could not decode this file. Try another MP4 or WebM clip.')} className="absolute inset-0 h-full w-full bg-black object-contain"/><canvas ref={canvasRef} onClick={placeCalibrationPoint} className={`pointer-events-none absolute inset-0 h-full w-full ${calibrationMode?'!pointer-events-auto cursor-crosshair':''}`} aria-label="Detection and calibration overlay" />{calibrationPoints.map((point,index)=><div key={`${point.image.x}-${index}`} className="pointer-events-none absolute z-10 rounded-full border border-amber-200 bg-amber-300 px-1.5 py-0.5 font-mono text-[9px] text-slate-950" style={{left:`${point.image.x/frame!.imageWidth*100}%`,top:`${point.image.y/frame!.imageHeight*100}%`}}>P{index+1}</div>)}</> : <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center"><div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-200/20 bg-emerald-950/40 text-emerald-200"><FolderOpen size={21}/></div><h2 className="font-display text-lg font-semibold">Drop a road-scene clip here</h2><p className="mt-2 max-w-md text-xs leading-5 text-slate-400">MP4 or WebM · max 500 MB · processing stays in this browser. Model and WebAssembly assets load on demand from their documented hosts.</p><div className="mt-4 flex flex-wrap justify-center gap-2"><button type="button" onClick={()=>inputRef.current?.click()} className="focus-ring inline-flex items-center gap-2 rounded-lg bg-amber-300 px-3.5 py-2 text-xs font-semibold text-slate-950"><Upload size={14}/> Choose video</button><button type="button" onClick={loadSampleVideo} className="focus-ring inline-flex items-center gap-2 rounded-lg border border-emerald-200/20 px-3.5 py-2 text-xs font-medium text-emerald-100"><Play size={13}/> Play sample video</button></div></div>}
          {isDragging&&<div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-amber-300/10 font-semibold text-amber-100">Drop MP4 / WebM</div>}
        </div>
        <input ref={inputRef} type="file" accept="video/mp4,video/webm,.mp4,.webm" className="hidden" onChange={(event)=>acceptFile(event.currentTarget.files?.[0])} aria-label="Choose an MP4 or WebM clip"/>
        {videoUrl&&<div className="flex flex-wrap items-center gap-2 px-3 pb-3 pt-2"><button type="button" onClick={()=>{if(videoRef.current)videoRef.current.currentTime=Math.max(0,videoRef.current.currentTime-1/30)}} className="focus-ring icon-button" aria-label="Previous frame at 30 fps"><SkipBack size={15}/></button><button type="button" onClick={()=>{if(videoRef.current)videoRef.current.currentTime=Math.min(videoRef.current.duration||0,videoRef.current.currentTime+1/30)}} className="focus-ring icon-button" aria-label="Next frame at 30 fps"><SkipForward size={15}/></button><span className="font-mono text-[10px] text-slate-500">Frame step: 1/30 s estimate</span><span className="ml-auto font-mono text-[10px] text-slate-400">{frame?.detections.length ?? 0} detections · {new Set(frame?.detections.map(d=>d.trackId) ?? []).size} visible tracks</span></div>}
        {error&&<div role="alert" className="mx-3 mb-3 flex items-start gap-2 rounded-lg border border-rose-400/20 bg-rose-950/25 p-3 text-xs text-rose-200"><AlertTriangle size={15} className="mt-0.5 shrink-0"/>{error}</div>}
        {clipName===SAMPLE_VIDEO_NAME&&<p className="mx-4 mb-3 text-[10px] leading-4 text-slate-500">Sample footage: cars on the Golden Gate Bridge at night. <a className="text-emerald-200 underline underline-offset-2" href={SAMPLE_VIDEO_PAGE} target="_blank" rel="noreferrer">Wikimedia Commons · Editor · CC BY 3.0 <ExternalLink size={10} className="inline"/></a></p>}
      </section>
      <aside className="flex flex-col gap-4">
        <section className="panel p-4"><div className="flex items-center justify-between"><div><p className="font-mono text-[9px] tracking-widest text-slate-500">DETECTION & TRACKING</p><h2 className="mt-1 text-sm font-semibold">EfficientDet Lite0 · COCO</h2></div><div className={`h-2 w-2 rounded-full ${status==='ready'?'bg-emerald-300':status==='error'?'bg-rose-400':status==='loading'?'animate-pulse bg-amber-300':'bg-slate-600'}`}/></div><p role="status" className="mt-3 min-h-9 text-xs leading-5 text-slate-300">{statusText}</p>{status==='loading'&&<div className="mt-2"><div className="mb-1 flex justify-between font-mono text-[9px] text-slate-500"><span>{progress?'Model bytes downloaded':'Initializing runtime'}</span><span>{loadingPercent===null?(progress?`${(progress.loaded/1048576).toFixed(1)} MB`:'…'):`${loadingPercent}%`}</span></div><div className="h-1 rounded bg-white/10"><div className="h-full rounded bg-amber-300 transition-all" style={{width:`${loadingPercent??3}%`}}/></div></div>}<div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={!videoUrl||status==='loading'} onClick={status==='ready'?stopDetector:startDetection} className="focus-ring inline-flex items-center gap-2 rounded-lg bg-emerald-300 px-3 py-2 text-xs font-semibold text-[#08120e] disabled:cursor-not-allowed disabled:opacity-40">{status==='loading'?<LoaderCircle size={14} className="animate-spin"/>:status==='ready'?<Pause size={14}/>:<Play size={14}/ >}{status==='loading'?'Loading model…':status==='ready'?'Stop detection':'Start local detection'}</button>{status==='error'&&<button onClick={startDetection} className="focus-ring rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-200"><RotateCcw size={13} className="mr-1 inline"/>Retry</button>}</div><p className="mt-3 text-[10px] leading-4 text-slate-500">Object detection finds per-frame boxes. Tracking associates boxes across sampled frames; IDs can change after long occlusions.</p></section>
        <section className="panel p-4"><div className="mb-3 flex items-center gap-2"><Activity size={15} className="text-amber-200"/><h2 className="text-xs font-semibold">Inference controls</h2></div><label className="block text-[11px] text-slate-300">Confidence threshold <span className="float-right font-mono text-amber-200">{Math.round(threshold*100)}%</span><input type="range" min="0.15" max="0.9" step="0.05" value={threshold} onChange={(e)=>setThreshold(Number(e.target.value))} className="mt-2 w-full accent-amber-300" aria-label="Detection confidence threshold"/></label><label className="mt-4 block text-[11px] text-slate-300">Inference interval <span className="float-right font-mono text-amber-200">{intervalMs} ms</span><input type="range" min="300" max="2000" step="100" value={intervalMs} onChange={(e)=>setIntervalMs(Number(e.target.value))} className="mt-2 w-full accent-amber-300" aria-label="Inference interval"/></label><div className="mt-4 flex flex-wrap gap-2">{[[showBoxes,setShowBoxes,'Boxes'],[showIds,setShowIds,'Track IDs']].map(([active,setter,label])=><button key={String(label)} onClick={()=> (setter as (value:boolean)=>void)(!(active as boolean))} aria-pressed={active as boolean} className={`focus-ring rounded-md border px-2.5 py-1.5 text-[10px] ${active?'border-emerald-300/30 bg-emerald-900/30 text-emerald-100':'border-white/10 text-slate-400'}`}>{label as string} {(active as boolean)?'ON':'OFF'}</button>)}</div><div className="mt-4 rounded-lg border border-white/[.07] bg-white/[.025] p-2.5 font-mono text-[9px] leading-4 text-slate-500">Sampling caps the inference input at 640×360. Overlapping inference jobs are dropped instead of queued.</div></section>
        <section className="panel p-4"><div className="mb-2 flex items-center justify-between"><div><p className="font-mono text-[9px] tracking-widest text-slate-500">OPTIONAL IMAGE → GROUND CALIBRATION</p><h2 className="mt-1 text-xs font-semibold">{homography?'Calibrated transform ready':'Physical metrics unavailable'}</h2></div>{homography?<Check size={15} className="text-emerald-300"/>:<Camera size={15} className="text-slate-500"/>}</div><p className="text-[10px] leading-4 text-slate-400">Pick four road-plane points with known ground X/Z coordinates in metres. Calibration does not validate PET or DRAC without conflict-zone entry/exit annotation.</p><div className="mt-3 grid grid-cols-2 gap-2"><label className="text-[10px] text-slate-400">Ground X (m)<input value={groundX} onChange={(e)=>setGroundX(e.target.value)} type="number" step="0.1" className="mt-1 w-full rounded border border-white/10 bg-black/20 px-2 py-1.5 font-mono text-xs text-white"/></label><label className="text-[10px] text-slate-400">Ground Z (m)<input value={groundZ} onChange={(e)=>setGroundZ(e.target.value)} type="number" step="0.1" className="mt-1 w-full rounded border border-white/10 bg-black/20 px-2 py-1.5 font-mono text-xs text-white"/></label></div><div className="mt-2 flex gap-2"><button type="button" disabled={!frame} onClick={()=>setCalibrationMode(true)} className="focus-ring rounded-md border border-amber-300/20 px-2.5 py-1.5 text-[10px] text-amber-100 disabled:opacity-40">Pick image point ({calibrationPoints.length}/4)</button><button type="button" disabled={calibrationPoints.length!==4} onClick={finishCalibration} className="focus-ring rounded-md border border-white/10 px-2.5 py-1.5 text-[10px] text-slate-200 disabled:opacity-40">Solve transform</button></div>{calibrationMode&&<p className="mt-2 text-[10px] text-amber-200">Click the matching point on the visible road plane in the video.</p>}</section>
      </aside>
    </div>
    {history.length>0&&<section className="panel mt-4 p-4"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="font-mono text-[9px] tracking-[.18em] text-emerald-200/60">LIVE CLIP ANALYSIS</p><h2 className="mt-1 font-display text-lg font-semibold">Road-user detections &amp; movement cues</h2><p className="mt-1 text-[10px] text-slate-400">Last {history.length} sampled frames · image-space estimates only · computed locally in your browser</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={()=>downloadAnalysis('csv')} className="focus-ring inline-flex items-center gap-1.5 rounded-lg border border-emerald-200/20 px-3 py-2 text-[10px] font-medium text-emerald-100 hover:bg-emerald-900/20"><Download size={13}/> Download CSV</button><button type="button" onClick={()=>downloadAnalysis('json')} className="focus-ring inline-flex items-center gap-1.5 rounded-lg bg-amber-300 px-3 py-2 text-[10px] font-semibold text-slate-950 hover:bg-amber-200"><Download size={13}/> Download JSON</button></div></div><div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><div className="rounded-lg border border-white/[.07] bg-white/[.025] p-3"><p className="font-mono text-[9px] text-slate-500">SAMPLED FRAMES</p><strong className="mt-1 block font-mono text-lg text-slate-100">{history.length}</strong></div><div className="rounded-lg border border-white/[.07] bg-white/[.025] p-3"><p className="font-mono text-[9px] text-slate-500">ROAD-USER TRACKS</p><strong className="mt-1 block font-mono text-lg text-slate-100">{trackIds.size}</strong></div><div className="rounded-lg border border-white/[.07] bg-white/[.025] p-3"><p className="font-mono text-[9px] text-slate-500">DETECTIONS IN SAMPLES</p><strong className="mt-1 block font-mono text-lg text-slate-100">{sampledDetections.length}</strong></div><div className="rounded-lg border border-amber-200/10 bg-amber-950/10 p-3"><p className="font-mono text-[9px] text-amber-100/60">IMAGE-SPACE PROXIMITY CUES</p><strong className="mt-1 block font-mono text-lg text-amber-100">{candidateCount}</strong></div></div><div className="mt-3 flex flex-wrap gap-2">{Object.entries(classCounts).map(([category,count])=><span key={category} className="rounded-full border border-emerald-200/10 bg-emerald-950/20 px-2.5 py-1 text-[10px] capitalize text-emerald-100">{category} · {count}</span>)}{!sampledDetections.length&&<span className="text-[10px] text-slate-400">No road users detected in the sampled frames yet.</span>}</div><p className="mt-3 text-[10px] leading-4 text-slate-500">Proximity cues are review prompts from image-space trajectories, not collision predictions. This export does not claim physical distances, PET, or DRAC.</p></section>}
  </main>;
}
