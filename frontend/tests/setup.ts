import '@testing-library/jest-dom/vitest';

// Polyfill ResizeObserver for jsdom (used by React Flow & WaveformViewer tests)
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
