/**
 * StreetLens telemetry domain model.
 *
 * Every value that reaches the UI is produced by deterministic kinematic
 * formulas in `src/engine/kinematics.ts`. Nothing here is randomised.
 *
 * Scene coordinate convention (metres):
 *   +X  lateral, right of the sensor origin
 *   +Y  vertical, up above the road plane (road surface = 0)
 *   +Z  longitudinal, forward along the corridor
 */

/** Mutable XYZ triple used for scene geometry and polylines. */
export type Vec3 = [number, number, number];

/** Scenario identifiers — one deterministic world each. */
export type ScenarioId = 'junction_swept' | 'occluded_bus' | 'glare_yield';

/** Camera presets exposed by the 3D Spatial Lab. */
export type CameraPreset = 'orbit' | 'chase' | 'bev' | 'top';

/** K=3 multi-modal forecast branch labels. */
export type TrajectoryMode = 'nominal' | 'lateral_shift' | 'decelerate';

export interface Scenario {
  id: ScenarioId;
  /** Short label used on switcher buttons. */
  label: string;
  /** Full editorial label used on cards. */
  title: string;
  /** Uppercase telemetry tag, e.g. `SWEEP-PATH · PET`. */
  focusTag: string;
  subtitle: string;
  /** Playback horizon in seconds (0.0 – 10.0). */
  duration: number;
  /** Deterministic world anchor where the two conflict parties converge. */
  conflictPoint: Vec3;
  /** Fixed camera target used by the non-following presets. */
  cameraTarget: Vec3;
}

export interface ScenarioList {
  junction_swept: Scenario;
  occluded_bus: Scenario;
  glare_yield: Scenario;
}

/* ------------------------------------------------------------------ */
/* Track / agent geometry                                              */
/* ------------------------------------------------------------------ */

/** Closed corridor polygon swept by a heavy vehicle's body while turning. */
export interface SweptPath {
  /** Closed loop (outer edge forward + inner edge reversed) for fill meshes. */
  polygon: Vec3[];
  /** Outer boundary of the swept corridor. */
  outerEdge: Vec3[];
  /** Inner boundary — carries the Ackermann off-tracking bite. */
  innerEdge: Vec3[];
  /** Instantaneous turn radius of the front-axle path (m). */
  turnRadius: number;
  /** Inner rear-axle off-tracking, L² / 2R (m). */
  offTracking: number;
  /** Front-axle steering angle (rad), mirrored on the 3D model. */
  steerAngle: number;
}

/** Visibility shadow cast past a large occluder from the sensor origin. */
export interface OcclusionWedge {
  wedgePolygon: Vec3[];
  /** Predicted emergence point of a hidden VRU inside the shadow. */
  phantomPos: Vec3;
  /** Ray origin — the StreetLens sensor, follows the ego vehicle. */
  origin: Vec3;
  /** Two tangent rays from the origin through the occluder edges. */
  rays: [Vec3, Vec3][];
  /** Normalised emergence risk in [0, 1]. */
  emergenceRisk: number;
  /** Advisory speed cap inside the shadow zone (km/h). */
  recommendedSpeedKmh: number;
  /** Longitudinal distance from the sensor to the shadow (m). */
  shadowRangeM: number;
}

/** One branch of a K=3 multi-modal trajectory forecast. */
export interface TrajectoryBranch {
  id: string;
  mode: TrajectoryMode;
  /** Branch flagged as the conflict-carrying hypothesis. */
  critical: boolean;
  /** Model confidence in [0, 1] — deterministic weighting, not sampled. */
  confidence: number;
  points: Vec3[];
}

export interface BusTrack {
  id: string;
  label: string;
  pos: Vec3;
  /** Yaw about +Y; 0 faces +Z. */
  heading: number;
  yawRate: number;
  speed: number;
  wheelbase: number;
  width: number;
  length: number;
  sweptPath: SweptPath;
}

export interface RiderTrack {
  id: string;
  pos: Vec3;
  heading: number;
  speed: number;
  speedKmh: number;
  branches: TrajectoryBranch[];
}

export interface PedestrianTrack {
  id: string;
  pos: Vec3;
  heading: number;
  speed: number;
  branches: TrajectoryBranch[];
}

export interface AutoTrack {
  id: string;
  pos: Vec3;
  heading: number;
  /** 1 = yielding, 0 = proceeding. */
  yieldFactor: number;
}

export interface EgoTrack {
  id: string;
  pos: Vec3;
  heading: number;
  /** Recorded platform speed of the uploaded optical clip (km/h). */
  speedKmh: number;
}

/* ------------------------------------------------------------------ */
/* Conflict solving, counterfactual braking                            */
/* ------------------------------------------------------------------ */

export interface ConflictSolution {
  /** World point where the two predicted paths intersect. */
  conflictPoint: Vec3;
  /** False when the extrapolated paths never cross inside the horizon. */
  detected: boolean;
  /** Time for the primary party to occupy the conflict point (s). */
  tPrimary: number;
  /** Time for the two-wheeler to occupy the conflict point (s). */
  tSecondary: number;
  /** Straight-line separation at the current frame (m). */
  separation: number;
  /** Closing speed along the line of sight (m/s). */
  closingSpeed: number;
  /** Post-Encroachment Time between the two occupancy windows (s). */
  pet: number;
  /** Deceleration Rate to Avoid Crash, v² / 2d (m/s²). */
  drac: number;
  /** True when PET drops below the 1.50 s surrogate-safety threshold. */
  critical: boolean;
}

export interface CounterfactualSolution {
  /** Agent that receives the counterfactual braking advisory. */
  agentId: string;
  /** Position where braking was engaged (0.6 s before the current frame). */
  brakeOrigin: Vec3;
  /** Smooth decelerating trajectory from `brakeOrigin` to rest. */
  path: Vec3[];
  /** Rest point of the counterfactual trajectory. */
  stopPoint: Vec3;
  /** Seconds from brake engagement to standstill (s). */
  stopTime: number;
  /** Distance still short of the conflict point at rest (m); 0 = reaches it. */
  shortOfConflict: number;
  /** Counterfactual Post-Encroachment Time (s). */
  pet: number;
  /** Clearance time bought versus the baseline (s). */
  gain: number;
  /** True when the advisory restores PET ≥ 1.80 s. */
  restored: boolean;
}

export interface Telemetry {
  /** False when the predicted paths do not cross — PET reads `null`. */
  detected: boolean;
  /** Minimum Post-Encroachment Time across active conflict pairs (s). */
  minPet: number;
  /** Clearance restored by the −2.2 m/s² / 0.6 s-earlier advisory (s). */
  leadTimeGain: number;
  /** Count of conflict pairs below the 1.50 s threshold. */
  activeConflicts: number;
  /** Worst-case Deceleration Rate to Avoid Crash (m/s²). */
  drac: number;
  critical: boolean;
  /** Straight-line separation between the conflict parties (m). */
  separation: number;
  /** Advisory speed for the occluded shadow zone (km/h). */
  advisorySpeedKmh: number;
  /** Whether the counterfactual restored PET ≥ 1.80 s. */
  cfRestored: boolean;
}

/** Fully evaluated deterministic frame — the only input the scene needs. */
export interface FrameState {
  simTime: number;
  scenarioId: ScenarioId;
  ego: EgoTrack;
  bus: BusTrack;
  rider: RiderTrack;
  pedestrian: PedestrianTrack;
  auto: AutoTrack;
  occlusion: OcclusionWedge;
  conflict: ConflictSolution;
  counterfactual: CounterfactualSolution;
  telemetry: Telemetry;
}

/* ------------------------------------------------------------------ */
/* UI state                                                            */
/* ------------------------------------------------------------------ */

export interface LayerVisibility {
  occlusion: boolean;
  trajectories: boolean;
  labels: boolean;
}

export type ViewId = 'overview' | 'lab' | 'video' | 'analysis' | 'report' | 'benchmarks';

/* ------------------------------------------------------------------ */
/* Static editorial content (Benchmarks & Research)                    */
/* ------------------------------------------------------------------ */

export interface BenchmarkRow {
  scenario: string;
  baselineLead: string;
  streetLensLead: string;
  minPet: string;
  suppression: string;
  /** Normalised bar widths (0–100) for the comparison bars. */
  bars: { baseline: number; streetlens: number; pet: number; suppression: number };
}

export interface MetricCard {
  key: string;
  name: string;
  formula: string;
  definition: string;
  target: string;
}

export interface DatasetSpec {
  name: string;
  role: string;
  scale: string;
  status: string;
}

export interface LiteratureItem {
  title: string;
  anchor: string;
  detail: string;
}
