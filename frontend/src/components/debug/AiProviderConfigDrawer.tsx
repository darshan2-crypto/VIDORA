import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, PlugZap, XCircle } from 'lucide-react';
import { api } from '@/services/api';
import { type AiProviderId, type LearningAiProviderId, useAiStore } from '@/stores/useAiStore';

interface AiProviderConfigDrawerProps {
  mode?: 'full' | 'learning';
}

const LEARNING_PROVIDER_META: Record<
  LearningAiProviderId,
  { label: string; models: string[]; keyPlaceholder: string }
> = {
  builtin: {
    label: 'Offline AI (Built-in)',
    models: [],
    keyPlaceholder: 'No API key required',
  },
  gemini: {
    label: 'Google Gemini',
    models: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-1.5-flash'],
    keyPlaceholder: 'Paste Gemini API key',
  },
  deepseek: {
    label: 'DeepSeek',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyPlaceholder: 'Paste DeepSeek API key',
  },
  openai: {
    label: 'ChatGPT (OpenAI)',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    keyPlaceholder: 'Paste OpenAI ChatGPT API key',
  },
};

export const AiProviderConfigDrawer: React.FC<AiProviderConfigDrawerProps> = ({ mode = 'full' }) => {
  const {
    provider,
    model,
    baseUrl,
    apiKey,
    learningProvider,
    learningModel,
    learningApiKey,
    statusInfo,
    statusLoaded,
    setProvider,
    setModel,
    setBaseUrl,
    setApiKey,
    setLearningProvider,
    setLearningModel,
    setLearningApiKey,
    fetchStatus,
  } = useAiStore();

  const [testing, setTesting] = useState(false);
  const [testBanner, setTestBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (!statusLoaded) {
      fetchStatus();
    }
  }, [statusLoaded, fetchStatus]);

  if (mode === 'learning') {
    const meta = LEARNING_PROVIDER_META[learningProvider];
    const handleLearningTest = async () => {
      setTesting(true);
      setTestBanner(null);
      try {
        const res = await api.testAiConnection({
          provider: learningProvider,
          model: learningModel.trim() || undefined,
          api_key: learningApiKey.trim() || undefined,
        });
        setTestBanner({ ok: res.ok, msg: res.message });
      } catch (err) {
        setTestBanner({ ok: false, msg: err instanceof Error ? err.message : 'AI connection test failed.' });
      } finally {
        setTesting(false);
      }
    };

    return (
      <div className="p-2.5 rounded border border-[#263042] bg-[#0b1019] space-y-2 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-slate-300 font-medium">
            <Cpu className="w-3.5 h-3.5 text-cyan-300" />
            <span>Learning Hub AI (Gemini, DeepSeek, ChatGPT &amp; Offline)</span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1">
          {(['builtin', 'gemini', 'deepseek', 'openai'] as const).map((pid) => (
            <button
              key={pid}
              type="button"
              onClick={() => {
                setLearningProvider(pid);
                setTestBanner(null);
              }}
              className={`px-2 py-1 rounded border text-[10px] font-medium truncate ${
                learningProvider === pid
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-[#263042] bg-[#111827] text-slate-300 hover:border-slate-500'
              }`}
            >
              {pid === 'builtin'
                ? 'Offline AI'
                : pid === 'gemini'
                  ? 'Gemini'
                  : pid === 'deepseek'
                    ? 'DeepSeek'
                    : 'ChatGPT'}
            </button>
          ))}
        </div>

        {learningProvider !== 'builtin' ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {meta.models.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLearningModel(m)}
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                    learningModel === m
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                      : 'border-[#263042] bg-[#111827] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                aria-label="Learning Hub AI Model"
                value={learningModel}
                onChange={(e) => setLearningModel(e.target.value)}
                placeholder={meta.models[0]}
                className="w-36 px-2 py-1 rounded bg-[#111827] border border-[#263042] font-mono text-slate-200"
              />
              <input
                type="password"
                aria-label="Learning Hub AI Key"
                value={learningApiKey}
                onChange={(e) => setLearningApiKey(e.target.value)}
                placeholder={meta.keyPlaceholder}
                className="flex-1 min-w-0 px-2 py-1 rounded bg-[#111827] border border-[#263042] font-mono text-slate-200"
              />
              <button
                type="button"
                disabled={testing}
                onClick={handleLearningTest}
                className="px-2 py-1 rounded border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
              >
                <PlugZap className="w-3 h-3" />
                {testing ? '...' : 'Test'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
            <span>Zero-key built-in Verilog/RTL Tutor, live compiler checker, math calculator &amp; truth-table generator.</span>
            <button
              type="button"
              disabled={testing}
              onClick={handleLearningTest}
              className="px-2 py-0.5 rounded border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 shrink-0"
            >
              Verify Offline
            </button>
          </div>
        )}

        {testBanner && (
          <div
            className={`px-2 py-1 rounded border flex items-center gap-1.5 ${
              testBanner.ok
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {testBanner.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
            <span>{testBanner.msg}</span>
          </div>
        )}
      </div>
    );
  }

  const handleTest = async () => {
    setTesting(true);
    setTestBanner(null);
    try {
      const res = await api.testAiConnection({
        provider,
        model: model.trim() || undefined,
        base_url: baseUrl.trim() || undefined,
        api_key: apiKey.trim() || undefined,
      });
      setTestBanner({ ok: res.ok, msg: res.message });
    } catch (err) {
      setTestBanner({ ok: false, msg: err instanceof Error ? err.message : 'AI connection test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const preset = statusInfo?.presets?.[provider];

  return (
    <div className="p-2.5 rounded border border-[#263042] bg-[#0b1019] space-y-2 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-slate-300 font-medium">
          <Cpu className="w-3.5 h-3.5 text-cyan-300" />
          <span>IDE &amp; Challenges AI Engine</span>
        </div>
        {statusInfo && (
          <span className="font-mono text-[10px] text-slate-400">
            {statusInfo.localOllamaAvailable
              ? `Ollama Active: ${statusInfo.recommendedOllamaModel || statusInfo.ollamaModels[0]}`
              : 'Live Compiler + Built-in RTL Engine Ready'}
          </span>
        )}
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-1.5">
        <select
          aria-label="AI Provider"
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value as AiProviderId);
            setTestBanner(null);
          }}
          className="px-2 py-1 rounded bg-[#111827] border border-[#263042] text-slate-200"
        >
          <option value="auto">Smart Auto AI (Ollama + Built-in Engine)</option>
          <option value="builtin">Built-in Offline RTL Engine Only</option>
          <option value="ollama">Local Ollama (Free Private LLM)</option>
          <option value="gemini">Google Gemini API</option>
          <option value="deepseek">DeepSeek API</option>
          <option value="openai">ChatGPT (OpenAI API)</option>
          <option value="groq">Groq Cloud (Llama 3.3)</option>
          <option value="openrouter">OpenRouter API</option>
          <option value="openai_compatible">Custom OpenAI-Compatible</option>
        </select>

        <input
          type="text"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder={preset?.defaultModel && preset.defaultModel !== 'auto' ? preset.defaultModel : 'Model name (optional)'}
          className="px-2 py-1 rounded bg-[#111827] border border-[#263042] font-mono text-slate-200"
        />

        <input
          type="text"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder={preset?.defaultBaseUrl || 'Optional Base URL'}
          className="px-2 py-1 rounded bg-[#111827] border border-[#263042] font-mono text-slate-200"
        />

        <div className="flex gap-1">
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={provider === 'ollama' || provider === 'auto' || provider === 'builtin' ? 'No API key needed' : 'Session API key'}
            className="flex-1 min-w-0 px-2 py-1 rounded bg-[#111827] border border-[#263042] font-mono text-slate-200"
          />
          <button
            type="button"
            disabled={testing}
            onClick={handleTest}
            className="px-2 py-1 rounded border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
          >
            <PlugZap className="w-3 h-3" />
            {testing ? '...' : 'Test'}
          </button>
        </div>
      </div>

      {statusInfo?.ollamaModels && statusInfo.ollamaModels.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[10px]">
          <span className="text-slate-400">Detected Ollama models:</span>
          {statusInfo.ollamaModels.slice(0, 4).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setProvider('ollama');
                setModel(m);
              }}
              className="px-1.5 py-0.5 rounded bg-[#161b22] border border-[#263042] text-cyan-300 hover:border-cyan-400 font-mono"
            >
              {m}
            </button>
          ))}
        </div>
      )}

      {testBanner && (
        <div
          className={`px-2 py-1 rounded border flex items-center gap-1.5 ${
            testBanner.ok
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {testBanner.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
          <span>{testBanner.msg}</span>
        </div>
      )}
    </div>
  );
};
