import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DashboardPage } from '@/pages/DashboardPage';
import { LandingPage } from '@/pages/LandingPage';
import { WaveformViewer } from '@/components/waveform/WaveformViewer';
import { parseVcdClient } from '@/engines/waveform/vcdParser';
import { FsmVisualizerPage } from '@/pages/FsmVisualizerPage';

vi.mock('@/services/api', () => ({
  api: {
    health: vi.fn().mockResolvedValue({
      status: 'ok',
      environment: 'development',
      localDevMode: true,
      simulatorAvailable: true,
      simulatorMode: 'wsl',
      simulatorVersion: 'Icarus Verilog 12.0',
    }),
    me: vi.fn().mockResolvedValue({
      user: {
        id: 'u1',
        email: 'local@verilogtutor.dev',
        username: 'local_engineer',
        isLocalDev: true,
        createdAt: '2026-12-19T00:00:00Z',
        profile: { displayName: 'Local Engineer', bio: '', institution: '', skillLevel: 'intermediate' },
        settings: {
          theme: 'verilogtutor-dark',
          editorFontSize: 14,
          autosaveEnabled: true,
          autosaveIntervalMs: 2000,
          tabSize: 2,
          verilogStandard: '2005',
          showMinimap: false,
          panelLayoutJson: '{}',
        },
      },
    }),
    createProject: vi.fn(),
    listProjects: vi.fn().mockResolvedValue({ projects: [] }),
    dashboard: vi.fn().mockResolvedValue({
      user: {
        id: 'u1',
        email: 'local@verilogtutor.dev',
        username: 'local_engineer',
        isLocalDev: true,
        createdAt: '2026-12-19T00:00:00Z',
        profile: { displayName: 'Local Engineer', bio: '', institution: '', skillLevel: 'intermediate' },
        settings: {
          theme: 'verilogtutor-dark',
          editorFontSize: 14,
          autosaveEnabled: true,
          autosaveIntervalMs: 2000,
          tabSize: 2,
          verilogStandard: '2005',
          showMinimap: false,
          panelLayoutJson: '{}',
        },
      },
      recentProjects: [],
      recentSimulations: [],
      learningProgress: { completedLessons: 2, totalLessons: 16 },
      challengeProgress: { passedChallenges: 1, totalChallenges: 12 },
      challengesPreview: [],
      recentActivity: [],
    }),
    getAccessStatus: vi.fn().mockResolvedValue(null),
  },
  getStoredToken: () => null,
  setStoredToken: () => {},
}));

describe('VIDORA UI Components & Pages', () => {
  it('renders LandingPage with tagline and primary actions', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'VIDORA', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Learn. Code. Design. Simulate. Visualize. Debug.')).toBeInTheDocument();
    expect(screen.getAllByText('Open Playground').length).toBeGreaterThan(0);
    expect(screen.getByText('Start Learning')).toBeInTheDocument();
    expect(screen.getByTestId('landing-3d-silicon-background')).toBeInTheDocument();
    expect(screen.queryByTestId('landing-3d-chip-stage')).not.toBeInTheDocument();
    expect(screen.queryByText(/counter4\.v \+ dump\.vcd/i)).not.toBeInTheDocument();
  });

  it('renders WaveformViewer with signals and radix controls', () => {
    const wf = parseVcdClient(`$timescale 1ns $end
$scope module tb $end
$var wire 1 ! clk $end
$var reg 4 " data [3:0] $end
$upscope $end
$enddefinitions $end
#0
0!
b0101 "
#10
1!
b1111 "
`);
    render(<WaveformViewer waveform={wf} />);
    expect(screen.getByText('clk')).toBeInTheDocument();
    expect(screen.getByText('data[3:0]')).toBeInTheDocument();
    expect(screen.getAllByText('0x5').length).toBeGreaterThanOrEqual(2);
  });

  it('renders FSM Visualizer and generates Verilog RTL', async () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FsmVisualizerPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/Interactive FSM Visualizer/i)).toBeInTheDocument();
    expect(await screen.findByText(/Generated Verilog RTL/i)).toBeInTheDocument();
    expect(await screen.findByText(/module fsm_101/i)).toBeInTheDocument();
    expect(await screen.findByText(/Local Engineer/i)).toBeInTheDocument();
  });

  it('renders DashboardPage with full-page 3D background and interactive 3D SoC package viewer', async () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('dashboard-3d-background')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-3d-chip-stage')).toBeInTheDocument();
    expect(screen.getByText(/Interactive 3D SoC Package/i)).toBeInTheDocument();
    const explodeBtn = screen.getByRole('button', { name: /Explode 3D/i });
    fireEvent.click(explodeBtn);
    expect(screen.getByRole('button', { name: /Compact Stack/i })).toBeInTheDocument();
    expect(await screen.findByText(/Welcome back, Local Engineer/i)).toBeInTheDocument();
  });
});
