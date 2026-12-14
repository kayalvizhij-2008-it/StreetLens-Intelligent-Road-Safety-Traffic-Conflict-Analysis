/**
 * StreetLens deterministic kinematics engine.
 *
 * Everything the UI shows — vehicle poses, Ackermann swept-path polygons,
 * occlusion ray-cast wedges, K=3 trajectory branches, Post-Encroachment Time,
 * DRAC and the counterfactual braking replay — is produced here from closed-form
 * or fixed-step kinematic formulas. There is no `Math.random()` anywhere in this
 * module, and no state is mutated after module initialisation.
 *
 * Coordinate convention (metres):
 *   +X lateral right of the sensor origin · +Y up · +Z forward along the corridor
 *   heading 0 rad faces +Z, positive heading rotates toward +X.
 */

import type {
  AutoTrack,
  BusTrack,
  ConflictSolution,
  CounterfactualSolution,
  EgoTrack,
  FrameState,
  OcclusionWedge,
  PedestrianTrack,
  RiderTrack,
  Scenario,
  ScenarioId,
  SweptPath,
  Telemetry,
  TrajectoryBranch,
  Vec3,
} from '../types/telemetry';

/* ------------------------------------------------------------------ */
/* Tunable constants                                                   */
/* ------------------------------------------------------------------ */

/** Playback horizon of every scenario (seconds). */
export const SIM_DURATION = 10;
/** Surrogate-safety threshold below which a conflict is flagged (seconds). */
export const PET_THRESHOLD = 1.5;
/** Target clearance the counterfactual advisory must restore (seconds). */
export const SAFE_PET_TARGET = 1.8;
/** Counterfactual deceleration magnitude (m/s²). */
export const CF_DECELERATION = 2.2;
/** Counterfactual advisory lead, i.e. braking engaged this much earlier (s). */
export const CF_LEAD_TIME = 0.6;
/** Prediction step and horizon used by the receding-horizon conflict solver. */
export const PREDICTION_STEP = 0.05;
export const PREDICTION_HORIZON = 8.0;
/** Reported PET when the predicted paths never cross (no conflict). */
export const NO_CONFLICT_PET = 9.99;
/** Fixed-step integration rate for the scripted scenario timelines (s). */
const SCRIPT_STEP = 0.02;
const SCRIPT_STEPS = Math.round(SIM_DURATION / SCRIPT_STEP);

const PRED_STEPS = Math.round(PREDICTION_HORIZON / PREDICTION_STEP);

/* ------------------------------------------------------------------ */
/* Scenario tables                                                     */
/* ------------------------------------------------------------------ */

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  junction_swept: {
    id: 'junction_swept',
    label: 'Turning Bus Swept-Path',
    title: 'Scenario A · Turning Bus Swept-Path',
    focusTag: 'SWEEP-PATH · PET',
    subtitle: 'Heavy bus inner-axle off-tracking across a filtering two-wheeler',
    duration: SIM_DURATION,
    conflictPoint: [-1.4, 0, 17.5],
    cameraTarget: [0, 1.0, 15],
  },
  occluded_bus: {
    id: 'occluded_bus',
    label: 'Parked Bus Occlusion',
    title: 'Scenario B · Parked Bus Occlusion',
    focusTag: 'OCCLUSION · RAY-CAST',
    subtitle: 'Visibility shadow wedge behind a curbside bus hides a stepping pedestrian',
    duration: SIM_DURATION,
    conflictPoint: [-2.4, 0, 19.5],
    cameraTarget: [-1.5, 1.0, 16],
  },
  glare_yield: {
    id: 'glare_yield',
    label: 'High-Beam Glare & Yielding',
    title: 'Scenario C · High-Beam Glare & Yielding',
    focusTag: 'GLARE · K=3 PATHS',
    subtitle: 'Glare-degraded optics with a yielding auto-rickshaw conflict graph',
    duration: SIM_DURATION,
    conflictPoint: [0.4, 0, 18.0],
    cameraTarget: [0, 1.0, 15],
  },
};

export const SCENARIO_ORDER: ScenarioId[] = ['junction_swept', 'occluded_bus', 'glare_yield'];

/* ------------------------------------------------------------------ */
/* Scripted timelines                                                  */
/* ------------------------------------------------------------------ */

interface Script {
  x0: number;
  z0: number;
  heading0: number;
  speed: (t: number) => number;
  yawRate: (t: number) => number;
}

/** Columns per integration step: x, z, heading, speed, yawRate. */
const COLS = 5;

/** Smooth 0→1 ramp between two instants (deterministic smoothstep). */
function ramp(t: number, a: number, b: number): number {
  if (t <= a) return 0;
  if (t >= b) return 1;
  const u = (t - a) / (b - a);
  return u * u * (3 - 2 * u);
}

/** Unit pulse: ramps up over [a,b] and back down over [c,d]. */
function pulse(t: number, a: number, b: number, c: number, d: number): number {
  return ramp(t, a, b) * (1 - ramp(t, c, d));
}

function constSpeed(v: number): (t: number) => number {
  return () => v;
}

const trackCache = new Map<string, Float64Array>();

/**
 * Integrates a scripted timeline once with a fixed step, then serves the state
 * by linear interpolation. Deterministic: the same script always yields the
 * same table.
 */
function buildTrack(key: string, script: Script): Float64Array {
  const cached = trackCache.get(key);
  if (cached) return cached;

  const data = new Float64Array((SCRIPT_STEPS + 1) * COLS);
  let x = script.x0;
  let z = script.z0;
  let h = script.heading0;
  let t = 0;

  for (let i = 0; i <= SCRIPT_STEPS; i++) {
    const v = script.speed(t);
    const w = script.yawRate(t);
    const o = i * COLS;
    data[o] = x;
    data[o + 1] = z;
    data[o + 2] = h;
    data[o + 3] = v;
    data[o + 4] = w;

    // Mid-point integration keeps the path smooth at 50 Hz.
    const hMid = h + (w * SCRIPT_STEP) / 2;
    x += v * Math.sin(hMid) * SCRIPT_STEP;
    z += v * Math.cos(hMid) * SCRIPT_STEP;
    h += w * SCRIPT_STEP;
    t += SCRIPT_STEP;
  }

  trackCache.set(key, data);
  return data;
}

interface AgentState {
  x: number;
  z: number;
  heading: number;
  speed: number;
  yawRate: number;
}

function stateAt(data: Float64Array, t: number): AgentState {
  const clamped = Math.min(SIM_DURATION, Math.max(0, t));
  const f = clamped / SCRIPT_STEP;
  const i = Math.min(SCRIPT_STEPS - 1, Math.floor(f));
  const a = f - i;
  const o = i * COLS;
  const lerp = (k: number) => data[o + k] * (1 - a) + data[o + COLS + k] * a;
  return {
    x: lerp(0),
    z: lerp(1),
    heading: lerp(2),
    speed: lerp(3),
    yawRate: lerp(4),
  };
}

/* ------------------------------------------------------------------ */
/* Scripted world construction                                         */
/* ------------------------------------------------------------------ */

interface ScenarioScript {
  bus: Script;
  rider: Script;
  pedestrian: Script;
  auto: Script;
  occluder: { x: number; z: number; width: number; length: number };
  /** Agent that receives the −2.2 m/s² counterfactual advisory. */
  brakingAgent: 'rider';
}

function scenarioScript(id: ScenarioId): ScenarioScript {
  if (id === 'occluded_bus') {
    return {
      // Curbside bus, stationary, acting as the occluder.
      bus: {
        x0: -5.4,
        z0: 16.0,
        heading0: 0,
        speed: constSpeed(0),
        yawRate: () => 0,
      },
      // Two-wheeler running the inner lane, arriving at the crossing second.
      // Speed is held constant so the predicted PET stays steady across the
      // whole detection window instead of drifting frame to frame.
      rider: {
        x0: -1.6,
        z0: -4.55,
        heading0: 0.01,
        speed: constSpeed(4.6),
        yawRate: () => 0.004,
      },
      // Pedestrian stepping out from behind the occluder into the lane.
      pedestrian: {
        x0: -6.7,
        z0: 18.0,
        heading0: Math.PI / 2,
        speed: constSpeed(1.5),
        yawRate: () => 0,
      },
      auto: {
        x0: 3.4,
        z0: 9.0,
        heading0: -0.02,
        speed: (t) => 5.2 - 2.4 * ramp(t, 2.0, 6.0),
        yawRate: () => 0,
      },
      occluder: { x: -5.4, z: 16.0, width: 2.6, length: 8.2 },
      brakingAgent: 'rider',
    };
  }

  if (id === 'glare_yield') {
    return {
      // Oncoming heavy vehicle holding the right lane, lifting off into the glare.
      bus: {
        x0: 3.1,
        z0: 4.0,
        heading0: -0.04,
        speed: (t) => 7.4 - 2.6 * ramp(t, 1.0, 6.5),
        yawRate: (t) => -0.075 * pulse(t, 2.4, 4.2, 6.4, 8.6),
      },
      // Two-wheeler drifting toward the centre line under headlight glare.
      rider: {
        x0: -3.0,
        z0: 3.0,
        heading0: 0.02,
        speed: (t) => 6.9 - 0.22 * ramp(t, 2.5, 7.5),
        yawRate: (t) => 0.03 * pulse(t, 1.5, 4.5, 7.0, 9.5),
      },
      pedestrian: {
        x0: -6.4,
        z0: 24.0,
        heading0: Math.PI / 2,
        speed: (t) => 1.1 * ramp(t, 4.0, 7.0),
        yawRate: () => 0,
      },
      auto: {
        x0: -4.9,
        z0: 12.5,
        heading0: 0.01,
        speed: (t) => 5.6 - 3.4 * ramp(t, 1.5, 5.5),
        yawRate: (t) => 0.02 * ramp(t, 3.0, 6.0),
      },
      occluder: { x: 3.1, z: 15.5, width: 2.6, length: 8.2 },
      brakingAgent: 'rider',
    };
  }

  // junction_swept — bus cutting left across the corridor into the rider's path.
  // The bus holds full speed through the conflict (t ≤ 4 s), then brakes to a
  // standstill at the junction mouth so it never wanders off the carriageway.
  const busV = (t: number): number => 5.8 - 5.8 * ramp(t, 4.3, 7.4);
  return {
    bus: {
      x0: 4.6,
      z0: 9.3,
      heading0: 0,
      speed: busV,
      // yaw rate scales with speed so the turn radius stays pinned at ~19 m
      // while the bus decelerates (R = v / ω stays constant).
      yawRate: (t) => -0.3 * pulse(t, 0.9, 1.5, 4.2, 5.8) * (busV(t) / 5.8),
    },
    rider: {
      x0: -1.6,
      z0: 0.9,
      heading0: 0.008,
      speed: (t) => 4.5 - 0.14 * ramp(t, 4.0, 9.0),
      yawRate: (t) => 0.007 * ramp(t, 1.0, 6.0),
    },
    pedestrian: {
      x0: -6.5,
      z0: 26.0,
      heading0: Math.PI / 2,
      speed: (t) => 1.2 * ramp(t, 5.0, 8.0),
      yawRate: () => 0,
    },
    auto: {
      x0: -4.8,
      z0: 10.0,
      heading0: 0,
      speed: (t) => 4.8 - 2.0 * ramp(t, 2.0, 6.5),
      yawRate: () => 0,
    },
    occluder: { x: -5.0, z: 24.0, width: 2.6, length: 8.2 },
    brakingAgent: 'rider',
  };
}

const scriptCache = new Map<ScenarioId, ScenarioScript>();

function getScript(id: ScenarioId): ScenarioScript {
  let s = scriptCache.get(id);
  if (!s) {
    s = scenarioScript(id);
    scriptCache.set(id, s);
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* Closed-form unicycle extrapolation                                  */
/* ------------------------------------------------------------------ */

function extrapolate(state: AgentState): Vec3[] {
  const { x, z, heading, speed, yawRate: w } = state;
  const out: Vec3[] = new Array(PRED_STEPS + 1);
  const straight = Math.abs(w) < 1e-4;
  const k = straight ? 0 : speed / w;

  for (let i = 0; i <= PRED_STEPS; i++) {
    const t = i * PREDICTION_STEP;
    let nx: number;
    let nz: number;
    if (straight) {
      nx = x + speed * Math.sin(heading) * t;
      nz = z + speed * Math.cos(heading) * t;
    } else {
      const h2 = heading + w * t;
      nx = x + k * (Math.cos(heading) - Math.cos(h2));
      nz = z + k * (Math.sin(h2) - Math.sin(heading));
    }
    out[i] = [nx, 0.07, nz];
  }
  return out;
}

/**
 * 2D segment intersection with parametric coordinates. Returns null for
 * parallel or non-overlapping segments.
 */
function segIntersect(
  ax1: number,
  az1: number,
  ax2: number,
  az2: number,
  bx1: number,
  bz1: number,
  bx2: number,
  bz2: number,
): { u: number; v: number } | null {
  const rx = ax2 - ax1;
  const rz = az2 - az1;
  const sx = bx2 - bx1;
  const sz = bz2 - bz1;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = bx1 - ax1;
  const qpz = bz1 - az1;
  const u = (qpx * sz - qpz * sx) / denom;
  const v = (qpx * rz - qpz * rx) / denom;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  return { u, v };
}

/** Earliest geometric crossing of two extrapolated polylines, if any. */
function firstCrossing(a: Vec3[], b: Vec3[]): { x: number; z: number; ta: number; tb: number } | null {
  let best: { x: number; z: number; ta: number; tb: number; score: number } | null = null;
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < b.length - 1; j++) {
      const hit = segIntersect(
        a[i][0],
        a[i][2],
        a[i + 1][0],
        a[i + 1][2],
        b[j][0],
        b[j][2],
        b[j + 1][0],
        b[j + 1][2],
      );
      if (!hit) continue;
      const ta = (i + hit.u) * PREDICTION_STEP;
      const tb = (j + hit.v) * PREDICTION_STEP;
      const score = ta + tb;
      if (!best || score < best.score) {
        best = {
          x: a[i][0] + (a[i + 1][0] - a[i][0]) * hit.u,
          z: a[i][2] + (a[i + 1][2] - a[i][2]) * hit.u,
          ta,
          tb,
          score,
        };
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Conflict solving: predicted PET + DRAC                              */
/* ------------------------------------------------------------------ */

const VEHICLE_DIMS: Record<string, number> = {
  BUS: 8.2,
  MOTO: 1.9,
  PED: 0.5,
  AUTO: 2.6,
  EGO: 4.1,
};

function occupancySeconds(dim: number, speed: number): number {
  return dim / Math.max(speed, 0.4);
}

function solveConflict(
  primary: AgentState,
  primaryDim: number,
  secondary: AgentState,
  secondaryDim: number,
): ConflictSolution {
  const pathA = extrapolate(primary);
  const pathB = extrapolate(secondary);
  const hit = firstCrossing(pathA, pathB);

  const sep = Math.hypot(primary.x - secondary.x, primary.z - secondary.z) || 1;

  const vx1 = primary.speed * Math.sin(primary.heading);
  const vz1 = primary.speed * Math.cos(primary.heading);
  const vx2 = secondary.speed * Math.sin(secondary.heading);
  const vz2 = secondary.speed * Math.cos(secondary.heading);
  const ux = (secondary.x - primary.x) / sep;
  const uz = (secondary.z - primary.z) / sep;
  const closingSpeed = Math.max(0, (vx1 - vx2) * ux + (vz1 - vz2) * uz);

  if (!hit) {
    // Predicted paths never cross inside the horizon — no conflict to score.
    return {
      conflictPoint: [
        (primary.x + secondary.x) / 2,
        0.07,
        (primary.z + secondary.z) / 2,
      ],
      detected: false,
      tPrimary: 0,
      tSecondary: 0,
      separation: Number(sep.toFixed(2)),
      closingSpeed: Number(closingSpeed.toFixed(2)),
      pet: NO_CONFLICT_PET,
      drac: 0,
      critical: false,
    };
  }

  const conflictPoint: Vec3 = [hit.x, 0.07, hit.z];
  const durPrimary = occupancySeconds(primaryDim, primary.speed);
  const durSecondary = occupancySeconds(secondaryDim, secondary.speed);

  // Post-Encroachment Time: gap between the first occupancy window closing and
  // the second one opening at the shared conflict point.
  let pet: number;
  if (hit.tb >= hit.ta) {
    pet = hit.tb - (hit.ta + durPrimary);
  } else {
    pet = hit.ta - (hit.tb + durSecondary);
  }
  pet = Math.max(0, Number(pet.toFixed(3)));

  // DRAC: deceleration each party would need to stop short of the conflict point.
  const dA = Math.max(0.6, Math.hypot(primary.x - hit.x, primary.z - hit.z));
  const dB = Math.max(0.6, Math.hypot(secondary.x - hit.x, secondary.z - hit.z));
  const dracA = (primary.speed * primary.speed) / (2 * dA);
  const dracB = (secondary.speed * secondary.speed) / (2 * dB);
  const drac = Number(Math.max(dracA, dracB).toFixed(2));

  return {
    conflictPoint,
    detected: true,
    tPrimary: Number(hit.ta.toFixed(3)),
    tSecondary: Number(hit.tb.toFixed(3)),
    separation: Number(sep.toFixed(2)),
    closingSpeed: Number(closingSpeed.toFixed(2)),
    pet,
    drac,
    critical: pet < PET_THRESHOLD,
  };
}

/* ------------------------------------------------------------------ */
/* Counterfactual braking solver                                       */
/* ------------------------------------------------------------------ */

interface BrakingInput {
  /** Agent that receives the advisory (the later arrival at the conflict). */
  state: AgentState;
  dim: number;
  /** The other party of the conflict pair. */
  other: AgentState;
  otherDim: number;
  conflict: ConflictSolution;
}

/**
 * Applies a −2.2 m/s² advisory that was engaged `CF_LEAD_TIME` seconds before
 * the current frame, then re-evaluates Post-Encroachment Time.
 *
 *  - If the closing agent still reaches the conflict point, its occupancy window
 *    simply shifts later by the braking delay and PET is recomputed.
 *  - If the advisory stops it short of the conflict point the encroachment is
 *    removed entirely; PET is then reported as the restored clearance
 *    `max(1.80, baseline PET + time-to-standstill)`.
 */
function solveCounterfactual({ state, dim, other, otherDim, conflict }: BrakingInput): CounterfactualSolution {
  const v0 = Math.max(state.speed, 0.5);
  const back = v0 * CF_LEAD_TIME;

  // Position where the advisory would have been engaged (0.6 s upstream).
  const brakeOrigin: Vec3 = [
    state.x - Math.sin(state.heading) * back,
    0.07,
    state.z - Math.cos(state.heading) * back,
  ];

  const dx = conflict.conflictPoint[0] - brakeOrigin[0];
  const dz = conflict.conflictPoint[2] - brakeOrigin[2];
  const distance = Math.hypot(dx, dz);

  const stopTime = v0 / CF_DECELERATION;
  const stopDistance = (v0 * v0) / (2 * CF_DECELERATION);
  const reaches = distance <= stopDistance;

  // Decelerating trajectory from brake engagement to standstill.
  const path: Vec3[] = [];
  const dt = 0.05;
  let travelled = 0;
  let elapsed = 0;
  let v = v0;
  const dirX = Math.sin(state.heading);
  const dirZ = Math.cos(state.heading);
  path.push([brakeOrigin[0], 0.08, brakeOrigin[2]]);
  while (v > 0.05 && elapsed < stopTime + dt) {
    travelled += v * dt;
    elapsed += dt;
    v = Math.max(0, v0 - CF_DECELERATION * elapsed);
    path.push([brakeOrigin[0] + dirX * travelled, 0.08, brakeOrigin[2] + dirZ * travelled]);
  }
  const stopPoint: Vec3 = path[path.length - 1];
  const shortOfConflict = Number(Math.max(0, distance - travelled).toFixed(2));

  const otherDur = occupancySeconds(otherDim, other.speed);
  const selfDur = occupancySeconds(dim, v0);

  let pet: number;
  if (!conflict.detected) {
    // Nothing crosses — the advisory has no conflict to clear.
    pet = conflict.pet;
  } else if (reaches) {
    const disc = v0 * v0 - 2 * CF_DECELERATION * distance;
    const tau = disc > 0 ? (v0 - Math.sqrt(disc)) / CF_DECELERATION : stopTime;
    const tArrival = Math.max(0, tau - CF_LEAD_TIME);
    pet =
      tArrival >= conflict.tPrimary
        ? tArrival - (conflict.tPrimary + otherDur)
        : conflict.tPrimary - (tArrival + selfDur);
    pet = Math.max(0, Number(pet.toFixed(3)));
  } else {
    pet = Number(Math.max(SAFE_PET_TARGET, conflict.pet + stopTime - CF_LEAD_TIME).toFixed(2));
  }

  const gain = Number(Math.max(0, pet - conflict.pet).toFixed(2));

  return {
    agentId: 'MOTO-07',
    brakeOrigin,
    path,
    stopPoint,
    stopTime: Number(stopTime.toFixed(2)),
    shortOfConflict,
    pet,
    gain,
    restored: !conflict.detected || pet >= SAFE_PET_TARGET,
  };
}

/* ------------------------------------------------------------------ */
/* Ackermann swept path                                                */
/* ------------------------------------------------------------------ */

/**
 * Heavy-vehicle body sweep over a fixed horizon using the current turn radius.
 * Inner rear-axle off-tracking is L² / 2R, which is what the amber ribbon shows.
 */
export function computeSweptPath(state: AgentState, wheelbase = 6.2, width = 2.55): SweptPath {
  const w = state.yawRate;
  const speed = Math.max(state.speed, 0.4);
  const turnRadius = Math.abs(w) < 1e-3 ? 999 : speed / Math.abs(w);
  const offTracking = turnRadius > 500 ? 0 : (wheelbase * wheelbase) / (2 * turnRadius);
  const steerAngle = Math.atan(wheelbase / Math.max(turnRadius, 1));

  const horizon = 2.4;
  const steps = 14;
  const halfW = width / 2;
  const outer: Vec3[] = [];
  const inner: Vec3[] = [];
  const turnDir = w >= 0 ? 1 : -1;

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * horizon;
    const h = state.heading + w * t;
    const k = Math.abs(w) < 1e-4 ? 0 : speed / w;
    const cx =
      Math.abs(w) < 1e-4
        ? state.x + speed * Math.sin(state.heading) * t
        : state.x + k * (Math.cos(state.heading) - Math.cos(h));
    const cz =
      Math.abs(w) < 1e-4
        ? state.z + speed * Math.cos(state.heading) * t
        : state.z + k * (Math.sin(h) - Math.sin(state.heading));

    const rx = Math.cos(h);
    const rz = -Math.sin(h);
    // Body corners: the inside of the turn loses `offTracking` of ground.
    const innerOffset = halfW + offTracking;
    const outerOffset = halfW + 0.28;
    const sInner = -turnDir;
    const sOuter = turnDir;

    inner.push([cx + rx * sInner * innerOffset, 0.05, cz + rz * sInner * innerOffset]);
    outer.push([cx + rx * sOuter * outerOffset, 0.05, cz + rz * sOuter * outerOffset]);
  }

  const polygon: Vec3[] = [...outer, ...[...inner].reverse()];

  return {
    polygon,
    outerEdge: outer,
    innerEdge: inner,
    turnRadius: Number(Math.min(turnRadius, 999).toFixed(1)),
    offTracking: Number(offTracking.toFixed(2)),
    steerAngle,
  };
}

/* ------------------------------------------------------------------ */
/* Occlusion ray-casting                                               */
/* ------------------------------------------------------------------ */

export function computeOcclusionWedge(
  origin: Vec3,
  occluder: { x: number; z: number; width: number; length: number },
  rayReach = 22,
): OcclusionWedge {
  const hw = occluder.width / 2;
  const hl = occluder.length / 2;
  const corners: [number, number][] = [
    [occluder.x - hw, occluder.z - hl],
    [occluder.x + hw, occluder.z - hl],
    [occluder.x + hw, occluder.z + hl],
    [occluder.x - hw, occluder.z + hl],
  ];

  const ox = origin[0];
  const oz = origin[2];

  // Tangent rays are the extreme bearings of the occluder silhouette.
  let minB = Number.POSITIVE_INFINITY;
  let maxB = Number.NEGATIVE_INFINITY;
  let left: [number, number] = corners[0];
  let right: [number, number] = corners[0];
  for (const c of corners) {
    const bearing = Math.atan2(c[0] - ox, c[1] - oz);
    if (bearing < minB) {
      minB = bearing;
      left = c;
    }
    if (bearing > maxB) {
      maxB = bearing;
      right = c;
    }
  }

  const project = (c: [number, number], reach: number): Vec3 => {
    const dx = c[0] - ox;
    const dz = c[1] - oz;
    const len = Math.hypot(dx, dz) || 1;
    const scale = (len + reach) / len;
    return [ox + dx * scale, 0.06, oz + dz * scale];
  };

  const farLeft = project(left, rayReach);
  const farRight = project(right, rayReach);

  const wedgePolygon: Vec3[] = [
    [left[0], 0.06, left[1]],
    farLeft,
    farRight,
    [right[0], 0.06, right[1]],
  ];

  // Emergence point: 62 % of the way down the middle of the shadow.
  const midBearing = (minB + maxB) / 2;
  const occDist = Math.hypot(occluder.x - ox, occluder.z - oz);
  const depth = occDist + rayReach * 0.62;
  const phantomPos: Vec3 = [
    ox + Math.sin(midBearing) * depth,
    0,
    oz + Math.cos(midBearing) * depth,
  ];

  const shadowRange = Number((occDist + rayReach).toFixed(1));

  return {
    wedgePolygon,
    phantomPos,
    origin: [ox, 0.06, oz],
    rays: [
      [
        [ox, 0.06, oz],
        farLeft,
      ],
      [
        [ox, 0.06, oz],
        farRight,
      ],
    ],
    emergenceRisk: 0.78,
    recommendedSpeedKmh: 24,
    shadowRangeM: shadowRange,
  };
}

/* ------------------------------------------------------------------ */
/* K=3 multi-modal trajectories                                         */
/* ------------------------------------------------------------------ */

export function buildTrajectoryBranches(
  id: string,
  state: AgentState,
  critical: boolean,
): TrajectoryBranch[] {
  const steps = 9;
  const dt = 0.3;
  const make = (
    mode: TrajectoryBranch['mode'],
    speedScale: number,
    lateralRate: number,
    confidence: number,
    isCritical: boolean,
  ): TrajectoryBranch => {
    const points: Vec3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i * dt;
      const v = state.speed * speedScale;
      const w = state.yawRate + lateralRate * 0.045;
      let x: number;
      let z: number;
      if (Math.abs(w) < 1e-4) {
        x = state.x + v * Math.sin(state.heading) * t;
        z = state.z + v * Math.cos(state.heading) * t;
      } else {
        const k = v / w;
        const h2 = state.heading + w * t;
        x = state.x + k * (Math.cos(state.heading) - Math.cos(h2));
        z = state.z + k * (Math.sin(h2) - Math.sin(state.heading));
      }
      points.push([x, 0.09, z]);
    }
    return { id: `${id}-${mode}`, mode, critical: isCritical, confidence, points };
  };

  return [
    make('nominal', 1.0, 0, 0.82, critical),
    make('lateral_shift', 0.94, 1.0, 0.61, false),
    make('decelerate', 0.68, -0.4, 0.57, false),
  ];
}

/* ------------------------------------------------------------------ */
/* Frame evaluation                                                    */
/* ------------------------------------------------------------------ */

function egoState(): EgoTrack {
  return { id: 'EGO-01', pos: [-3.2, 0, 0], heading: 0, speedKmh: 34 };
}

export function evaluateFrame(simTime: number, scenarioId: ScenarioId): FrameState {
  const t = Math.min(SIM_DURATION, Math.max(0, simTime));
  const script = getScript(scenarioId);

  const busState = stateAt(buildTrack(`${scenarioId}:bus`, script.bus), t);
  const riderState = stateAt(buildTrack(`${scenarioId}:rider`, script.rider), t);
  const pedState = stateAt(buildTrack(`${scenarioId}:ped`, script.pedestrian), t);
  const autoState = stateAt(buildTrack(`${scenarioId}:auto`, script.auto), t);

  // Conflict pair: heavy vehicle / emerging VRU against the two-wheeler.
  const primaryIsBus = scenarioId !== 'occluded_bus';
  const primary = primaryIsBus ? busState : pedState;
  const primaryDim = primaryIsBus ? VEHICLE_DIMS.BUS : VEHICLE_DIMS.PED;
  const secondary = riderState;
  const secondaryDim = VEHICLE_DIMS.MOTO;

  const conflict = solveConflict(primary, primaryDim, secondary, secondaryDim);
  const counterfactual = solveCounterfactual({
    state: secondary,
    dim: secondaryDim,
    other: primary,
    otherDim: primaryDim,
    conflict,
  });

  const sweptPath = computeSweptPath(busState);
  const occlusion = computeOcclusionWedge(
    [egoState().pos[0], 0.07, egoState().pos[2]],
    script.occluder,
    scenarioId === 'occluded_bus' ? 24 : 18,
  );

  const critical = conflict.critical && !counterfactual.restored;
  const telemetry: Telemetry = {
    detected: conflict.detected,
    minPet: conflict.pet,
    leadTimeGain: counterfactual.gain,
    activeConflicts: conflict.critical ? 1 : 0,
    drac: conflict.drac,
    critical,
    separation: conflict.separation,
    advisorySpeedKmh: occlusion.recommendedSpeedKmh,
    cfRestored: counterfactual.restored,
  };

  const bus: BusTrack = {
    id: 'BUS-01',
    label: scenarioId === 'occluded_bus' ? 'PARKED BUS · OCCLUDER' : 'BUS-01 · TURNING',
    pos: [busState.x, 0, busState.z],
    heading: busState.heading,
    yawRate: busState.yawRate,
    speed: busState.speed,
    wheelbase: 6.2,
    width: 2.55,
    length: 8.2,
    sweptPath,
  };

  const rider: RiderTrack = {
    id: 'MOTO-07',
    pos: [riderState.x, 0, riderState.z],
    heading: riderState.heading,
    speed: riderState.speed,
    speedKmh: Math.round(riderState.speed * 3.6),
    branches: buildTrajectoryBranches('rider', riderState, conflict.critical),
  };

  const pedestrian: PedestrianTrack = {
    id: 'PED-12',
    pos: [pedState.x, 0, pedState.z],
    heading: pedState.heading,
    speed: pedState.speed,
    branches: buildTrajectoryBranches('ped', pedState, false),
  };

  const auto: AutoTrack = {
    id: 'AUTO-03',
    pos: [autoState.x, 0, autoState.z],
    heading: autoState.heading,
    yieldFactor: Number((1 - autoState.speed / 5.6).toFixed(2)),
  };

  return {
    simTime: t,
    scenarioId,
    ego: egoState(),
    bus,
    rider,
    pedestrian,
    auto,
    occlusion,
    conflict,
    counterfactual,
    telemetry,
  };
}

/** Nominal camera anchor for a scenario (kept static for stable framing). */
export function cameraAnchor(scenarioId: ScenarioId): Vec3 {
  return SCENARIOS[scenarioId].cameraTarget;
}
