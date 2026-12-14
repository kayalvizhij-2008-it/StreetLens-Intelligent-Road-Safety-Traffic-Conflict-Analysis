/**
 * Deterministic verification harness for the StreetLens kinematics engine.
 *
 *   npm run check:kinematics
 *
 * Asserts that (a) repeated evaluation is bit-identical, (b) no NaN reaches the
 * UI, (c) the counterfactual advisory restores PET ≥ 1.80 s at the worst frame,
 * and prints the PET timeline used to tune the scenario scripts.
 */

import { evaluateFrame, SCENARIO_ORDER, PET_THRESHOLD, SAFE_PET_TARGET } from '../src/engine/kinematics';
import type { ScenarioId } from '../src/types/telemetry';

let failures = 0;

function assert(condition: boolean, message: string): void {
  if (!condition) {
    failures += 1;
    console.error(`  ✗ ${message}`);
  }
}

const SAMPLES = 41; // t = 0.0 … 10.0 in 0.25 s steps

for (const id of SCENARIO_ORDER) {
  console.log(`\n${id}`);

  const frames = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = (i / (SAMPLES - 1)) * 10;
    frames.push(evaluateFrame(t, id as ScenarioId));
  }

  // Determinism: a second full pass must be identical.
  const again = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = (i / (SAMPLES - 1)) * 10;
    again.push(evaluateFrame(t, id as ScenarioId));
  }
  const first = JSON.stringify(frames);
  const second = JSON.stringify(again);
  assert(first === second, 'frame evaluation is not deterministic');

  let minPet = Number.POSITIVE_INFINITY;
  let minPetFrame = frames[0];
  let maxGain = 0;
  let detectedFrames = 0;

  for (const f of frames) {
    const values = [
      f.telemetry.minPet,
      f.telemetry.leadTimeGain,
      f.telemetry.drac,
      f.telemetry.separation,
      f.conflict.conflictPoint[0],
      f.conflict.conflictPoint[2],
      f.counterfactual.pet,
      f.counterfactual.gain,
      ...f.bus.sweptPath.polygon.flat(),
      ...f.occlusion.wedgePolygon.flat(),
      ...f.rider.branches.flatMap((b) => b.points.flat()),
    ];
    assert(
      values.every((v) => Number.isFinite(v)),
      `non-finite telemetry at t=${f.simTime.toFixed(2)}`,
    );

    if (!f.conflict.detected) continue;
    detectedFrames += 1;
    if (f.telemetry.minPet < minPet) {
      minPet = f.telemetry.minPet;
      minPetFrame = f;
    }
    maxGain = Math.max(maxGain, f.telemetry.leadTimeGain);
  }

  const cfPet = minPetFrame.counterfactual.pet;
  const restored = minPetFrame.counterfactual.restored;
  const riderSecond = minPetFrame.conflict.tSecondary > minPetFrame.conflict.tPrimary;

  assert(detectedFrames > 0, 'conflict never detected in the 10 s horizon');
  assert(riderSecond, 'the two-wheeler is not the second arrival — braking it would worsen PET');
  assert(minPet < PET_THRESHOLD, `baseline PET never crosses ${PET_THRESHOLD}s (min ${minPet.toFixed(2)})`);
  assert(restored && cfPet >= SAFE_PET_TARGET, `counterfactual did not restore PET ≥ ${SAFE_PET_TARGET}s (got ${cfPet.toFixed(2)})`);

  console.log(
    `  detected ${detectedFrames}/${SAMPLES} frames · min PET ${minPet.toFixed(2)} s @ t=${minPetFrame.simTime.toFixed(2)} s ` +
      `→ CF ${cfPet.toFixed(2)} s (gain +${minPetFrame.counterfactual.gain.toFixed(2)} s, ` +
      `stop ${minPetFrame.counterfactual.stopTime.toFixed(2)} s, ` +
      `short ${minPetFrame.counterfactual.shortOfConflict.toFixed(2)} m, ` +
      `arrivals ${minPetFrame.conflict.tPrimary.toFixed(2)} / ${minPetFrame.conflict.tSecondary.toFixed(2)} s)`,
  );
  console.log(
    `  separation ${minPetFrame.telemetry.separation.toFixed(2)} m · ` +
      `DRAC ${minPetFrame.telemetry.drac.toFixed(2)} m/s² · ` +
      `max lead gain +${maxGain.toFixed(2)} s · ` +
      `swept-path off-track ${minPetFrame.bus.sweptPath.offTracking.toFixed(2)} m ` +
      `(R=${minPetFrame.bus.sweptPath.turnRadius.toFixed(1)} m)`,
  );

  const timeline = frames
    .filter((_, i) => i % 4 === 0)
    .map((f) => `${f.simTime.toFixed(1)}:${f.conflict.detected ? f.telemetry.minPet.toFixed(2) : '  —  '}`)
    .join('  ');
  console.log(`  PET timeline  ${timeline}`);
}

console.log(failures === 0 ? '\n✓ all kinematics checks passed' : `\n✗ ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
declare const process: { exit: (code?: number) => never };

