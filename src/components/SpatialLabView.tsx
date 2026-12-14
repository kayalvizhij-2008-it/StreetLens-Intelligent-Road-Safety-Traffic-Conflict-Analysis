import { useEffect, useRef } from 'react';
import type * as THREE from 'three';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  SunDim,
  Upload,
} from 'lucide-react';
import { Scene3D } from './Scene3D';
import { SCENARIOS, SCENARIO_ORDER, PET_THRESHOLD, SAFE_PET_TARGET } from '../engine/kinematics';
import type {
  CameraPreset,
  FrameState,
  LayerVisibility,
  ScenarioId,
} from '../types/telemetry';

interface Props {
  frame: FrameState;
  scenarioId: ScenarioId;
  onScenarioChange: (id: ScenarioId) => void;
  isPlaying: boolean;
  onPlayingChange: (v: boolean) => void;
  simTime: number;
  onSimTimeChange: (t: number) => void;
  onReset: () => void;
  cameraPreset: CameraPreset;
  onCameraPresetChange: (p: CameraPreset) => void;
  counterfactualActive: boolean;
  onToggleCounterfactual: () => void;
  layers: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  glareFilter: boolean;
  onToggleGlare: () => void;
  videoUrl: string | null;
  onVideoUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  fps: number;
  controlsRef: React.MutableRefObject<{ target: THREE.Vector3; update: () => void } | null>;
}

const CAMERA_PRESETS: { id: CameraPreset; label: string }[] = [
  { id: 'orbit', label: 'Orbit' },
  { id: 'chase', label: 'Chase' },
  { id: 'bev', label: "Bird's-Eye" },
  { id: 'top', label: 'Top-Down' },
];

function TelemetryTile({
  label,
  value,
  sub,
  tone,
  icon,
}: {
  label: string;
  value: string;
  sub?: string;
  tone: 'ok' | 'warn' | 'amber' | 'neutral';
  icon?: React.ReactNode;
}) {
  const toneClass =
    tone === 'warn'
      ? 'text-rose-400'
      : tone === 'ok'
        ? 'text-cyan-300'
        : tone === 'amber'
          ? 'text-amber-300'
          : 'text-slate-100';
  return (
    <div className="rounded-lg border border-white/10 bg-[#0E1520] px-3 py-2">
      <div className="font-mono text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-0.5 flex items-center gap-1.5 font-mono text-base font-bold tnum ${toneClass}`}>
        {icon}
        {value}
      </div>
      {sub && <div className="font-mono text-[10px] text-slate-500 tnum">{sub}</div>}
    </div>
  );
}

function OpticalFeed({
  frame,
  glare,
  onToggleGlare,
  videoUrl,
  onVideoUpload,
}: {
  frame: FrameState;
  glare: boolean;
  onToggleGlare: () => void;
  videoUrl: string | null;
  onVideoUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (videoRef.current && videoUrl) void videoRef.current.play().catch(() => undefined);
  }, [videoUrl]);

  const t = frame.telemetry;

  return (
    <section className="panel p-3">
      <header className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Camera className="h-4 w-4 text-cyan-400" aria-hidden />
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
            StreetLens Optical Feed
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleGlare}
            aria-pressed={glare}
            className={`focus-ring chip transition ${
              glare
                ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-200'
                : 'border-white/10 bg-slate-900/80 text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle high-beam glare conditioning"
          >
            <SunDim className="h-3.5 w-3.5" aria-hidden />
            {glare ? 'GLARE-COND ON' : 'GLARE-COND OFF'}
          </button>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="focus-ring chip border-white/10 bg-slate-900/80 text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-200"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden />
            CLIP
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="video/mp4,video/webm,video/ogg"
            className="hidden"
            onChange={onVideoUpload}
            aria-label="Upload an optical feed clip"
          />
        </div>
      </header>

      <div
        className="relative h-40 w-full overflow-hidden rounded-lg border border-white/10 bg-[#06090F]"
        style={{
          filter: glare ? 'contrast(1.2) brightness(0.9) saturate(1.12)' : 'none',
        }}
      >
        {videoUrl ? (
          <video
            ref={videoRef}
            src={videoUrl}
            muted
            loop
            playsInline
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full flex-col justify-between bg-gradient-to-b from-[#0A111D] via-[#0E1726] to-[#080C14] p-2.5">
            <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
              <span>SIMULATION MODE · NOT VIDEO CALIBRATED</span>
              <span className="text-cyan-400 tnum">t = {frame.simTime.toFixed(2)}s</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div className="rounded border border-amber-400/50 bg-amber-500/10 px-1.5 py-1">
                <div className="font-mono text-[10px] font-semibold text-amber-300">
                  {frame.bus.id}
                </div>
                <div className="font-mono text-[10px] text-slate-300 tnum">
                  z {frame.bus.pos[2].toFixed(1)} m
                </div>
              </div>
              <div
                className={`rounded border px-1.5 py-1 ${
                  t.critical ? 'border-rose-500 bg-rose-500/15' : 'border-cyan-400/50 bg-cyan-500/10'
                }`}
              >
                <div
                  className={`font-mono text-[10px] font-semibold ${
                    t.critical ? 'text-rose-300' : 'text-cyan-300'
                  }`}
                >
                  {frame.rider.id}
                </div>
                <div className="font-mono text-[10px] text-slate-300 tnum">
                  {frame.rider.speedKmh} km/h
                </div>
              </div>
              <div className="rounded border border-indigo-400/50 bg-indigo-500/10 px-1.5 py-1">
                <div className="font-mono text-[10px] font-semibold text-indigo-300">
                  {frame.pedestrian.id}
                </div>
                <div className="font-mono text-[10px] text-slate-300 tnum">
                  x {frame.pedestrian.pos[0].toFixed(1)}
                </div>
              </div>
            </div>
            <p className="truncate font-mono text-[10px] text-slate-400">
              {t.critical
              ? `SIMULATED ALERT · PET ${t.minPet.toFixed(2)}s < ${PET_THRESHOLD}s`
                : `SIMULATED · PET ${t.minPet.toFixed(2)}s · sep ${t.separation.toFixed(1)} m`}
            </p>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 border border-white/5" />
      </div>
    </section>
  );
}

function LayerButton({
  active,
  label,
  onClick,
  tone,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  tone: 'violet' | 'cyan' | 'slate';
}) {
  const on =
    tone === 'violet'
      ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200'
      : tone === 'cyan'
        ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
        : 'border-amber-400/50 bg-amber-500/15 text-amber-200';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`focus-ring flex items-center justify-between rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition ${
        active ? on : 'border-white/10 bg-slate-900/70 text-slate-500'
      }`}
    >
      <span>{label}</span>
      <span className={active ? '' : 'opacity-60'}>{active ? 'ON' : 'OFF'}</span>
    </button>
  );
}

export function SpatialLabView(props: Props) {
  const {
    frame,
    scenarioId,
    onScenarioChange,
    isPlaying,
    onPlayingChange,
    simTime,
    onSimTimeChange,
    onReset,
    cameraPreset,
    onCameraPresetChange,
    counterfactualActive,
    onToggleCounterfactual,
    layers,
    onToggleLayer,
    glareFilter,
    onToggleGlare,
    videoUrl,
    onVideoUpload,
    fps,
    controlsRef,
  } = props;

  const t = frame.telemetry;
  const cf = frame.counterfactual;

  return (
    <div className="flex w-full flex-1 flex-col">
      {/* Scenario switcher */}
      <div className="border-b border-white/10 bg-[#090E17] px-4 py-2">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {SCENARIO_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onScenarioChange(id)}
                className={`focus-ring rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                  scenarioId === id
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                    : 'border-white/10 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                {SCENARIOS[id].label}
              </button>
            ))}
          </div>
          <span className="font-mono text-[9px] tracking-widest text-amber-200">SIMULATION MODE · DETERMINISTIC DEMO</span>
          <span className="hidden font-mono text-[11px] text-slate-400 md:inline">
            {SCENARIOS[scenarioId].subtitle}
          </span>
        </div>
      </div>

      {/* Live telemetry bar */}
      <section className="border-b border-white/10 bg-[#0A0F18] px-4 py-2">
        <div className="mx-auto grid w-full max-w-[1600px] grid-cols-2 gap-2.5 lg:grid-cols-4">
          <TelemetryTile
            label={`SIM · Min PET · threshold ${PET_THRESHOLD.toFixed(2)}s`}
            value={`${t.minPet.toFixed(2)} s`}
            sub={`separation ${t.separation.toFixed(2)} m`}
            tone={t.minPet < PET_THRESHOLD ? 'warn' : 'ok'}
            icon={
              t.minPet < PET_THRESHOLD ? (
                <AlertTriangle className="h-4 w-4 text-rose-400" aria-hidden />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-cyan-400" aria-hidden />
              )
            }
          />
          <TelemetryTile
            label="Lead Time Gain"
            value={`+${t.leadTimeGain.toFixed(2)} s`}
            sub={`CF −2.2 m/s² @ ${cf.stopTime.toFixed(2)}s to rest`}
            tone="amber"
          />
          <TelemetryTile
            label="Active Conflicts / DRAC"
            value={`${t.activeConflicts}`}
            sub={`${t.drac.toFixed(2)} m/s² deceleration rate`}
            tone={t.activeConflicts > 0 ? 'warn' : 'neutral'}
            icon={<Activity className="h-4 w-4" aria-hidden />}
          />
          <TelemetryTile
            label="Render Telemetry"
            value={`${fps} FPS`}
            sub={`sim t = ${simTime.toFixed(2)} s`}
            tone="neutral"
          />
        </div>
      </section>

      {/* Workspace: viewport + docked right rail */}
      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-3 p-3 sm:p-4 lg:grid-cols-12">
        <div className="relative min-h-[440px] overflow-hidden rounded-xl border border-white/10 bg-[#06090F] sm:min-h-[560px] lg:col-span-8">
          <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5 rounded-lg border border-white/10 bg-slate-950/80 p-1.5 backdrop-blur-md">
            {CAMERA_PRESETS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onCameraPresetChange(c.id)}
                className={`focus-ring rounded px-2.5 py-1 font-mono text-[11px] transition ${
                  cameraPreset === c.id
                    ? 'bg-cyan-400 font-semibold text-slate-950'
                    : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="absolute right-3 top-3 z-10 hidden flex-col gap-1 rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2 font-mono text-[10px] backdrop-blur-md sm:flex">
            {[
              ['bg-amber-400/80', 'Ackermann swept path'],
              ['bg-indigo-400/80', 'Occlusion shadow wedge'],
              ['bg-cyan-400', 'Counterfactual ghost'],
              ['bg-rose-500', `Critical PET < ${PET_THRESHOLD}s`],
            ].map(([color, text]) => (
              <span key={text} className="flex items-center gap-2 text-slate-300">
                <span className={`inline-block h-2.5 w-2.5 rounded-sm ${color}`} aria-hidden />
                {text}
              </span>
            ))}
          </div>

          <div className="absolute bottom-3 left-3 z-10 rounded-lg border border-white/10 bg-slate-950/80 px-3 py-1.5 font-mono text-[10px] text-slate-400 backdrop-blur-md">
            CONFLICT {frame.conflict.conflictPoint[0].toFixed(1)},{' '}
            {frame.conflict.conflictPoint[2].toFixed(1)} m ·{' '}
            {frame.bus.sweptPath.offTracking > 0
              ? `OFF-TRACK ${frame.bus.sweptPath.offTracking} m`
              : 'STRAIGHT-LINE PATH'}
          </div>

          <Scene3D
            frame={frame}
            cameraPreset={cameraPreset}
            layers={layers}
            counterfactualActive={counterfactualActive}
            glareFilter={glareFilter}
            compact={false}
            controlsRef={controlsRef}
          />
        </div>

        {/* Docked right rail */}
        <div className="flex flex-col gap-3 lg:col-span-4">
          <OpticalFeed
            frame={frame}
            glare={glareFilter}
            onToggleGlare={onToggleGlare}
            videoUrl={videoUrl}
            onVideoUpload={onVideoUpload}
          />
          <p className="-mt-2 px-1 font-mono text-[9px] text-slate-500">Clip control here is preview only; run real detection in Video Lab.</p>

          <section className="panel p-3">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPlayingChange(!isPlaying)}
                  className="focus-ring flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
                >
                  {isPlaying ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {isPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={onReset}
                  className="focus-ring flex items-center gap-1.5 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 transition hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                  Reset
                </button>
              </div>
              <span className="font-mono text-xs text-slate-400 tnum">
                {simTime.toFixed(1)}s / 10.0s
              </span>
            </div>

            <input
              type="range"
              min={0}
              max={10}
              step={0.05}
              value={simTime}
              onChange={(e) => onSimTimeChange(parseFloat(e.target.value))}
              aria-label="Simulation timeline"
              className="w-full cursor-pointer accent-cyan-400"
            />

            <div className="mt-3 grid grid-cols-3 gap-2">
              <LayerButton
                active={layers.occlusion}
                label="Occlusion"
                tone="violet"
                onClick={() => onToggleLayer('occlusion')}
              />
              <LayerButton
                active={layers.trajectories}
                label="K=3 Paths"
                tone="cyan"
                onClick={() => onToggleLayer('trajectories')}
              />
              <LayerButton
                active={layers.labels}
                label="Labels"
                tone="slate"
                onClick={() => onToggleLayer('labels')}
              />
            </div>
          </section>

          <section
            className={`rounded-xl border p-3.5 transition ${
              counterfactualActive
                ? 'border-cyan-400/60 bg-cyan-950/35'
                : 'border-white/10 bg-[#0B111B]/85 backdrop-blur-md'
            }`}
          >
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Counterfactual Ghost Replay
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              Hypothetically re-solves this simulated conflict with a{' '}
              <span className="font-mono text-cyan-200">−2.2 m/s²</span> deceleration engaged{' '}
              <span className="font-mono text-cyan-200">0.6 s</span> earlier. Baseline PET{' '}
              <span className="font-mono tnum">{frame.conflict.pet.toFixed(2)}s</span> → restored{' '}
              <span className="font-mono tnum text-cyan-200">{cf.pet.toFixed(2)}s</span>
              {cf.shortOfConflict > 0 && (
                <>
                  {' '}
                  · advisory stops the rider{' '}
                  <span className="font-mono tnum">{cf.shortOfConflict.toFixed(1)} m</span> short of
                  the conflict point
                </>
              )}
              .
            </p>
            <button
              type="button"
              onClick={onToggleCounterfactual}
              aria-pressed={counterfactualActive}
              className={`focus-ring mt-3 flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition ${
                counterfactualActive
                  ? 'border-cyan-300 bg-cyan-400 text-slate-950'
                  : 'border-cyan-400/40 bg-slate-900 text-cyan-300 hover:bg-slate-800'
              }`}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden />
              {counterfactualActive
                ? `ACTIVE · PET ≥ ${SAFE_PET_TARGET.toFixed(2)}s RESTORED`
                : 'Replay Counterfactual'}
            </button>
            <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-slate-500 tnum">
              <span>ADVISORY {cf.agentId}</span>
              <span>{cf.restored ? 'TARGET MET' : 'TARGET MISSED'}</span>
            </div>
          </section>

          <section className="panel flex items-start gap-2.5 p-3">
            <Layers className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden />
            <p className="text-[11px] leading-relaxed text-slate-400">
              Every pose, polygon and PET value on this screen is produced by fixed-step and
              closed-form kinematics in{' '}
              <span className="font-mono text-slate-300">src/engine/kinematics.ts</span> — no
              randomised alerts, no sampled trajectories.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
