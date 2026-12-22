import { create } from 'zustand';
import { api } from '@/services/api';
import type { AiProviderStatus } from '@/types';

export type AiProviderId =
  | 'auto'
  | 'builtin'
  | 'ollama'
  | 'gemini'
  | 'groq'
  | 'openai'
  | 'openrouter'
  | 'deepseek'
  | 'openai_compatible';

export type LearningAiProviderId = 'builtin' | 'gemini' | 'deepseek' | 'openai';

const STORAGE_CFG_KEY = 'vt_ai_config_v2';
const STORAGE_KEYS_SESSION = 'vt_ai_keys_v2';

const DEFAULT_MODELS: Record<AiProviderId, string> = {
  auto: '',
  builtin: '',
  ollama: 'qwen2.5-coder:7b',
  gemini: 'gemini-2.0-flash',
  deepseek: 'deepseek-chat',
  openai: 'gpt-4o-mini',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
  openai_compatible: 'gpt-4o-mini',
};

const DEFAULT_BASES: Partial<Record<AiProviderId, string>> = {
  ollama: 'http://localhost:11434/v1',
  openai_compatible: 'http://localhost:1234/v1',
};

interface SavedConfig {
  provider: AiProviderId;
  model: string;
  baseUrl: string;
  learningProvider: LearningAiProviderId;
  learningModel: string;
}

function loadSavedConfig(): SavedConfig {
  const defaults: SavedConfig = {
    provider: 'auto',
    model: '',
    baseUrl: '',
    learningProvider: 'builtin',
    learningModel: '',
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_CFG_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      const lp = p.learningProvider;
      const validLp: LearningAiProviderId =
        lp === 'gemini' || lp === 'deepseek' || lp === 'openai' || lp === 'builtin' ? lp : 'builtin';
      return {
        provider: (p.provider as AiProviderId) || 'auto',
        model: String(p.model || ''),
        baseUrl: String(p.baseUrl || ''),
        learningProvider: validLp,
        learningModel: String(p.learningModel || ''),
      };
    }
  } catch {
    // ignore storage errors
  }
  return defaults;
}

function loadSessionKeys(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEYS_SESSION);
    const parsed = raw ? JSON.parse(raw) : {};
    return typeof parsed === 'object' && parsed ? parsed : {};
  } catch {
    return {};
  }
}

function persistConfig(cfg: SavedConfig) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_CFG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

function persistKeys(keys: Record<string, string>) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEYS_SESSION, JSON.stringify(keys));
  } catch {
    // ignore
  }
}

interface AiStoreState {
  provider: AiProviderId;
  model: string;
  baseUrl: string;
  learningProvider: LearningAiProviderId;
  learningModel: string;
  keysByProvider: Record<string, string>;
  apiKey: string;
  learningApiKey: string;
  statusInfo: AiProviderStatus | null;
  statusLoaded: boolean;
  setProvider: (p: AiProviderId) => void;
  setModel: (m: string) => void;
  setBaseUrl: (u: string) => void;
  setApiKey: (k: string) => void;
  setLearningProvider: (p: LearningAiProviderId) => void;
  setLearningModel: (m: string) => void;
  setLearningApiKey: (k: string) => void;
  fetchStatus: () => Promise<void>;
}

const initial = loadSavedConfig();
const initKeys = loadSessionKeys();

export const useAiStore = create<AiStoreState>((set, get) => ({
  provider: initial.provider,
  model: initial.model,
  baseUrl: initial.baseUrl,
  learningProvider: initial.learningProvider,
  learningModel: initial.learningModel,
  keysByProvider: initKeys,
  apiKey: initKeys[initial.provider] || '',
  learningApiKey: initKeys[initial.learningProvider] || '',
  statusInfo: null,
  statusLoaded: false,

  setProvider: (provider) => {
    const s = get();
    const nextModel =
      provider === 'ollama'
        ? s.statusInfo?.recommendedOllamaModel || DEFAULT_MODELS.ollama
        : DEFAULT_MODELS[provider] || '';
    const nextBase = DEFAULT_BASES[provider] || '';
    const cfg: SavedConfig = {
      provider,
      model: nextModel,
      baseUrl: nextBase,
      learningProvider: s.learningProvider,
      learningModel: s.learningModel,
    };
    persistConfig(cfg);
    set({
      provider,
      model: nextModel,
      baseUrl: nextBase,
      apiKey: s.keysByProvider[provider] || '',
    });
  },

  setModel: (model) => {
    const s = get();
    persistConfig({
      provider: s.provider,
      model,
      baseUrl: s.baseUrl,
      learningProvider: s.learningProvider,
      learningModel: s.learningModel,
    });
    set({ model });
  },

  setBaseUrl: (baseUrl) => {
    const s = get();
    persistConfig({
      provider: s.provider,
      model: s.model,
      baseUrl,
      learningProvider: s.learningProvider,
      learningModel: s.learningModel,
    });
    set({ baseUrl });
  },

  setApiKey: (key) => {
    const s = get();
    const nextKeys = { ...s.keysByProvider, [s.provider]: key };
    persistKeys(nextKeys);
    set({ keysByProvider: nextKeys, apiKey: key });
  },

  setLearningProvider: (learningProvider) => {
    const s = get();
    const nextModel = DEFAULT_MODELS[learningProvider] || '';
    persistConfig({
      provider: s.provider,
      model: s.model,
      baseUrl: s.baseUrl,
      learningProvider,
      learningModel: nextModel,
    });
    set({
      learningProvider,
      learningModel: nextModel,
      learningApiKey: s.keysByProvider[learningProvider] || '',
    });
  },

  setLearningModel: (learningModel) => {
    const s = get();
    persistConfig({
      provider: s.provider,
      model: s.model,
      baseUrl: s.baseUrl,
      learningProvider: s.learningProvider,
      learningModel,
    });
    set({ learningModel });
  },

  setLearningApiKey: (key) => {
    const s = get();
    const nextKeys = { ...s.keysByProvider, [s.learningProvider]: key };
    persistKeys(nextKeys);
    set({ keysByProvider: nextKeys, learningApiKey: key });
  },

  fetchStatus: async () => {
    try {
      const info = await api.getAiStatus();
      set({ statusInfo: info, statusLoaded: true });
    } catch {
      set({ statusLoaded: true });
    }
  },
}));
