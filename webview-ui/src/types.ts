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

export interface TurnMetrics {
  resolvedModel: string;
  resolvedFamily?: ModelFamily;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
}

export interface AttachedItem {
  id: string;
  name: string;
  kind: 'text' | 'image';
  content?: string;
  dataUrl?: string;
}

export interface UiChatMessage {
  role: 'user' | 'assistant';
  text: string;
  thinking?: string;
  thinkingDurationMs?: number;
  createdAt?: number;
  withContext?: boolean;
  attachmentNames?: string[];
  tools?: string[];
  metrics?: TurnMetrics;
  isError?: boolean;
}

export interface SessionSummary {
  id: string;
  title: string;
  systemPresetName?: string;
  updatedAt: number;
  model: string;
  messageCount: number;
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
  kind: string;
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