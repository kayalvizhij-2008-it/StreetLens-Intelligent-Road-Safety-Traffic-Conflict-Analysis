import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Grid, Html, Line, OrbitControls } from '@react-three/drei';
import type { FrameState, LayerVisibility, CameraPreset, Vec3 } from '../types/telemetry';

/* ------------------------------------------------------------------ */
/* Scene constants                                                     */
/* ------------------------------------------------------------------ */

const ROAD_HALF = 7;
const ROAD_Z0 = -27;
const ROAD_Z1 = 83;
const ROAD_LEN = ROAD_Z1 - ROAD_Z0;
const ROAD_MID_Z = (ROAD_Z0 + ROAD_Z1) / 2;

/** T-junction: side carriageway peeling off the left kerb (scenario A). */
const SIDE_X0 = -46;
const SIDE_X1 = -ROAD_HALF;
const SIDE_Z0 = 29;
const SIDE_Z1 = 45;
/** Slightly wider gap in the raised median so the bus can cut through it. */
const MEDIAN_GAP_Z0 = 27;
const MEDIAN_GAP_Z1 = 47;

const inRange = (v: number, a: number, b: number) => v > a && v < b;

const COL = {
  ground: '#05070C',
  road: '#0E1520',
  roadLit: '#121B29',
  curb: '#111827',
  grid: '#182232',
  gridSection: '#24344D',
  edge: '#38BDF8',
  lane: '#475569',
  amber: '#F59E0B',
  violet: '#818CF8',
  cyan: '#22D3EE',
  coral: '#F43F5E',
};

type ControlsLike = {
  target: THREE.Vector3;
  update: () => void;
} | null;

interface StageProps {
  frame: FrameState;
  cameraPreset: CameraPreset;
  layers: LayerVisibility;
  counterfactualActive: boolean;
  glareFilter: boolean;
  compact: boolean;
  controlsRef: React.MutableRefObject<ControlsLike>;
}

/* ------------------------------------------------------------------ */
/* Camera presets + smooth transitions                                 */
/* ------------------------------------------------------------------ */

interface PresetDef {
  position: (a: Vec3) => [number, number, number];
  target: (a: Vec3) => [number, number, number];
}

const PRESETS: Record<CameraPreset, PresetDef> = {
  orbit: {
    position: (a) => [a[0] + 13, 11, a[2] - 12],
    target: (a) => [a[0], 1.0, a[2]],
  },
  chase: {
    position: (a) => [a[0] - 1.5, 5.4, a[2] - 15],
    target: (a) => [a[0], 1.4, a[2] + 7],
  },
  bev: {
    position: (a) => [a[0] + 17, 24, a[2] + 3],
    target: (a) => [a[0], 0.4, a[2] + 2],
  },
  top: {
    position: (a) => [a[0] + 0.01, 44, a[2] + 0.01],
    target: (a) => [a[0], 0, a[2]],
  },
};

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function CameraRig({
  preset,
  anchor,
  controlsRef,
}: {
  preset: CameraPreset;
  anchor: Vec3;
  controlsRef: React.MutableRefObject<ControlsLike>;
}) {
  const { camera } = useThree();
  const last = useRef(preset);
  const anim = useRef({
    active: false,
    t: 0,
    fromPos: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    fromTgt: new THREE.Vector3(),
    toTgt: new THREE.Vector3(),
  });

  useEffect(() => {
    if (last.current === preset) return;
    last.current = preset;
    const s = anim.current;
    s.fromPos.copy(camera.position);
    s.toPos.set(...PRESETS[preset].position(anchor));
    const ctrl = controlsRef.current;
    s.fromTgt.copy(ctrl ? ctrl.target : new THREE.Vector3(...PRESETS.orbit.target(anchor)));
    s.toTgt.set(...PRESETS[preset].target(anchor));
    s.t = 0;
    s.active = true;
  }, [preset, anchor, camera, controlsRef]);

  useFrame((_, dt) => {
    const s = anim.current;
    if (!s.active) return;
    s.t = Math.min(1, s.t + dt / 0.9);
    const e = easeInOut(s.t);
    camera.position.lerpVectors(s.fromPos, s.toPos, e);
    const ctrl = controlsRef.current;
    if (ctrl) {
      ctrl.target.lerpVectors(s.fromTgt, s.toTgt, e);
      ctrl.update();
    }
    if (s.t >= 1) s.active = false;
  });

  return null;
}

/* ------------------------------------------------------------------ */
/* Road corridor                                                       */
/* ------------------------------------------------------------------ */

function Streetlight({ x, z, facing, glare }: { x: number; z: number; facing: number; glare: boolean }) {
  return (
    <group position={[x, 0.2, z]} rotation={[0, facing, 0]}>
      <mesh position={[0, 2.6, 0]} castShadow>
        <cylinderGeometry args={[0.07, 0.11, 5.2, 8]} />
        <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.35} />
      </mesh>
      <mesh position={[-0.8, 5.1, 0]}>
        <boxGeometry args={[1.7, 0.09, 0.26]} />
        <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.3} />
      </mesh>
      <mesh position={[-1.55, 5.0, 0]}>
        <boxGeometry args={[0.46, 0.07, 0.24]} />
        <meshStandardMaterial
          color="#E0F2FE"
          emissive="#7DD3FC"
          emissiveIntensity={glare ? 0.35 : 1.0}
        />
      </mesh>
      <mesh position={[0, 0.12, 0]}>
        <boxGeometry args={[0.44, 0.24, 0.44]} />
        <meshStandardMaterial color="#0F172A" roughness={0.9} />
      </mesh>
    </group>
  );
}

/** Forward-pointing carriageway arrow painted on the asphalt. */
function RoadArrow({ x, z, reverse }: { x: number; z: number; reverse?: boolean }) {
  const rot = reverse ? Math.PI : 0;
  return (
    <group position={[x, 0.02, z]} rotation={[0, rot, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.34, 3.4]} />
        <meshBasicMaterial color="#334155" />
      </mesh>
      <mesh position={[0, 0.001, 2.2]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0, 3]} />
        <meshBasicMaterial color="#334155" />
      </mesh>
      <group position={[0, 0.001, 2.1]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh>
          <circleGeometry args={[1.05, 3]} />
          <meshBasicMaterial color="#334155" />
        </mesh>
      </group>
    </group>
  );
}

function RoadEnvironment({ glare, showGrid }: { glare: boolean; showGrid: boolean }) {
  const curbBands = useMemo(() => {
    const out: number[] = [];
    for (let z = ROAD_Z0 + 3; z < ROAD_Z1; z += 5) out.push(z);
    return out;
  }, []);

  const lamps = useMemo(() => {
    const out: { x: number; z: number; facing: number }[] = [];
    for (let z = ROAD_Z0 + 8; z < ROAD_Z1; z += 17) {
      // The near-side column would stand in the middle of the side carriageway.
      if (!inRange(z, SIDE_Z0 - 2, SIDE_Z1 + 2)) {
        out.push({ x: -8.4, z, facing: -Math.PI / 2 });
      }
      out.push({ x: 8.4, z: z + 8.5, facing: Math.PI / 2 });
    }
    return out;
  }, []);

  const arrows = useMemo(() => {
    const out: { x: number; z: number; reverse: boolean }[] = [];
    for (let z = ROAD_Z0 + 12; z < ROAD_Z1; z += 22) {
      out.push({ x: -5.3, z, reverse: false });
      out.push({ x: -1.8, z: z + 11, reverse: false });
      out.push({ x: 1.8, z, reverse: true });
      out.push({ x: 5.3, z: z + 11, reverse: true });
    }
    return out;
  }, []);

  const edgeLines = useMemo(() => {
    const out: { points: [Vec3, Vec3]; kind: 'edge' | 'lane' }[] = [];
    const xs = [-ROAD_HALF + 0.15, -3.5, 3.5, ROAD_HALF - 0.15];
    xs.forEach((x, i) => {
      const kind = i === 0 || i === 3 ? 'edge' : 'lane';
      if (i === 0) {
        // Kerb line breaks for the junction mouth.
        out.push({ points: [[x, 0.03, ROAD_Z0], [x, 0.03, SIDE_Z0]], kind });
        out.push({ points: [[x, 0.03, SIDE_Z1], [x, 0.03, ROAD_Z1]], kind });
      } else {
        out.push({ points: [[x, 0.03, ROAD_Z0], [x, 0.03, ROAD_Z1]], kind });
      }
    });
    // Side carriageway kerb lines + centre line.
    out.push({ points: [[SIDE_X0, 0.03, SIDE_Z0], [SIDE_X1, 0.03, SIDE_Z0]], kind: 'edge' });
    out.push({ points: [[SIDE_X0, 0.03, SIDE_Z1], [SIDE_X1, 0.03, SIDE_Z1]], kind: 'edge' });
    out.push({ points: [[SIDE_X0, 0.03, (SIDE_Z0 + SIDE_Z1) / 2], [SIDE_X1, 0.03, (SIDE_Z0 + SIDE_Z1) / 2]], kind: 'lane' });
    return out;
  }, []);

  return (
    <group>
      {/* Deep obsidian terrain beyond the corridor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, ROAD_MID_Z]} receiveShadow>
        <planeGeometry args={[260, 300]} />
        <meshStandardMaterial color={COL.ground} roughness={0.98} metalness={0.04} />
      </mesh>

      {/* Asphalt carriageway */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, ROAD_MID_Z]} receiveShadow>
        <planeGeometry args={[ROAD_HALF * 2, ROAD_LEN]} />
        <meshStandardMaterial
          color={glare ? COL.roadLit : COL.road}
          roughness={0.8}
          metalness={0.14}
        />
      </mesh>

      {/* Raised median strip with painted curb stones — broken at the junction */}
      {[
        [ROAD_Z0, MEDIAN_GAP_Z0],
        [MEDIAN_GAP_Z1, ROAD_Z1],
      ].map(([a, b]) => (
        <mesh key={`med${a}`} position={[0, 0.08, (a + b) / 2]} receiveShadow castShadow>
          <boxGeometry args={[0.9, 0.16, b - a]} />
          <meshStandardMaterial color="#0B1220" roughness={0.85} />
        </mesh>
      ))}
      {curbBands
        .filter((z) => !inRange(z, MEDIAN_GAP_Z0, MEDIAN_GAP_Z1))
        .map((z, i) => (
        <group key={`m${z}`}>
          <mesh position={[0, 0.17, z]}>
            <boxGeometry args={[0.94, 0.03, 2.4]} />
            <meshStandardMaterial
              color={i % 2 === 0 ? '#F59E0B' : '#0F172A'}
              emissive={i % 2 === 0 ? '#7C4A08' : '#000000'}
              emissiveIntensity={0.35}
            />
          </mesh>
        </group>
      ))}

      {/* Left & right raised kerb / footpath shoulders (left one breaks at the junction) */}
      {[-1, 1].map((side) => (
        <group key={side}>
          {(side === 1
            ? [[ROAD_Z0, ROAD_Z1]]
            : [
                [ROAD_Z0, SIDE_Z0],
                [SIDE_Z1, ROAD_Z1],
              ]
          ).map(([a, b]) => (
            <mesh
              key={`fp${side}${a}`}
              position={[side * 7.6, 0.12, (a + b) / 2]}
              receiveShadow
              castShadow
            >
              <boxGeometry args={[1.3, 0.24, b - a]} />
              <meshStandardMaterial color={COL.curb} roughness={0.88} metalness={0.08} />
            </mesh>
          ))}
          {curbBands
            .filter((z) => side === 1 || !inRange(z, SIDE_Z0, SIDE_Z1))
            .map((z) => (
            <mesh key={`c${side}${z}`} position={[side * 7.0, 0.245, z]}>
              <boxGeometry args={[0.18, 0.04, 2.4]} />
              <meshStandardMaterial
                color={Math.round(z / 5) % 2 === 0 ? '#F59E0B' : '#111827'}
                roughness={0.7}
              />
            </mesh>
          ))}
        </group>
      ))}

      {/* Junction side carriageway peeling off to the left */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(SIDE_X0 + SIDE_X1) / 2, -0.01, (SIDE_Z0 + SIDE_Z1) / 2]}
        receiveShadow
      >
        <planeGeometry args={[SIDE_X1 - SIDE_X0, SIDE_Z1 - SIDE_Z0]} />
        <meshStandardMaterial
          color={glare ? COL.roadLit : COL.road}
          roughness={0.8}
          metalness={0.14}
        />
      </mesh>

      {/* Metric ground grid */}
      {showGrid && (
        <Grid
          position={[0, 0.012, ROAD_MID_Z]}
          args={[140, 150]}
          cellSize={2}
          cellThickness={0.55}
          cellColor={COL.grid}
          sectionSize={10}
          sectionThickness={1.1}
          sectionColor={COL.gridSection}
          fadeDistance={95}
          fadeStrength={1.4}
          infiniteGrid={false}
        />
      )}

      {/* Lane edges, lane dividers and directional markings */}
      {edgeLines.map((l, i) => (
        <Line
          key={`e${i}`}
          points={l.points}
          color={l.kind === 'edge' ? COL.edge : COL.lane}
          lineWidth={l.kind === 'edge' ? 1.9 : 1.3}
          dashed={l.kind === 'lane'}
          dashSize={2.6}
          gapSize={2.2}
        />
      ))}

      {arrows.map((a, i) => (
        <RoadArrow key={`a${i}`} x={a.x} z={a.z} reverse={a.reverse} />
      ))}

      {/* Overhead gantry across the corridor */}
      <group position={[0, 0, ROAD_MID_Z + 26]}>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 8.1, 3.2, 0]} castShadow>
            <boxGeometry args={[0.3, 6.4, 0.3]} />
            <meshStandardMaterial color="#334155" metalness={0.7} roughness={0.3} />
          </mesh>
        ))}
        <mesh position={[0, 6.3, 0]} castShadow>
          <boxGeometry args={[16.5, 0.34, 0.34]} />
          <meshStandardMaterial color="#334155" metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[-3.4, 5.6, 0]}>
          <boxGeometry args={[4.6, 1.2, 0.12]} />
          <meshStandardMaterial
            color="#0B2545"
            emissive="#0EA5E9"
            emissiveIntensity={0.28}
            roughness={0.5}
          />
        </mesh>
      </group>

      {lamps.map((l, i) => (
        <Streetlight key={`l${i}`} x={l.x} z={l.z} facing={l.facing} glare={glare} />
      ))}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Agents                                                              */
/* ------------------------------------------------------------------ */

function EgoVehicle({ compact, glare }: { compact: boolean; glare: boolean }) {
  const sweep = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (sweep.current) sweep.current.rotation.z = state.clock.elapsedTime * 0.9;
  });

  return (
    <group position={[-3.2, 0, 0]}>
      <mesh position={[0, 0.66, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.86, 1.08, 4.2]} />
        <meshStandardMaterial color="#1E293B" metalness={0.55} roughness={0.34} />
      </mesh>
      <mesh position={[0, 1.34, -0.3]}>
        <boxGeometry args={[1.56, 0.56, 2.1]} />
        <meshStandardMaterial
          color="#38BDF8"
          transparent
          opacity={0.36}
          roughness={0.12}
          metalness={0.2}
        />
      </mesh>
      <mesh position={[0, 1.46, 2.16]}>
        <boxGeometry args={[0.4, 0.15, 0.24]} />
        <meshStandardMaterial color={COL.cyan} emissive={COL.cyan} emissiveIntensity={1.1} />
      </mesh>
      {[
        [-0.97, 0.35, 1.34],
        [0.97, 0.35, 1.34],
        [-0.97, 0.35, -1.34],
        [0.97, 0.35, -1.34],
      ].map((p, i) => (
        <mesh key={i} position={p as Vec3} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.35, 0.35, 0.24, 14]} />
          <meshStandardMaterial color="#0F172A" roughness={0.85} />
        </mesh>
      ))}
      {/* Deterministic optical sweep disc on the sensor origin */}
      <mesh ref={sweep} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.6, 2.75, 48, 1, 0, Math.PI * 0.55]} />
        <meshBasicMaterial
          color={COL.cyan}
          transparent
          opacity={glare ? 0.18 : 0.32}
          side={THREE.DoubleSide}
        />
      </mesh>
      {!compact && (
        <Html position={[0, 2.3, 0]} center distanceFactor={30}>
          <div className="whitespace-nowrap rounded border border-cyan-400/40 bg-slate-950/90 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
            EGO-01 · SENSOR ORIGIN
          </div>
        </Html>
      )}
    </group>
  );
}

function HeavyBus({
  frame,
  critical,
  compact,
}: {
  frame: FrameState;
  critical: boolean;
  compact: boolean;
}) {
  const bus = frame.bus;
  const steer = Math.max(-0.5, Math.min(0.5, bus.sweptPath.steerAngle * (bus.yawRate >= 0 ? 1 : -1)));

  const sweptGeo = useMemo(() => {
    const poly = bus.sweptPath.polygon;
    if (poly.length < 3) return null;
    const shape = new THREE.Shape();
    shape.moveTo(poly[0][0], -poly[0][2]);
    for (let i = 1; i < poly.length; i++) shape.lineTo(poly[i][0], -poly[i][2]);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, [bus.sweptPath]);

  useEffect(() => () => sweptGeo?.dispose(), [sweptGeo]);

  return (
    <group>
      <group position={[bus.pos[0], 0, bus.pos[2]]} rotation={[0, bus.heading, 0]}>
        {/* Body shell + roof cap */}
        <mesh position={[0, 1.72, 0]} castShadow receiveShadow>
          <boxGeometry args={[bus.width, 2.9, bus.length]} />
          <meshStandardMaterial
            color={critical ? '#7F1D1D' : '#334155'}
            metalness={0.45}
            roughness={0.4}
          />
        </mesh>
        <mesh position={[0, 3.2, -0.4]} castShadow>
          <boxGeometry args={[bus.width - 0.2, 0.22, bus.length - 1.6]} />
          <meshStandardMaterial color="#1E293B" metalness={0.5} roughness={0.5} />
        </mesh>
        {/* Side glazing band */}
        <mesh position={[0, 2.35, -0.3]}>
          <boxGeometry args={[bus.width + 0.04, 0.72, bus.length - 1.7]} />
          <meshStandardMaterial color="#64748B" transparent opacity={0.5} roughness={0.18} />
        </mesh>
        {/* Windshield + destination board */}
        <mesh position={[0, 2.4, bus.length / 2 + 0.02]}>
          <boxGeometry args={[bus.width - 0.4, 1.1, 0.1]} />
          <meshStandardMaterial color="#94A3B8" metalness={0.7} roughness={0.2} />
        </mesh>
        <mesh position={[0, 3.12, bus.length / 2 - 0.05]}>
          <boxGeometry args={[1.9, 0.36, 0.1]} />
          <meshStandardMaterial color="#0F172A" emissive="#F59E0B" emissiveIntensity={0.55} />
        </mesh>
        {/* Front axle steering indicator (mirrors the Ackermann steer angle) */}
        <group position={[0, 0.5, bus.length / 2 - 1.4]} rotation={[0, steer, 0]}>
          <mesh>
            <boxGeometry args={[bus.width + 0.14, 0.16, 0.3]} />
            <meshStandardMaterial color={COL.amber} emissive={COL.amber} emissiveIntensity={0.5} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * (bus.width / 2 - 0.05), -0.16, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.46, 0.46, 0.26, 14]} />
              <meshStandardMaterial color="#0B1220" roughness={0.85} />
            </mesh>
          ))}
        </group>
        {/* Rear axle bogie */}
        {[-1, 1].map((s) =>
          [-1.1, 0.1].map((dz) => (
            <mesh
              key={`r${s}${dz}`}
              position={[s * (bus.width / 2 - 0.05), 0.46, -bus.length / 2 + 2.1 + dz]}
              rotation={[0, 0, Math.PI / 2]}
              castShadow
            >
              <cylinderGeometry args={[0.46, 0.46, 0.26, 14]} />
              <meshStandardMaterial color="#0B1220" roughness={0.85} />
            </mesh>
          )),
        )}
        {/* Lamps */}
        {[-1, 1].map((s) => (
          <mesh key={`h${s}`} position={[s * 0.85, 1.0, bus.length / 2 + 0.03]}>
            <boxGeometry args={[0.42, 0.2, 0.06]} />
            <meshStandardMaterial color="#FEF3C7" emissive="#FDE68A" emissiveIntensity={1.2} />
          </mesh>
        ))}
        {!compact && (
          <Html position={[0, 3.9, 0]} center distanceFactor={30}>
            <div className="whitespace-nowrap rounded border border-amber-400/50 bg-slate-950/90 px-2 py-0.5 font-mono text-[10px] text-amber-300">
              {bus.label} · R {bus.sweptPath.turnRadius} m
            </div>
          </Html>
        )}
      </group>

      {/* Translucent amber Ackermann swept-path volume */}
      {sweptGeo && (
        <mesh geometry={sweptGeo} position={[0, 0.045, 0]}>
          <meshBasicMaterial
            color={critical ? COL.coral : COL.amber}
            transparent
            opacity={0.25}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
      {bus.sweptPath.outerEdge.length > 1 && (
        <Line
          points={bus.sweptPath.outerEdge}
          color={COL.amber}
          lineWidth={2}
          dashed
          dashSize={0.7}
          gapSize={0.4}
        />
      )}
      {bus.sweptPath.innerEdge.length > 1 && (
        <Line
          points={bus.sweptPath.innerEdge}
          color={critical ? COL.coral : '#FBBF24'}
          lineWidth={2.6}
        />
      )}
      {!compact && (
        <Html
          position={[
            bus.sweptPath.innerEdge[Math.floor(bus.sweptPath.innerEdge.length / 2)]?.[0] ?? 0,
            0.6,
            bus.sweptPath.innerEdge[Math.floor(bus.sweptPath.innerEdge.length / 2)]?.[2] ?? 0,
          ]}
          center
          distanceFactor={30}
        >
          <div className="whitespace-nowrap rounded border border-amber-400/40 bg-amber-950/85 px-1.5 py-0.5 font-mono text-[9px] text-amber-200">
            OFF-TRACK {bus.sweptPath.offTracking} m
          </div>
        </Html>
      )}
    </group>
  );
}

function TwoWheeler({
  frame,
  critical,
  compact,
  showTrajectories,
}: {
  frame: FrameState;
  critical: boolean;
  compact: boolean;
  showTrajectories: boolean;
}) {
  const r = frame.rider;
  return (
    <group>
      <group position={[r.pos[0], 0, r.pos[2]]} rotation={[0, r.heading, 0]}>
        {[-0.62, 0.62].map((dz) => (
          <mesh key={dz} position={[0, 0.33, dz]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.33, 0.33, 0.1, 16]} />
            <meshStandardMaterial color="#0B1220" roughness={0.85} />
          </mesh>
        ))}
        <mesh position={[0, 0.62, 0]} castShadow>
          <boxGeometry args={[0.44, 0.4, 1.5]} />
          <meshStandardMaterial
            color={critical ? COL.coral : COL.cyan}
            metalness={0.4}
            roughness={0.35}
          />
        </mesh>
        <mesh position={[0, 0.86, -0.34]} castShadow>
          <boxGeometry args={[0.4, 0.26, 0.7]} />
          <meshStandardMaterial color="#0F172A" roughness={0.6} />
        </mesh>
        <mesh position={[0, 1.0, 0.55]}>
          <boxGeometry args={[0.6, 0.07, 0.07]} />
          <meshStandardMaterial color="#94A3B8" metalness={0.7} roughness={0.3} />
        </mesh>
        {/* Rider: torso + helmet */}
        <mesh position={[0, 1.24, -0.1]} castShadow>
          <capsuleGeometry args={[0.24, 0.5, 6, 14]} />
          <meshStandardMaterial color="#E2E8F0" roughness={0.55} />
        </mesh>
        <mesh position={[0, 1.72, -0.05]} castShadow>
          <sphereGeometry args={[0.25, 18, 14]} />
          <meshStandardMaterial color={critical ? COL.coral : '#F8FAFC'} roughness={0.3} />
        </mesh>
        <mesh position={[0, 1.7, 0.16]}>
          <boxGeometry args={[0.34, 0.16, 0.1]} />
          <meshStandardMaterial color="#0F172A" emissive={COL.cyan} emissiveIntensity={0.5} />
        </mesh>
        {!compact && (
          <Html position={[0, 2.35, 0]} center distanceFactor={30}>
            <div
              className={`whitespace-nowrap rounded border bg-slate-950/90 px-2 py-0.5 font-mono text-[10px] ${
                critical ? 'border-rose-500/70 text-rose-300' : 'border-cyan-400/50 text-cyan-200'
              }`}
            >
              {r.id} · {r.speedKmh} KM/H
            </div>
          </Html>
        )}
      </group>

      {showTrajectories &&
        r.branches.map((b) => (
          <Line
            key={b.id}
            points={b.points}
            color={b.critical ? COL.coral : b.mode === 'decelerate' ? COL.cyan : '#38BDF8'}
            lineWidth={b.critical ? 3 : 1.7}
            dashed={b.mode !== 'nominal'}
            dashSize={0.5}
            gapSize={0.28}
          />
        ))}
    </group>
  );
}

function PedestrianMesh({ frame, compact }: { frame: FrameState; compact: boolean }) {
  const p = frame.pedestrian;
  return (
    <group>
      <group position={[p.pos[0], 0, p.pos[2]]} rotation={[0, p.heading, 0]}>
        <mesh position={[0, 0.86, 0]} castShadow>
          <capsuleGeometry args={[0.22, 0.9, 6, 14]} />
          <meshStandardMaterial color="#38BDF8" roughness={0.5} />
        </mesh>
        <mesh position={[0, 1.52, 0]} castShadow>
          <sphereGeometry args={[0.2, 16, 12]} />
          <meshStandardMaterial color="#FDE68A" roughness={0.5} />
        </mesh>
        {!compact && (
          <Html position={[0, 2.1, 0]} center distanceFactor={30}>
            <div className="whitespace-nowrap rounded border border-sky-400/40 bg-slate-950/90 px-2 py-0.5 font-mono text-[10px] text-sky-200">
              {p.id} · PED {p.speed.toFixed(1)} M/S
            </div>
          </Html>
        )}
      </group>
      {!compact &&
        p.branches.map((b) => (
          <Line
            key={b.id}
            points={b.points}
            color="#818CF8"
            lineWidth={1.6}
            dashed
            dashSize={0.45}
            gapSize={0.3}
          />
        ))}
    </group>
  );
}

function AutoRickshaw({ frame, compact }: { frame: FrameState; compact: boolean }) {
  const a = frame.auto;
  return (
    <group position={[a.pos[0], 0, a.pos[2]]} rotation={[0, a.heading, 0]}>
      <mesh position={[0, 0.86, -0.35]} castShadow>
        <boxGeometry args={[1.42, 1.4, 1.7]} />
        <meshStandardMaterial color="#F59E0B" roughness={0.45} metalness={0.25} />
      </mesh>
      <mesh position={[0, 1.4, -0.5]} castShadow>
        <boxGeometry args={[1.5, 0.6, 1.5]} />
        <meshStandardMaterial color="#0F766E" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.78, 0.75]}>
        <boxGeometry args={[1.0, 1.0, 0.7]} />
        <meshStandardMaterial color="#0F766E" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.3, 1.1]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.28, 0.28, 0.1, 14]} />
        <meshStandardMaterial color="#0B1220" roughness={0.85} />
      </mesh>
      {[-0.6, 0.6].map((x) => (
        <mesh key={x} position={[x, 0.3, -0.85]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.3, 0.3, 0.12, 14]} />
          <meshStandardMaterial color="#0B1220" roughness={0.85} />
        </mesh>
      ))}
      {!compact && (
        <Html position={[0, 2.3, 0]} center distanceFactor={30}>
          <div className="whitespace-nowrap rounded border border-amber-400/40 bg-slate-950/90 px-2 py-0.5 font-mono text-[10px] text-amber-200">
            {a.id} · YIELD {Math.round(a.yieldFactor * 100)}%
          </div>
        </Html>
      )}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Occlusion wedge, conflict ring, counterfactual ghost                */
/* ------------------------------------------------------------------ */

function OcclusionLayer({
  frame,
  visible,
  compact,
}: {
  frame: FrameState;
  visible: boolean;
  compact: boolean;
}) {
  const wedge = frame.occlusion;
  const geo = useMemo(() => {
    const poly = wedge.wedgePolygon;
    if (poly.length < 3) return null;
    const shape = new THREE.Shape();
    shape.moveTo(poly[0][0], -poly[0][2]);
    for (let i = 1; i < poly.length; i++) shape.lineTo(poly[i][0], -poly[i][2]);
    shape.closePath();
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    return g;
  }, [wedge]);

  useEffect(() => () => geo?.dispose(), [geo]);

  if (!visible || !geo) return null;

  return (
    <group>
      <mesh geometry={geo} position={[0, 0.035, 0]}>
        <meshBasicMaterial
          color={COL.violet}
          transparent
          opacity={0.24}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <Line
        points={[...wedge.wedgePolygon, wedge.wedgePolygon[0]]}
        color={COL.violet}
        lineWidth={1.7}
      />
      {wedge.rays.map((ray, i) => (
        <Line key={`r${i}`} points={ray} color="#A5B4FC" lineWidth={1.1} dashed dashSize={0.8} gapSize={0.5} />
      ))}
      <mesh position={[wedge.phantomPos[0], 0.9, wedge.phantomPos[2]]}>
        <octahedronGeometry args={[0.4, 0]} />
        <meshStandardMaterial
          color="#C7D2FE"
          emissive={COL.violet}
          emissiveIntensity={0.9}
          wireframe
        />
      </mesh>
      {!compact && (
        <Html position={[wedge.phantomPos[0], 1.9, wedge.phantomPos[2]]} center distanceFactor={30}>
          <div className="whitespace-nowrap rounded border border-indigo-400/50 bg-indigo-950/90 px-2 py-0.5 font-mono text-[10px] text-indigo-200">
            SHADOW · ADVISORY {wedge.recommendedSpeedKmh} KM/H
          </div>
        </Html>
      )}
    </group>
  );
}

function ConflictRing({ frame, visible }: { frame: FrameState; visible: boolean }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ring.current) return;
    const pulse = 1 + Math.sin(state.clock.elapsedTime * 3.4) * 0.08;
    ring.current.scale.setScalar(pulse);
  });
  if (!visible) return null;
  const c = frame.conflict.conflictPoint;
  const critical = frame.telemetry.critical;
  return (
    <group position={[c[0], 0.06, c[2]]}>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.15, 1.4, 48]} />
        <meshBasicMaterial
          color={critical ? COL.coral : COL.cyan}
          transparent
          opacity={0.85}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh position={[0, 0.5, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 1, 6]} />
        <meshBasicMaterial color={critical ? COL.coral : COL.cyan} />
      </mesh>
      <Html position={[0, 1.5, 0]} center distanceFactor={30}>
        <div
          className={`whitespace-nowrap rounded border bg-slate-950/92 px-2 py-0.5 font-mono text-[10px] tnum ${
            critical ? 'border-rose-500/70 text-rose-300' : 'border-cyan-400/50 text-cyan-200'
          }`}
        >
          CONFLICT · PET {frame.telemetry.minPet.toFixed(2)}s
        </div>
      </Html>
    </group>
  );
}

function CounterfactualGhost({
  frame,
  visible,
  compact,
}: {
  frame: FrameState;
  visible: boolean;
  compact: boolean;
}) {
  const cf = frame.counterfactual;
  const markers = useMemo(() => cf.path.filter((_, i) => i % 3 === 0), [cf]);
  if (!visible || cf.path.length < 2) return null;

  return (
    <group>
      <Line points={cf.path} color={COL.cyan} lineWidth={3.4} />
      {markers.map((p, i) => (
        <mesh key={i} position={[p[0], 0.42, p[2]]}>
          <sphereGeometry args={[0.2, 12, 10]} />
          <meshStandardMaterial
            color={COL.cyan}
            emissive={COL.cyan}
            emissiveIntensity={0.75}
            transparent
            opacity={0.85}
          />
        </mesh>
      ))}
      <mesh position={[cf.stopPoint[0], 0.06, cf.stopPoint[2]]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.5, 0.68, 32]} />
        <meshBasicMaterial color={COL.cyan} transparent opacity={0.9} side={THREE.DoubleSide} />
      </mesh>
      {!compact && (
        <Html position={[cf.stopPoint[0], 1.4, cf.stopPoint[2]]} center distanceFactor={30}>
          <div className="whitespace-nowrap rounded border border-cyan-400 bg-cyan-950/95 px-2 py-0.5 font-mono text-[10px] text-cyan-100">
            CF −2.2 m/s² · PET {cf.pet.toFixed(2)}s
          </div>
        </Html>
      )}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Stage                                                               */
/* ------------------------------------------------------------------ */

function SceneContents({
  frame,
  cameraPreset,
  layers,
  counterfactualActive,
  glareFilter,
  compact,
  controlsRef,
}: StageProps) {
  const anchor = useMemo<Vec3>(
    () => [frame.conflict.conflictPoint[0] * 0.35, 1.0, 14],
    [frame.conflict.conflictPoint],
  );
  const critical = frame.telemetry.critical;

  return (
    <>
      <color attach="background" args={[glareFilter ? '#090D16' : '#06090F']} />
      <fog attach="fog" args={[glareFilter ? '#090D16' : '#06090F', 46, 135]} />
      <ambientLight intensity={glareFilter ? 0.45 : 0.7} />
      <directionalLight
        position={[16, 26, 8]}
        intensity={glareFilter ? 1.0 : 1.35}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={1}
        shadow-camera-far={90}
        shadow-camera-left={-40}
        shadow-camera-right={40}
        shadow-camera-top={40}
        shadow-camera-bottom={-40}
      />
      <hemisphereLight args={['#1E293B', '#04060A', 0.35]} />

      <CameraRig preset={cameraPreset} anchor={anchor} controlsRef={controlsRef} />
      {compact && <OverviewCameraSweep controlsRef={controlsRef} />}
      <OrbitControls
        ref={controlsRef as never}
        makeDefault
        target={PRESETS[cameraPreset].target(anchor)}
        enableDamping
      />

      <RoadEnvironment glare={glareFilter} showGrid={layers.labels} />
      <AmbientParticles />
      <EgoVehicle compact={compact} glare={glareFilter} />
      <HeavyBus frame={frame} critical={critical} compact={compact} />
      <TwoWheeler
        frame={frame}
        critical={critical}
        compact={compact}
        showTrajectories={layers.trajectories}
      />
      <PedestrianMesh frame={frame} compact={compact} />
      <AutoRickshaw frame={frame} compact={compact} />
      <OcclusionLayer frame={frame} visible={layers.occlusion} compact={compact} />
      <ConflictRing frame={frame} visible={layers.labels} />
      <CounterfactualGhost
        frame={frame}
        visible={counterfactualActive}
        compact={compact}
      />
    </>
  );
}

/** Slow deterministic camera drift for the overview's live spatial vignette. */
function OverviewCameraSweep({ controlsRef }: { controlsRef: React.MutableRefObject<ControlsLike> }) {
  const { camera } = useThree();
  const elapsed = useRef(0);
  useFrame((_, dt) => {
    elapsed.current += Math.min(dt, 0.05);
    const t = elapsed.current;
    camera.position.set(14 + Math.sin(t * 0.16) * 2.8, 10.5 + Math.sin(t * 0.11) * 0.7, 2 + Math.cos(t * 0.16) * 2.8);
    const controls = controlsRef.current;
    if (controls) {
      controls.target.set(-0.4 + Math.sin(t * 0.1) * 0.65, 1.1, 17 + Math.cos(t * 0.12) * 0.8);
      controls.update();
    }
  });
  return null;
}

/** Small, repeatable amber/teal motes drift across the corridor. */
function AmbientParticles() {
  const points = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const values = new Float32Array(84 * 3);
    for (let i = 0; i < 84; i++) {
      values[i * 3] = (((i * 37) % 101) / 100 - 0.5) * 38;
      values[i * 3 + 1] = 0.35 + ((i * 19) % 47) / 15;
      values[i * 3 + 2] = (((i * 61) % 113) / 112 - 0.5) * 92;
    }
    return values;
  }, []);
  useFrame((_, dt) => {
    if (!points.current) return;
    points.current.rotation.y += dt * 0.006;
    points.current.position.y = Math.sin(performance.now() * 0.00022) * 0.08;
  });
  return <points ref={points} frustumCulled={false}>
    <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
    <pointsMaterial color="#6dd7bd" size={0.105} transparent opacity={0.52} sizeAttenuation depthWrite={false} />
  </points>;
}

export function Scene3D(props: StageProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.8]}
      camera={{ position: [13, 11, 2], fov: 46, near: 0.1, far: 220 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <SceneContents {...props} />
    </Canvas>
  );
}
