import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Code2,
  Cpu,
  GitBranch,
  Layers,
  ShieldCheck,
  Terminal,
  Trophy,
  Wrench,
} from 'lucide-react';
import { RemoteAccessGate } from '@/components/common/RemoteAccessGate';
import { VidoraLogo } from '@/components/common/VidoraLogo';
import { SemiconductorSilicon3DBackground } from '@/components/landing/SemiconductorSilicon3DBackground';
import { Tilt3DCard } from '@/components/landing/Tilt3DCard';

export const LandingPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#050912] text-slate-100 flex flex-col relative overflow-x-hidden">
      <SemiconductorSilicon3DBackground />

      <div className="relative z-10 flex flex-col min-h-screen">
      {/* Public Navigation Bar */}
      <header className="border-b border-[#263042]/80 bg-[#0b1120]/85 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <VidoraLogo
              markSizeClass="w-8 h-8"
              wordmarkClassName="text-base"
              subtitle="VLSI Engineering Studio"
            />
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
            <a href="#features" className="hover:text-cyan-300 transition-colors">Features</a>
            <a href="#simulation" className="hover:text-cyan-300 transition-colors">Simulators</a>
            <a href="#learning" className="hover:text-cyan-300 transition-colors">Curriculum</a>
            <a href="#architecture" className="hover:text-cyan-300 transition-colors">Stack</a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              to="/auth"
              className="px-3 py-1.5 rounded border border-[#263042] text-xs font-medium text-slate-200 hover:border-cyan-500/40 hover:text-cyan-300"
            >
              Sign In
            </Link>
            <Link
              to="/playground"
              className="px-3.5 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
            >
              Open Playground
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section over Full-Page 3D Semiconductor Silicon Background */}
      <section className="border-b border-[#263042]/60 min-h-[72vh] flex items-center">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20 lg:py-28 w-full">
          <div className="max-w-2xl space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0b1120]/80 backdrop-blur-sm border border-cyan-500/35 text-xs font-mono text-cyan-300 shadow-lg shadow-cyan-950/20">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              3D Semiconductor Silicon Studio + Icarus Verilog 12 + Common VCD Viewer
            </div>

            <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-slate-50 leading-tight drop-shadow-[0_4px_24px_rgba(34,211,238,0.28)]">
              VIDORA
            </h1>
            <p className="text-base sm:text-xl font-mono text-cyan-300">
              Learn. Code. Design. Simulate. Visualize. Debug.
            </p>
            <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-xl bg-[#050912]/45 backdrop-blur-sm rounded-lg p-2.5 -mx-2.5">
              One integrated browser-based VLSI workbench combining a Monaco RTL code IDE, isolated Icarus Verilog &amp; VVP execution, an interactive digital circuit designer, an FSM visualizer, a shared VCD waveform viewer, and 16 structured HDL lessons with automated testbench challenges.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/playground"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400 shadow-lg shadow-cyan-500/25"
              >
                <Code2 className="w-4 h-4" />
                Open Playground
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/learn"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-[#111827]/85 backdrop-blur-sm border border-[#263042] text-slate-100 text-sm font-medium hover:border-cyan-500/50"
              >
                <BookOpen className="w-4 h-4 text-cyan-300" />
                Start Learning
              </Link>
              <a
                href="#features"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-[#263042] bg-[#0b1120]/70 backdrop-blur-sm text-slate-200 text-sm font-medium hover:text-white"
              >
                Explore Features
              </a>
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-[#263042] bg-[#0b1120]/70 backdrop-blur-sm text-slate-200 text-sm font-medium hover:border-emerald-500/40 hover:text-emerald-300"
              >
                Dashboard
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Main Feature Presentation */}
      <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="mb-10">
          <h2 className="text-2xl font-bold text-slate-100">Complete Digital Design Workflow</h2>
          <p className="text-sm text-slate-400 mt-1">
            Every workspace connects seamlessly through real compilation, evaluation, and persistent project storage.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: Code2,
              title: 'Monaco RTL Playground',
              desc: 'Multi-file VS Code-style Verilog/SystemVerilog IDE with syntax highlighting, snippets, folding, autosave, and 8 built-in templates.',
              to: '/playground',
            },
            {
              icon: Terminal,
              title: 'Sandboxed Icarus Verilog Engine',
              desc: 'Compiles multi-module RTL and testbenches with iverilog & vvp inside resource-limited isolated workers with VCD extraction.',
              to: '/playground',
            },
            {
              icon: Cpu,
              title: 'Visual Circuit Designer',
              desc: 'Interactive React Flow logic canvas with gates, DFFs, 4-bit registers, MUX/Decoder/Encoder, truth tables, and Verilog export.',
              to: '/circuit',
            },
            {
              icon: Activity,
              title: 'Common Waveform Viewer',
              desc: 'Unified interactive signal viewer for both HDL VCD files and Visual Circuit traces, with bus expansion, radices, cursor, and CSV/JSON/VCD export.',
              to: '/playground',
            },
            {
              icon: GitBranch,
              title: 'FSM State Visualizer',
              desc: 'Design Moore and Mealy state graphs visually, step input streams cycle-by-cycle, inspect state tables, and generate clean RTL.',
              to: '/fsm',
            },
            {
              icon: Wrench,
              title: 'RTL Debug Assistant',
              desc: 'Translates Icarus Verilog compiler errors, wire/reg mismatches, port mismatches, and blocking-vs-nonblocking hazards into clear explanations.',
              to: '/playground',
            },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <Tilt3DCard key={f.title}>
                <Link
                  to={f.to}
                  className="h-full p-5 rounded-lg border border-[#263042] bg-[#111827]/90 hover:border-cyan-500/50 transition-colors flex flex-col gap-2.5 shadow-lg shadow-black/25"
                >
                  <div className="w-9 h-9 rounded bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-300">
                    <Icon className="w-4 h-4" />
                  </div>
                  <h3 className="font-semibold text-slate-100 text-sm">{f.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{f.desc}</p>
                </Link>
              </Tilt3DCard>
            );
          })}
        </div>
      </section>

      {/* Dual Engine Architecture Section */}
      <section id="simulation" className="border-y border-[#263042]/80 bg-[#0b1120]/70 backdrop-blur-sm py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid md:grid-cols-2 gap-8 items-start">
          <Tilt3DCard>
            <div className="p-6 rounded-lg border border-[#263042] bg-[#0d1117]/90 shadow-xl">
              <div className="flex items-center gap-2 text-cyan-300 font-mono text-xs mb-2">
                <Terminal className="w-4 h-4" /> ENGINE A: HDL SIMULATION
              </div>
              <h3 className="text-lg font-semibold mb-2">Real Icarus Verilog + VVP Execution</h3>
              <p className="text-xs text-slate-400 leading-relaxed mb-4">
                Your RTL source files and testbenches are compiled via <code className="text-slate-200">iverilog</code> and simulated in <code className="text-slate-200">vvp</code> inside isolated temporary workspaces with non-root permissions, timeouts, memory limits, and disabled network access.
              </p>
              <ul className="space-y-1.5 text-xs text-slate-300 font-mono">
                <li>• IEEE 1364-2005 (-g2005) &amp; SystemVerilog subset (-g2012)</li>
                <li>• Multi-module elaboration &amp; VCD waveform capture</li>
                <li>• Real compilation error &amp; runtime timeout reporting</li>
              </ul>
            </div>
          </Tilt3DCard>

          <Tilt3DCard>
            <div className="p-6 rounded-lg border border-[#263042] bg-[#0d1117]/90 shadow-xl">
              <div className="flex items-center gap-2 text-amber-300 font-mono text-xs mb-2">
                <Cpu className="w-4 h-4" /> ENGINE B: VISUAL LOGIC SIMULATOR
              </div>
              <h3 className="text-lg font-semibold mb-2">Graph-Based 4-State Gate &amp; Sequential Evaluator</h3>
              <p className="text-xs text-slate-400 leading-relaxed mb-4">
                Independent visual circuit evaluator supporting 0/1/X/Z signal propagation, combinational cycle detection, multiple-driver validation, edge-triggered DFF/Register ticks, automatic truth tables, and structural Verilog export.
              </p>
              <ul className="space-y-1.5 text-xs text-slate-300 font-mono">
                <li>• Distinguishes visual gate evaluation from full HDL simulation</li>
                <li>• Streams signal events into the same Common Waveform Viewer</li>
                <li>• Export circuits directly into the RTL Playground</li>
              </ul>
            </div>
          </Tilt3DCard>
        </div>
      </section>

      {/* Learning & Challenges */}
      <section id="learning" className="max-w-7xl mx-auto px-4 sm:px-6 py-14 grid md:grid-cols-2 gap-6">
        <Tilt3DCard>
          <div className="h-full p-6 rounded-lg border border-[#263042] bg-[#111827]/90 flex flex-col justify-between shadow-xl">
            <div>
              <div className="flex items-center gap-2 text-emerald-300 text-xs font-mono mb-2">
                <BookOpen className="w-4 h-4" /> 16 STRUCTURED MODULES
              </div>
              <h3 className="text-xl font-bold mb-2">Interactive Verilog Curriculum</h3>
              <p className="text-xs text-slate-400 leading-relaxed mb-4">
                Progress from binary logic and HDL concurrency through combinational &amp; sequential RTL, FSMs, memories, synchronous FIFOs, self-checking testbenches, and SystemVerilog fundamentals—each with runnable examples and concept checks.
              </p>
            </div>
            <Link to="/learn" className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:underline">
              Browse all 16 lessons <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </Tilt3DCard>

        <Tilt3DCard>
          <div className="h-full p-6 rounded-lg border border-[#263042] bg-[#111827]/90 flex flex-col justify-between shadow-xl">
            <div>
              <div className="flex items-center gap-2 text-amber-300 text-xs font-mono mb-2">
                <Trophy className="w-4 h-4" /> 12 VERIFIED CHALLENGES
              </div>
              <h3 className="text-xl font-bold mb-2">Automated Server-Side Testbench Grader</h3>
              <p className="text-xs text-slate-400 leading-relaxed mb-4">
                Solve gates, adders, muxes, decoders, counters, shift registers, sequence detectors, FSMs, and synchronous FIFOs. Submissions compile and run against hidden server-side testbenches—scoring reflects real test-case pass/fail results.
              </p>
            </div>
            <Link to="/challenges" className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:underline">
              Start coding challenges <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </Tilt3DCard>
      </section>

      {/* Technology & Getting Started */}
      <section id="architecture" className="border-t border-[#263042]/80 bg-[#111827]/60 backdrop-blur-sm py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <Layers className="w-4 h-4 text-cyan-300" /> OPEN-SOURCE ARCHITECTURE
            </div>
            <h3 className="text-lg font-semibold">React + TypeScript + Monaco + React Flow + FastAPI + Icarus Verilog + PostgreSQL/SQLite</h3>
            <p className="text-xs text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Runs locally with zero paid cloud keys required, or deploys via Docker Compose &amp; Supabase.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link to="/dashboard" className="px-4 py-2 rounded bg-[#161b22] border border-[#263042] text-xs font-medium hover:border-cyan-500/40">
              Go to Dashboard
            </Link>
            <Link to="/projects" className="px-4 py-2 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400">
              Create First Project
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#263042]/80 bg-[#070b14]/90 py-6 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>VIDORA — One Workspace. Every Step of Digital Design.</span>
          <span className="font-mono">Open-Source VLSI Learning &amp; Simulation IDE</span>
        </div>
      </footer>
      </div>
      <RemoteAccessGate />
    </div>
  );
};
