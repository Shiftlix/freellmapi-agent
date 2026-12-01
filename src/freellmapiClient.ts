import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import OpenAI from 'openai';

export type ModelFamily =
  | 'google'
  | 'qwen'
  | 'anthropic'
  | 'openai'
  | 'deepseek'
  | 'meta'
  | 'mistral'
  | 'zhipu'
  | 'xai'
  | 'cohere'
  | 'fusion'
  | 'auto'
  | 'other';

export interface ModelOption {
  id: string;
  label: string;
  family: ModelFamily;
  category: 'strategy' | 'model';
  candidateIds: string[];
  availableCount?: number;
}

export interface UsageRecord {
  id: string;
  timestamp: string;
  requestedModel: string;
  resolvedModel: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
}

export interface BudgetPoolItem {
  id: string;
  platform: string;
  label: string;
  budgetTokens: number;
  usedTokens: number;
  remainingTokens: number | null;
  bestLabel?: string;
  executionStatus?: string;
  contextLength?: number;
  requests?: number;
  kind: 'documented' | 'credits' | 'unpublished' | 'usage' | 'model';
  lowBalance: boolean;
}

export interface PlatformUsageItem {
  platform: string;
  requests: number;
  tokens: number;
  modelCount?: number;
}

export interface ServerBudgetSnapshot {
  available: boolean;
  source: 'free-tier' | 'v1-catalog' | 'none';
  documentedMonthlyTokens: number;
  monthlyUsedTokens: number;
  monthlyRequests: number;
  connectedModelCount: number;
  providerCount: number;
  resetsAt: string | null;
  pools: BudgetPoolItem[];
  byPlatform: PlatformUsageItem[];
}

export interface TelemetrySummary {
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalUsedTokens: number;
  lastModel: string;
  lastDurationMs: number;
  history: UsageRecord[];
  byModel: Record<string, number>;
  serverBudget: ServerBudgetSnapshot;
}

const STRATEGY_PRESETS: Array<{ id: string; label: string; family: ModelFamily }> = [
  { id: 'auto', label: 'Auto (Global)', family: 'auto' },
  { id: 'auto:balanced', label: 'Balanced', family: 'auto' },
  { id: 'auto:smart', label: 'Smartest', family: 'auto' },
  { id: 'auto:fast', label: 'Fastest', family: 'auto' },
  { id: 'auto:reliable', label: 'Most Reliable', family: 'auto' },
  { id: 'fusion', label: 'Fusion', family: 'fusion' }
];

export function inferModelFamily(idOrName: string, platformHint = ''): ModelFamily {
  const s = `${idOrName} ${platformHint}`.toLowerCase();
  if (idOrName === 'fusion' || s.includes('fusion')) return 'fusion';
  if (idOrName === 'auto' || idOrName.startsWith('auto:')) return 'auto';
  if (s.includes('gemini') || s.includes('gemma') || s.includes('google')) return 'google';
  if (s.includes('qwen') || s.includes('qwq')) return 'qwen';
  if (s.includes('claude') || s.includes('anthropic') || s.includes('opus') || s.includes('sonnet') || s.includes('haiku')) {
    return 'anthropic';
  }
  if (s.includes('gpt') || s.includes('openai') || /\bo[134]-/.test(s)) return 'openai';
  if (s.includes('deepseek')) return 'deepseek';
  if (s.includes('llama') || s.includes('meta')) return 'meta';
  if (s.includes('mistral') || s.includes('mixtral') || s.includes('codestral') || s.includes('devstral')) return 'mistral';
  if (s.includes('glm') || s.includes('zhipu')) return 'zhipu';
  if (s.includes('grok') || s.includes('xai')) return 'xai';
  if (s.includes('command') || s.includes('cohere')) return 'cohere';
  return 'other';
}

export function cleanModelLabel(rawId: string, rawName?: string): string {
  const id = String(rawId || '').trim();
  if (id === 'auto') return 'Auto (Global)';
  if (id === 'auto:balanced') return 'Balanced';
  if (id === 'auto:smart') return 'Smartest';
  if (id === 'auto:fast') return 'Fastest';
  if (id === 'auto:reliable') return 'Most Reliable';
  if (id === 'fusion') return 'Fusion';
  if (id.startsWith('auto:')) return `Auto · ${id.slice(5)}`;

  let base = String(rawName || '').trim();
  if (!base) {
    base = id
      .replace(/^@cf\/[^/]+\//i, '')
      .replace(/^accounts\/[^/]+\/models\//i, '')
      .replace(/^(google|groq|mistral|openai|anthropic|deepseek|cohere|meta|qwen|zhipu|cloudflare|iteracompute)\//i, '');
  }

  // Quitar sufijos de proveedor entre paréntesis: "(Groq)", "(Google AI Studio)", "(CF)", etc.
  base = base
    .replace(
      /\s*\((?:groq|cf|cloudflare|google[^)]*|iteracompute[^)]*|openrouter|mistral|cohere|ovh|nvidia|together|huggingface|kilo|exa|aihorde|fireworks|cerebras|deepinfra|bedrock|vertex)\)\s*$/i,
      ''
    )
    .replace(/\s*\(latest alias\)\s*/i, ' ')
    .trim();

  // Si aún parece un slug técnico (ej. gemini-3.5-flash), hacerlo legible
  if (!rawName && /^[a-z0-9._-]+$/i.test(base)) {
    base = base
      .replace(/[-_]+/g, ' ')
      .replace(/\b(gpt|glm)\b/gi, (m) => m.toUpperCase())
      .replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }

  return base || id;
}

function normalizeModelGroupKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function inferPlatform(raw: Record<string, unknown>, id: string): string {
  const explicit = String(raw.platform || raw.provider || '').trim();
  if (explicit) {
    return explicit;
  }
  const ownedBy = String(raw.owned_by || '').trim();
  if (ownedBy && ownedBy.toLowerCase() !== 'freellmapi' && ownedBy.toLowerCase() !== 'system') {
    return ownedBy;
  }
  const lower = id.toLowerCase();
  if (lower.startsWith('@cf/') || lower.includes('(cf)')) return 'cloudflare';
  if (lower.includes('gemini') || lower.includes('gemma')) return 'google';
  if (lower.includes('groq')) return 'groq';
  if (lower.includes('glm')) return 'zhipu';
  if (lower.includes('claude')) return 'anthropic';
  if (lower.includes('qwen')) return 'qwen';
  if (lower.includes('llama')) return 'meta';
  if (lower.includes('mistral') || lower.includes('codestral')) return 'mistral';
  if (lower.includes('deepseek')) return 'deepseek';
  return ownedBy || 'other';
}

/** Separa bloques <think>...</think> en streaming aunque lleguen partidos entre chunks */
class ThinkTagSplitter {
  private inThink = false;
  private carry = '';

  public push(
    chunk: string,
    onContent: (text: string) => void,
    onThinking: (text: string) => void
  ): void {
    let data = this.carry + chunk;
    this.carry = '';

    while (data.length > 0) {
      if (!this.inThink) {
        const openIdx = data.indexOf('<think>');
        if (openIdx !== -1) {
          if (openIdx > 0) {
            onContent(data.slice(0, openIdx));
          }
          data = data.slice(openIdx + 7);
          this.inThink = true;
          continue;
        }
        const partialIdx = this.findPartialSuffix(data, '<think>');
        if (partialIdx !== -1) {
          if (partialIdx > 0) {
            onContent(data.slice(0, partialIdx));
          }
          this.carry = data.slice(partialIdx);
          break;
        }
        onContent(data);
        break;
      } else {
        const closeIdx = data.indexOf('</think>');
        if (closeIdx !== -1) {
          if (closeIdx > 0) {
            onThinking(data.slice(0, closeIdx));
          }
          data = data.slice(closeIdx + 8);
          this.inThink = false;
          continue;
        }
        const partialIdx = this.findPartialSuffix(data, '</think>');
        if (partialIdx !== -1) {
          if (partialIdx > 0) {
            onThinking(data.slice(0, partialIdx));
          }
          this.carry = data.slice(partialIdx);
          break;
        }
        onThinking(data);
        break;
      }
    }
  }

  public flush(
    onContent: (text: string) => void,
    onThinking: (text: string) => void
  ): void {
    if (!this.carry) return;
    if (this.inThink) {
      onThinking(this.carry);
    } else {
      onContent(this.carry);
    }
    this.carry = '';
  }

  private findPartialSuffix(text: string, tag: string): number {
    const maxCheck = Math.min(text.length, tag.length - 1);
    for (let len = maxCheck; len >= 1; len--) {
      if (text.endsWith(tag.slice(0, len))) {
        return text.length - len;
      }
    }
    return -1;
  }
}

export class FreeLLMClient {
  private baseUrl: string;
  private apiKey: string;
  private dashboardToken: string;

  constructor(baseUrl: string, apiKey: string, dashboardToken = '') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey.trim();
    this.dashboardToken = dashboardToken.trim();
  }

  public static async autoDetectConfig(): Promise<{
    baseUrl: string;
    apiKey?: string;
    detectedFrom: string[];
  }> {
    const detectedFrom: string[] = [];
    const candidateBases = new Set<string>([
      'http://127.0.0.1:31415/v1',
      'http://127.0.0.1:3001/v1'
    ]);

    const configPaths = [
      path.join(
        os.homedir(),
        'Library',
        'Application Support',
        'FreeLLMAPI',
        'config.json'
      ),
      path.join(os.homedir(), '.config', 'FreeLLMAPI', 'config.json'),
      process.env.APPDATA
        ? path.join(process.env.APPDATA, 'FreeLLMAPI', 'config.json')
        : ''
    ].filter(Boolean);

    let fileApiKey = '';

    for (const cfgPath of configPaths) {
      try {
        if (fs.existsSync(cfgPath)) {
          const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<
            string,
            unknown
          >;
          const port = raw.port ?? raw.serverPort ?? raw.apiPort;
          if (
            typeof port === 'number' ||
            (typeof port === 'string' && /^\d+$/.test(port))
          ) {
            candidateBases.add(`http://127.0.0.1:${port}/v1`);
            detectedFrom.push(cfgPath);
          }
          const rawKey = raw.apiKey ?? raw.key;
          if (!fileApiKey && typeof rawKey === 'string' && rawKey.trim()) {
            fileApiKey = rawKey.trim();
          }
        }
      } catch {
        // Ignorar archivos de configuración no válidos
      }
    }

    const envKey =
      process.env.FREELLMAPI_API_KEY?.trim() ||
      (process.env.OPENAI_API_KEY?.trim().startsWith('freellmapi-')
        ? process.env.OPENAI_API_KEY.trim()
        : '');

    const detectedKey = envKey || fileApiKey;
    if (envKey) {
      detectedFrom.push('variables de entorno');
    }

    for (const baseUrl of candidateBases) {
      try {
        const headers: Record<string, string> = {};
        if (detectedKey) {
          headers.Authorization = `Bearer ${detectedKey}`;
        }
        const res = await fetch(`${baseUrl}/models`, {
          headers,
          signal: AbortSignal.timeout(2000)
        });
        if (res.ok) {
          detectedFrom.push(baseUrl);
          return {
            baseUrl,
            apiKey: detectedKey || undefined,
            detectedFrom
          };
        }
      } catch {
        // Probar siguiente URL candidata
      }
    }

    return {
      baseUrl: 'http://127.0.0.1:31415/v1',
      apiKey: detectedKey || undefined,
      detectedFrom
    };
  }

  private createSdk(): OpenAI {
    return new OpenAI({
      baseURL: this.baseUrl,
      apiKey: this.apiKey || 'freellmapi-local'
    });
  }

  private authHeaders(tokenOverride?: string): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    const token = (tokenOverride ?? this.apiKey).trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  public async listModelOptions(): Promise<ModelOption[]> {
    const strategies: ModelOption[] = STRATEGY_PRESETS.map((s) => ({
      id: s.id,
      label: s.label,
      family: s.family,
      category: 'strategy',
      candidateIds: [s.id]
    }));

    let rawData: Array<Record<string, unknown>> = [];

    try {
      const res = await fetch(`${this.baseUrl}/models?available=true`, {
        headers: this.authHeaders(),
        signal: AbortSignal.timeout(5000)
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
        if (Array.isArray(json?.data)) {
          rawData = json.data;
        }
      }
    } catch {
      // Fallback al SDK
    }

    if (rawData.length === 0) {
      try {
        const sdk = this.createSdk();
        const page = await sdk.models.list({ timeout: 5000 });
        rawData = page.data.map((m) => ({ id: m.id, owned_by: m.owned_by }));
      } catch {
        return strategies;
      }
    }

    const strategyIds = new Set(strategies.map((s) => s.id));
    const grouped = new Map<
      string,
      {
        label: string;
        family: ModelFamily;
        readyIds: string[];
        otherIds: string[];
      }
    >();

    for (const m of rawData) {
      const id = String(m.id || '').trim();
      if (!id) continue;
      if (m.available === false || m.execution_status === 'needsKey') {
        continue;
      }

      // Cadenas auto:* personalizadas del servidor
      if (id === 'auto' || id.startsWith('auto:') || id === 'fusion') {
        if (!strategyIds.has(id)) {
          strategyIds.add(id);
          strategies.push({
            id,
            label: cleanModelLabel(id),
            family: inferModelFamily(id),
            category: 'strategy',
            candidateIds: [id]
          });
        }
        continue;
      }

      const rawName = typeof m.name === 'string' ? m.name : undefined;
      const label = cleanModelLabel(id, rawName);
      // Omitir slots virtuales si no son modelos concretos
      if (/^(opus|sonnet|haiku)\s+slot/i.test(label)) {
        continue;
      }

      const key = normalizeModelGroupKey(label);
      const family = inferModelFamily(label, String(m.owned_by || ''));
      const isExhausted = m.execution_status === 'exhausted';

      const existing = grouped.get(key) ?? {
        label,
        family,
        readyIds: [],
        otherIds: []
      };

      if (isExhausted) {
        if (!existing.otherIds.includes(id)) existing.otherIds.push(id);
      } else {
        if (!existing.readyIds.includes(id)) existing.readyIds.push(id);
      }
      grouped.set(key, existing);
    }

    const modelOptions: ModelOption[] = [];
    for (const [key, g] of grouped.entries()) {
      const candidateIds = [...g.readyIds, ...g.otherIds];
      if (candidateIds.length === 0) continue;
      modelOptions.push({
        id: candidateIds.length === 1 ? candidateIds[0] : `group:${key}`,
        label: g.label,
        family: g.family,
        category: 'model',
        candidateIds,
        availableCount: candidateIds.length
      });
    }

    modelOptions.sort((a, b) => a.label.localeCompare(b.label));
    return [...strategies, ...modelOptions];
  }

  public async fetchServerBudget(): Promise<ServerBudgetSnapshot> {
    const headers = this.authHeaders();
    const serverOrigin = this.baseUrl.replace(/\/v1\/?$/, '');
    const dashHeaders = this.authHeaders(this.dashboardToken || this.apiKey);

    const [usageRes, quotaRes, modelsRes, freeTierRes] = await Promise.allSettled([
      fetch(`${this.baseUrl}/usage`, {
        headers,
        signal: AbortSignal.timeout(3500)
      }),
      fetch(`${this.baseUrl}/quota-forecast`, {
        headers,
        signal: AbortSignal.timeout(3500)
      }),
      fetch(`${this.baseUrl}/models?available=true`, {
        headers,
        signal: AbortSignal.timeout(3500)
      }),
      fetch(`${serverOrigin}/api/free-tier`, {
        headers: dashHeaders,
        signal: AbortSignal.timeout(3500)
      })
    ]);

    const usageJson =
      usageRes.status === 'fulfilled' && usageRes.value.ok
        ? ((await usageRes.value.json()) as Record<string, unknown>)
        : null;

    const quotaJson =
      quotaRes.status === 'fulfilled' && quotaRes.value.ok
        ? ((await quotaRes.value.json()) as Record<string, unknown>)
        : null;

    const modelsJson =
      modelsRes.status === 'fulfilled' && modelsRes.value.ok
        ? ((await modelsRes.value.json()) as Record<string, unknown>)
        : null;

    const freeTierJson =
      freeTierRes.status === 'fulfilled' && freeTierRes.value.ok
        ? ((await freeTierRes.value.json()) as Record<string, unknown>)
        : null;

    const monthlyUsedTokens = Number(usageJson?.tokens || 0);
    const monthlyRequests = Number(usageJson?.requests || 0);
    const resetsAt =
      typeof usageJson?.resetsAt === 'string' ? usageJson.resetsAt : null;

    const byPlatformMap = new Map<string, PlatformUsageItem>();
    if (Array.isArray(usageJson?.byPlatform)) {
      for (const p of usageJson.byPlatform as Array<Record<string, unknown>>) {
        const plat = String(p.platform || 'other');
        byPlatformMap.set(plat.toLowerCase(), {
          platform: plat,
          requests: Number(p.requests || 0),
          tokens: Number(p.tokens || 0),
          modelCount: 0
        });
      }
    }

    const keyCapsByPlatform = new Map<
      string,
      { tokenCap: number; tokens: number; requests: number }
    >();
    if (Array.isArray(usageJson?.byKey)) {
      for (const k of usageJson.byKey as Array<Record<string, unknown>>) {
        if (k.enabled === false) continue;
        const plat = String(k.platform || 'other').toLowerCase();
        const prev = keyCapsByPlatform.get(plat) || {
          tokenCap: 0,
          tokens: 0,
          requests: 0
        };
        prev.tokenCap += Number(k.tokenCap || 0);
        prev.tokens += Number(k.tokens || 0);
        prev.requests += Number(k.requests || 0);
        keyCapsByPlatform.set(plat, prev);
      }
    }

    const forecastMap = new Map<string, Record<string, unknown>>();
    if (quotaJson && Array.isArray(quotaJson.pools)) {
      for (const q of quotaJson.pools as Array<Record<string, unknown>>) {
        const key = String(
          q.poolKey || q.id || q.model || q.platform || ''
        ).toLowerCase();
        if (key) {
          forecastMap.set(key, q);
        }
      }
    }

    const rawModels = Array.isArray(modelsJson?.data)
      ? (modelsJson.data as Array<Record<string, unknown>>)
      : [];
    const realModels = rawModels.filter((m) => {
      const id = String(m.id || '');
      return (
        id &&
        id !== 'auto' &&
        !id.startsWith('auto:') &&
        id !== 'fusion' &&
        m.available !== false &&
        m.execution_status !== 'needsKey'
      );
    });

    const pools: BudgetPoolItem[] = [];
    let documentedMonthlyTokens = 0;
    let source: 'free-tier' | 'v1-catalog' | 'none' = 'none';

    if (freeTierJson && Array.isArray(freeTierJson.pools)) {
      source = 'free-tier';
      const summary = freeTierJson.summary as Record<string, unknown> | undefined;
      documentedMonthlyTokens = Number(summary?.documentedMonthlyTokens || 0);

      for (const rawPool of freeTierJson.pools as Array<Record<string, unknown>>) {
        const platform = String(rawPool.platform || 'other');
        const poolKey = String(rawPool.poolKey || platform);
        const members = Array.isArray(rawPool.memberModelIds)
          ? (rawPool.memberModelIds as unknown[]).map(String)
          : [];
        const budgetTokens = Number(rawPool.documentedBudget || 0);
        const rawKind = String(rawPool.kind || 'documented');
        const kind =
          rawKind === 'credits' || rawKind === 'unpublished'
            ? rawKind
            : 'documented';

        const quotaObj = rawPool.quota as Record<string, unknown> | undefined;
        const usedTokens = Number(
          quotaObj?.used ?? byPlatformMap.get(platform.toLowerCase())?.tokens ?? 0
        );
        const remainingTokens =
          typeof quotaObj?.remaining === 'number'
            ? quotaObj.remaining
            : budgetTokens > 0
              ? Math.max(0, budgetTokens - usedTokens)
              : null;

        const label =
          members.length === 1
            ? cleanModelLabel(members[0])
            : `${platform} (${members.length || Number(rawPool.modelCount || 1)} modelos)`;

        pools.push({
          id: poolKey,
          platform,
          label,
          budgetTokens,
          usedTokens,
          remainingTokens,
          bestLabel:
            typeof rawPool.bestLabel === 'string' ? rawPool.bestLabel : undefined,
          kind,
          lowBalance: Boolean(quotaObj?.low_balance)
        });
      }
    } else if (realModels.length > 0) {
      source = 'v1-catalog';

      for (const m of realModels) {
        const id = String(m.id || '');
        const platform = inferPlatform(m, id);
        const platLower = platform.toLowerCase();
        const label = cleanModelLabel(
          id,
          typeof m.name === 'string' ? m.name : undefined
        );
        const executionStatus =
          typeof m.execution_status === 'string' ? m.execution_status : undefined;
        const contextLength =
          Number(m.context_window || m.context_length || 0) || undefined;

        const existingPlat = byPlatformMap.get(platLower) || {
          platform,
          requests: 0,
          tokens: 0,
          modelCount: 0
        };
        existingPlat.modelCount = (existingPlat.modelCount || 0) + 1;
        byPlatformMap.set(platLower, existingPlat);

        const qMatch =
          forecastMap.get(id.toLowerCase()) || forecastMap.get(platLower);
        const keyCap = keyCapsByPlatform.get(platLower);

        const budgetTokens = Number(qMatch?.limit || keyCap?.tokenCap || 0);
        const usedTokens = Number(qMatch?.used ?? existingPlat.tokens ?? 0);
        const remainingTokens =
          typeof qMatch?.remaining === 'number'
            ? qMatch.remaining
            : budgetTokens > 0
              ? Math.max(0, budgetTokens - usedTokens)
              : null;

        pools.push({
          id,
          platform,
          label,
          budgetTokens,
          usedTokens,
          remainingTokens,
          executionStatus,
          contextLength,
          requests: existingPlat.requests,
          kind: 'model',
          lowBalance:
            Boolean(qMatch?.low_balance) || executionStatus === 'exhausted'
        });
      }
    } else if (forecastMap.size > 0 || byPlatformMap.size > 0) {
      source = 'v1-catalog';
      for (const q of forecastMap.values()) {
        const platform = String(
          q.platform || q.provider || q.poolKey || 'provider'
        );
        const id = String(q.poolKey || q.id || q.model || platform);
        const limit = Number(q.limit || q.tokenCap || 0);
        const used = Number(q.used || 0);
        pools.push({
          id,
          platform,
          label: cleanModelLabel(
            id,
            typeof q.label === 'string' ? q.label : undefined
          ),
          budgetTokens: limit,
          usedTokens: used,
          remainingTokens:
            typeof q.remaining === 'number'
              ? q.remaining
              : limit > 0
                ? Math.max(0, limit - used)
                : null,
          kind: limit > 0 ? 'documented' : 'usage',
          lowBalance: Boolean(q.low_balance)
        });
      }
      for (const p of byPlatformMap.values()) {
        if (
          !pools.some((x) => x.platform.toLowerCase() === p.platform.toLowerCase())
        ) {
          pools.push({
            id: p.platform,
            platform: p.platform,
            label: p.platform,
            budgetTokens: 0,
            usedTokens: p.tokens,
            remainingTokens: null,
            requests: p.requests,
            kind: 'usage',
            lowBalance: false
          });
        }
      }
    }

    const byPlatform = Array.from(byPlatformMap.values()).sort(
      (a, b) => (b.modelCount || 0) - (a.modelCount || 0) || b.tokens - a.tokens
    );

    return {
      available: Boolean(usageJson || quotaJson || modelsJson || freeTierJson),
      source,
      documentedMonthlyTokens,
      monthlyUsedTokens,
      monthlyRequests,
      connectedModelCount: realModels.length || pools.length,
      providerCount: byPlatform.length,
      resetsAt,
      pools,
      byPlatform
    };
  }

  public async streamChatWithFallback(params: {
    models: string[];
    messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
    tools?: OpenAI.Chat.Completions.ChatCompletionTool[];
    signal?: AbortSignal;
    onToken: (deltaText: string, activeModel: string) => void;
    onThinking?: (thinkingDelta: string, activeModel: string) => void;
    onToolCalls?: (
      toolCalls: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[]
    ) => void;
  }): Promise<{
    content: string;
    thinking: string;
    resolvedModel: string;
    resolvedFamily: ModelFamily;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    durationMs: number;
    toolCalls: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[];
  }> {
    const candidates = params.models.length > 0 ? params.models : ['auto'];
    let lastError: unknown;

    for (let i = 0; i < candidates.length; i++) {
      if (params.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const candidate = candidates[i];
      let emittedAnything = false;

      try {
        return await this.streamChat({
          model: candidate,
          messages: params.messages,
          tools: params.tools,
          signal: params.signal,
          onToken: (delta, activeModel) => {
            emittedAnything = true;
            params.onToken(delta, activeModel);
          },
          onThinking: (delta, activeModel) => {
            emittedAnything = true;
            params.onThinking?.(delta, activeModel);
          },
          onToolCalls: (tcs) => {
            emittedAnything = true;
            params.onToolCalls?.(tcs);
          }
        });
      } catch (err: unknown) {
        const isAbort =
          params.signal?.aborted ||
          (err instanceof Error && err.name === 'AbortError');
        if (isAbort || emittedAnything || i === candidates.length - 1) {
          throw err;
        }
        lastError = err;
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(String(lastError || 'No hay proveedores disponibles'));
  }

  public async streamChat(params: {
    model: string;
    messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
    tools?: OpenAI.Chat.Completions.ChatCompletionTool[];
    signal?: AbortSignal;
    onToken: (deltaText: string, activeModel: string) => void;
    onThinking?: (thinkingDelta: string, activeModel: string) => void;
    onToolCalls?: (
      toolCalls: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[]
    ) => void;
  }): Promise<{
    content: string;
    thinking: string;
    resolvedModel: string;
    resolvedFamily: ModelFamily;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    durationMs: number;
    toolCalls: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[];
  }> {
    const start = Date.now();
    const sdk = this.createSdk();

    const stream = await sdk.chat.completions.create(
      {
        model: params.model,
        messages: params.messages,
        tools: params.tools && params.tools.length > 0 ? params.tools : undefined,
        stream: true,
        stream_options: { include_usage: true }
      },
      { signal: params.signal }
    );

    let fullContent = '';
    let fullThinking = '';
    let rawResolvedModel = params.model;
    let promptTokens = 0;
    let completionTokens = 0;
    let totalTokens = 0;

    const splitter = new ThinkTagSplitter();

    const toolCallMap = new Map<
      number,
      {
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }
    >();

    for await (const chunk of stream) {
      if (params.signal?.aborted) {
        break;
      }

      if (chunk.model) {
        rawResolvedModel = chunk.model;
      }

      const cleanName = cleanModelLabel(rawResolvedModel);
      const choice = chunk.choices?.[0];
      const delta = choice?.delta as
        | (OpenAI.Chat.Completions.ChatCompletionChunk.Choice.Delta & {
            reasoning_content?: string | null;
            reasoning?: string | null;
            thinking?: string | null;
          })
        | undefined;

      const rawReasoning =
        delta?.reasoning_content || delta?.reasoning || delta?.thinking || '';
      if (rawReasoning) {
        fullThinking += rawReasoning;
        params.onThinking?.(rawReasoning, cleanName);
      }

      if (delta?.content) {
        splitter.push(
          delta.content,
          (contentPart) => {
            fullContent += contentPart;
            params.onToken(contentPart, cleanName);
          },
          (thinkPart) => {
            fullThinking += thinkPart;
            params.onThinking?.(thinkPart, cleanName);
          }
        );
      }

      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          const existing = toolCallMap.get(idx) ?? {
            id: tc.id || `call_${idx}`,
            type: 'function' as const,
            function: { name: '', arguments: '' }
          };
          if (tc.id) {
            existing.id = tc.id;
          }
          if (tc.function?.name) {
            existing.function.name += tc.function.name;
          }
          if (tc.function?.arguments) {
            existing.function.arguments += tc.function.arguments;
          }
          toolCallMap.set(idx, existing);
        }
      }

      if (chunk.usage) {
        promptTokens = chunk.usage.prompt_tokens ?? promptTokens;
        completionTokens = chunk.usage.completion_tokens ?? completionTokens;
        totalTokens =
          chunk.usage.total_tokens ?? promptTokens + completionTokens;
      }
    }

    const finalCleanName = cleanModelLabel(rawResolvedModel);
    splitter.flush(
      (contentPart) => {
        fullContent += contentPart;
        params.onToken(contentPart, finalCleanName);
      },
      (thinkPart) => {
        fullThinking += thinkPart;
        params.onThinking?.(thinkPart, finalCleanName);
      }
    );

    const toolCalls = Array.from(toolCallMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, tc]) => tc);

    if (
      totalTokens === 0 &&
      (fullContent.length > 0 || fullThinking.length > 0 || toolCalls.length > 0)
    ) {
      const promptChars = JSON.stringify(params.messages).length;
      const outChars =
        fullContent.length +
        fullThinking.length +
        (toolCalls.length > 0 ? JSON.stringify(toolCalls).length : 0);
      promptTokens = Math.max(1, Math.round(promptChars / 4));
      completionTokens = Math.max(1, Math.round(outChars / 4));
      totalTokens = promptTokens + completionTokens;
    }

    if (toolCalls.length > 0 && params.onToolCalls) {
      params.onToolCalls(toolCalls);
    }

    return {
      content: fullContent,
      thinking: fullThinking,
      resolvedModel: finalCleanName,
      resolvedFamily: inferModelFamily(finalCleanName, rawResolvedModel),
      promptTokens,
      completionTokens,
      totalTokens,
      durationMs: Date.now() - start,
      toolCalls
    };
  }
}