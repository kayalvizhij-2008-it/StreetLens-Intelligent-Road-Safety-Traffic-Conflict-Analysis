import { Activity, Camera, Compass, FileText, Microscope, Radar } from 'lucide-react';
import type { ViewId } from '../types/telemetry';

interface NavItem {
  id: ViewId;
  label: string;
  hint: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', hint: 'Problem → solution thesis' },
  { id: 'lab', label: 'Simulation', hint: 'Deterministic scenario explorer' },
  { id: 'video', label: 'Video Lab', hint: 'Run local computer vision' },
  { id: 'analysis', label: 'Analysis', hint: 'Tracks and image-space candidates' },
  { id: 'report', label: 'Report', hint: 'Export analysis summary' },
  { id: 'benchmarks', label: 'Research', hint: 'Metrics, datasets, literature' },
];

const ICONS = { overview: Compass, lab: Radar, video: Camera, analysis: Activity, report: FileText, benchmarks: Microscope };

interface NavbarProps {
  activeView: ViewId;
  onViewChange: (view: ViewId) => void;
}

/**
 * Sticky instrument header. The active view is marked by a cyan underline
 * indicator that slides between items — no page reload, pure client state.
 */
export function Navbar({ activeView, onViewChange }: NavbarProps) {
  return (
    <header className="sticky top-0 z-40 w-full border-b border-white/10 bg-[#080C14]/92 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/15">
            <Compass className="h-4 w-4 text-cyan-300" aria-hidden />
          </div>
          <div className="leading-tight">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-[15px] font-bold tracking-tight text-white">
                StreetLens
              </span>
              <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-[2px] font-mono text-[10px] text-amber-300">
                THEME 02 · VRU SAFETY
              </span>
            </div>
            <p className="hidden text-[11px] text-slate-400 xl:block">
              IIT Madras Road Safety Innovation Challenge &amp; Hackathon 2027 · Swept-Path &amp;
              Occlusion Intelligence
            </p>
          </div>
        </div>

        <nav aria-label="Primary views" className="flex items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            const Icon = ICONS[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onViewChange(item.id)}
                title={item.hint}
                aria-current={active ? 'page' : undefined}
                className={`focus-ring relative inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[11px] font-medium transition-colors sm:px-3 sm:text-xs ${
                  active ? 'text-cyan-200' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 sm:hidden" aria-hidden />
                <span>{item.label}</span>
                <span
                  className={`absolute inset-x-2 -bottom-[11px] h-[2px] rounded-full transition-all duration-300 ${
                    active ? 'bg-cyan-400 opacity-100' : 'bg-cyan-400 opacity-0'
                  }`}
                />
              </button>
            );
          })}
          <span aria-hidden className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
          <span className="hidden items-center gap-1.5 rounded-md border border-emerald-300/25 bg-emerald-950/30 px-2.5 py-1.5 font-mono text-[10px] text-emerald-100 sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" aria-hidden />
            LOCAL CV · SIMULATION SEPARATE
          </span>
        </nav>
      </div>
    </header>
  );
}
