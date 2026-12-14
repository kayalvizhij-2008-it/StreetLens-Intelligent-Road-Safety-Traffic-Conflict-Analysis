import type { BenchmarkRow, DatasetSpec, LiteratureItem, MetricCard } from '../types/telemetry';

/**
 * Editorial reference content for the Benchmarks & Research view.
 * The numbers are the hackathon submission's reference evaluation — the live
 * Spatial Lab computes its own deterministic values every frame.
 */
export const BENCHMARK_ROWS: BenchmarkRow[] = [
  {
    scenario: 'Turning Bus + Filtering Two-Wheeler',
    baselineLead: '0.45 s',
    streetLensLead: '+1.42 s',
    minPet: '0.92 s → 2.14 s',
    suppression: '78 %',
    bars: { baseline: 26, streetlens: 82, pet: 54, suppression: 78 },
  },
  {
    scenario: 'Parked Bus Occlusion & Stepping Pedestrian',
    baselineLead: '0.20 s',
    streetLensLead: '+1.18 s',
    minPet: '1.08 s → 2.26 s',
    suppression: '82 %',
    bars: { baseline: 12, streetlens: 68, pet: 62, suppression: 82 },
  },
  {
    scenario: 'High-Beam Glare & Multi-Agent Yielding',
    baselineLead: '0.52 s',
    streetLensLead: '+0.96 s',
    minPet: '1.31 s → 2.41 s',
    suppression: '74 %',
    bars: { baseline: 30, streetlens: 56, pet: 70, suppression: 74 },
  },
];

export const METRIC_CARDS: MetricCard[] = [
  {
    key: 'pet',
    name: 'Post-Encroachment Time',
    formula: 'PET = t₂,enter − t₁,clear',
    definition:
      'Time gap between one road user clearing the shared conflict point and the next one entering it. Predicted per frame from receding-horizon constant-parameter extrapolation of both agents.',
    target: '< 1.50 s flags a conflict',
  },
  {
    key: 'drac',
    name: 'Deceleration Rate to Avoid Crash',
    formula: 'DRAC = v² / 2d',
    definition:
      'Constant deceleration the following agent would need to apply, given closing speed v and separation d, to avoid the conflict. Independent of driver reaction assumptions.',
    target: '> 3.5 m/s² is severe',
  },
  {
    key: 'lead',
    name: 'Warning Lead-Time Gain',
    formula: 'Δt = PET_cf − PET_base',
    definition:
      'Clearance time restored by the counterfactual advisory — a −2.2 m/s² deceleration engaged 0.6 s earlier than the reactive baseline.',
    target: '≥ 1.80 s restored',
  },
  {
    key: 'fpr',
    name: 'False-Positive Suppression',
    formula: '1 − FP_advised / FP_raw',
    definition:
      'Share of crawl-speed and static-curb alerts gated out by the swept-path occupancy and shadow-wedge masks before an advisory is raised.',
    target: '≥ 70 % of raw alarms',
  },
  {
    key: 'fps',
    name: 'Render Telemetry',
    formula: 'frames / elapsed',
    definition:
      'Measured client frame rate of the R3F viewport, clamped to the 24–120 Hz band for display. Reported alongside the deterministic sim clock.',
    target: '≥ 55 FPS on integrated GPUs',
  },
];

export const DATASETS: DatasetSpec[] = [
  {
    name: 'IDD',
    role: 'India Driving Dataset — heterogeneous traffic, unstructured road classes, no lane discipline',
    scale: '18 h · 10 044 frames',
    status: 'Primary target',
  },
  {
    name: 'IDD-PeD',
    role: 'Pedestrian subset for occluded emergence and crossing-intent labelling',
    scale: 'Dense VRU labels',
    status: 'Primary target',
  },
  {
    name: 'JAAD / PIE',
    role: 'Pedestrian crossing behaviour and intent cues from vehicle-mounted cameras',
    scale: '82 h · action labels',
    status: 'Intent baseline',
  },
  {
    name: 'BDD100K',
    role: 'Nighttime glare conditioning, drivable-area and object detection at scale',
    scale: '100 K clips',
    status: 'Glare validation',
  },
  {
    name: 'nuScenes',
    role: '3D / BEV ground truth for calibrating metric swept-path and occlusion geometry',
    scale: '1 000 scenes · 3D boxes',
    status: 'Geometry calibration',
  },
];

export const LITERATURE: LiteratureItem[] = [
  {
    title: 'Social-STGCNN',
    anchor: 'Moses et al., CVPR 2020',
    detail:
      'Social pooling over a spatio-temporal graph conv net — grounds the K=3 interaction graph used when the rider and the turning bus share a conflict region.',
  },
  {
    title: 'Trajectron++',
    anchor: 'Mangalam et al., IJCV 2021',
    detail:
      'Dynamical multi-modal trajectory forecasting with heterogenous agents — the source of the nominal / lateral-shift / decelerate branch decomposition.',
  },
  {
    title: 'Inverse Perspective Mapping',
    anchor: 'Bertozzi & Broggi, 1998',
    detail:
      'Ground-plane homography that lifts the optical feed into metric BEV so swept-path polygons and ray casts are expressed in metres, not pixels.',
  },
  {
    title: 'PET & DRAC surrogate safety',
    anchor: 'Gettman et al., TRR 2008 · AASHTO',
    detail:
      'Surrogate safety assessment definitions for post-encroachment time and deceleration rate to avoid a crash — the evaluation backbone of the framework.',
  },
  {
    title: 'Ackermann steering geometry',
    anchor: 'Vehicle dynamics classical model',
    detail:
      'Inner rear-axle off-tracking L²/2R for heavy vehicles, used to build the translucent swept-path ribbon instead of a static rectangular bounding zone.',
  },
  {
    title: 'Occlusion-aware VRU perception',
    anchor: 'Sivaraman & Trivedi, 2013 · recent BEV works',
    detail:
      'Visibility-shadow reasoning behind large stationary vehicles — extended here into ray-cast wedges with an advisory speed cap inside the shadow.',
  },
];

export const PILLARS = [
  {
    tag: 'Heavy Vehicles',
    title: 'Ackermann Swept-Path',
    desc: 'Inner rear-axle off-tracking (L²/2R) of a turning bus is swept as a translucent amber corridor — not a static bounding rectangle — so filtering two-wheelers inside the bite are flagged.',
    metric: 'off-track 0.9 m @ R 20 m',
  },
  {
    tag: 'Phantom Emergence',
    title: 'Occlusion Ray-Casting',
    desc: 'Tangent rays from the sensor origin past a curbside occluder build a violet visibility wedge, giving an emergence risk and a 24 km/h advisory before the VRU is observable.',
    metric: 'shadow range 24 m',
  },
  {
    tag: 'Mixed Traffic',
    title: 'K=3 Trajectories & Yielding',
    desc: 'Every tracked VRU carries three deterministic hypotheses — nominal, lateral shift, decelerate — with model confidence, plus an explicit yielding factor for the auto-rickshaw.',
    metric: '3 branches · 0.3 s steps',
  },
  {
    tag: 'Actionable Safety',
    title: 'Counterfactual PET Replay',
    desc: 'Re-runs the conflict with −2.2 m/s² engaged 0.6 s earlier and reports the restored Post-Encroachment Time against the 1.80 s safety target.',
    metric: 'PET ≥ 1.80 s restored',
  },
];
