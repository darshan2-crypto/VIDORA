import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

const LandingPage = lazy(() => import('@/pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const AuthPage = lazy(() => import('@/pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const DashboardPage = lazy(() => import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ProjectsPage = lazy(() => import('@/pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const PlaygroundPage = lazy(() => import('@/pages/PlaygroundPage').then((m) => ({ default: m.PlaygroundPage })));
const CircuitDesignerPage = lazy(() =>
  import('@/pages/CircuitDesignerPage').then((m) => ({ default: m.CircuitDesignerPage })),
);
const FsmVisualizerPage = lazy(() =>
  import('@/pages/FsmVisualizerPage').then((m) => ({ default: m.FsmVisualizerPage })),
);
const LearningHubPage = lazy(() => import('@/pages/LearningHubPage').then((m) => ({ default: m.LearningHubPage })));
const ChallengesPage = lazy(() => import('@/pages/ChallengesPage').then((m) => ({ default: m.ChallengesPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const RouteFallback: React.FC = () => (
  <div className="min-h-screen bg-[#0d1117] text-slate-300 flex items-center justify-center text-xs font-mono">
    Loading VIDORA studio...
  </div>
);

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/playground" element={<PlaygroundPage />} />
          <Route path="/playground/:projectId" element={<PlaygroundPage />} />
          <Route path="/circuit" element={<CircuitDesignerPage />} />
          <Route path="/circuit/:projectId" element={<CircuitDesignerPage />} />
          <Route path="/fsm" element={<FsmVisualizerPage />} />
          <Route path="/learn" element={<LearningHubPage />} />
          <Route path="/learn/:lessonId" element={<LearningHubPage />} />
          <Route path="/challenges" element={<ChallengesPage />} />
          <Route path="/challenges/:challengeId" element={<ChallengesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
};

export default App;
