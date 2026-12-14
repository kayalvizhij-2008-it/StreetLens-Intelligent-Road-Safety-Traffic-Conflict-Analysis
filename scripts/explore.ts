/**
 * Scenario tuning aid — prints a per-frame trace of the conflict solver.
 *
 *   npx tsx scripts/explore.ts junction_swept
 */

import { evaluateFrame, SCENARIO_ORDER } from '../src/engine/kinematics';
import type { ScenarioId } from '../src/types/telemetry';

const id = (process.argv[2] as ScenarioId) ?? undefined;
const ids: ScenarioId[] = id ? [id] : SCENARIO_ORDER;

for (const scenario of ids) {
  console.log(`\n=== ${scenario} ===`);
  console.log(
    't     det  tBus  tRider  PET   bus(x,z,v)          rider(x,z,v)         cross(x,z)      offTk',
  );
  for (let i = 0; i <= 40; i += 2) {
    const t = i * 0.25;
    const f = evaluateFrame(t, scenario);
    const c = f.conflict;
    const b = f.bus;
    const r = f.rider;
    console.log(
      [
        t.toFixed(2).padStart(5),
        c.detected ? ' Y ' : ' . ',
        c.tPrimary.toFixed(2).padStart(5),
        c.tSecondary.toFixed(2).padStart(6),
        f.telemetry.minPet.toFixed(2).padStart(5),
        `${b.pos[0].toFixed(1)},${b.pos[2].toFixed(1)},${b.speed.toFixed(1)}`.padEnd(20),
        `${r.pos[0].toFixed(1)},${r.pos[2].toFixed(1)},${r.speed.toFixed(1)}`.padEnd(20),
        `${c.conflictPoint[0].toFixed(1)},${c.conflictPoint[2].toFixed(1)}`.padEnd(15),
        b.sweptPath.offTracking.toFixed(2),
      ].join(' '),
    );
  }
}
