import pricesData from './prices.json'

export type PricingProvider = 'openai' | 'google' | 'anthropic'

export interface PricingSource {
  provider: PricingProvider
  name: string
  url: string
  checkedAt: string
}

export interface ModelPriceEntry {
  displayName: string
  provider: PricingProvider
  inputPer1M: number
  outputPer1M: number
  cacheReadPer1M: number
  sourceUrl: string
  checkedAt: string
  notes?: string
}

export interface PricingTableRow extends ModelPriceEntry {
  model: string
}

export interface PricingTable {
  version: number
  updatedAt: string
  currency: 'USD'
  unit: 'per_1m_tokens'
  sources: PricingSource[]
  models: Record<string, ModelPriceEntry>
  entries: PricingTableRow[]
}

export interface UsageTokenCounts {
  input?: number | null
  output?: number | null
  cache?: number | null
}

export interface UsageCostBreakdown {
  inputUsd: number
  outputUsd: number
  cacheUsd: number
}

export interface UsageCostResult {
  totalUsd: number | null
  matchedModel: string | null
  entry: ModelPriceEntry | null
  breakdown?: UsageCostBreakdown
}

interface RawPricesFile {
  version: number
  updatedAt: string
  currency: 'USD'
  unit: 'per_1m_tokens'
  sources: PricingSource[]
  models: Record<string, ModelPriceEntry>
}

const RAW_PRICES = pricesData as RawPricesFile

/**
 * Known provider prefixes emitted by multi-provider CLIs or gateways.
 * Stripped only during exact/alias lookup against verified models in prices.json.
 */
const PROVIDER_PREFIXES = [
  'openai/',
  'google/',
  'anthropic/',
  'models/',
  'vertex_ai/',
  'openrouter/openai/',
  'openrouter/google/',
  'openrouter/anthropic/'
]

/**
 * Safe, exact aliases mapping alternate punctuation/naming conventions to
 * canonical keys in prices.json. Never maps to a different model tier.
 */
const EXACT_MODEL_ALIASES: Record<string, string> = {
  'claude-opus-5.5': 'claude-opus-5-5',
  'claude-sonnet-5.5': 'claude-sonnet-5-5',
  'claude-haiku-5.5': 'claude-haiku-5-5',
  'claude-fable-5.1': 'claude-fable-5-1',
  'claude-4-opus': 'claude-opus-4',
  'claude-4-sonnet': 'claude-sonnet-4',
  'claude-opus-4-0': 'claude-opus-4',
  'claude-sonnet-4-0': 'claude-sonnet-4',
  'gemini-3-8-flash': 'gemini-3.8-flash',
  'gemini-2-5-pro': 'gemini-2.5-pro',
  'gemini-2-5-flash': 'gemini-2.5-flash',
  'gemini-2-0-flash': 'gemini-2.0-flash'
}

/**
 * Reasoning/effort suffixes used by CLIs such as `agy` (e.g., `gemini-4-neon-high`,
 * `claude-opus-5-5-medium`). Stripped ONLY when the resulting base ID resolves
 * to a verified entry in prices.json.
 */
const EFFORT_SUFFIX_REGEX = /-(?:xhigh|high|medium|low|max|minimal|thinking)$/

/**
 * Version/snapshot date suffixes used by provider APIs (e.g., `-20250514`,
 * `-2024-11-20`, `-latest`). Stripped ONLY when the resulting base ID resolves
 * to a verified entry in prices.json.
 */
const DATE_OR_TAG_SUFFIX_REGEX = /-(?:\d{4}-\d{2}-\d{2}|\d{8}|latest)$/

const NON_MODEL_PLACEHOLDERS = new Set(['', 'default', 'auto', 'unknown', 'none', 'n/a'])

function resolveDirectOrAlias(candidate: string): string | null {
  if (Object.prototype.hasOwnProperty.call(RAW_PRICES.models, candidate)) {
    return candidate
  }
  const aliasTarget = EXACT_MODEL_ALIASES[candidate]
  if (aliasTarget && Object.prototype.hasOwnProperty.call(RAW_PRICES.models, aliasTarget)) {
    return aliasTarget
  }
  return null
}

/**
 * Normalizes a raw model identifier into a canonical key present in `prices.json`.
 * Returns `null` if the model has no verified official price (never guesses).
 */
export function normalizeModelId(rawModel: string | null | undefined): string | null {
  if (!rawModel || typeof rawModel !== 'string') return null

  let candidate = rawModel.trim().toLowerCase()
  if (NON_MODEL_PLACEHOLDERS.has(candidate)) return null

  for (const prefix of PROVIDER_PREFIXES) {
    if (candidate.startsWith(prefix)) {
      candidate = candidate.slice(prefix.length).trim()
      break
    }
  }

  if (NON_MODEL_PLACEHOLDERS.has(candidate)) return null

  // 1. Exact match or explicit alias
  const direct = resolveDirectOrAlias(candidate)
  if (direct) return direct

  // 2. Strip CLI reasoning/effort suffix (e.g. gemini-4-neon-high -> gemini-4-neon)
  const withoutEffort = candidate.replace(EFFORT_SUFFIX_REGEX, '')
  if (withoutEffort !== candidate) {
    const resolved = resolveDirectOrAlias(withoutEffort)
    if (resolved) return resolved
  }

  // 3. Strip provider snapshot date / -latest suffix (e.g. gpt-4o-2024-11-20 -> gpt-4o)
  const withoutDate = candidate.replace(DATE_OR_TAG_SUFFIX_REGEX, '')
  if (withoutDate !== candidate) {
    const resolved = resolveDirectOrAlias(withoutDate)
    if (resolved) return resolved
  }

  // 4. Strip both effort + date suffix if both are present
  if (withoutEffort !== candidate) {
    const withoutEffortAndDate = withoutEffort.replace(DATE_OR_TAG_SUFFIX_REGEX, '')
    if (withoutEffortAndDate !== withoutEffort) {
      const resolved = resolveDirectOrAlias(withoutEffortAndDate)
      if (resolved) return resolved
    }
  }

  return null
}

/**
 * Looks up the verified pricing entry for a model ID.
 * Returns `null` if the model is unknown or unpriced.
 */
export function getModelPrice(
  rawModel: string | null | undefined
): { matchedModel: string; entry: ModelPriceEntry } | null {
  const matchedModel = normalizeModelId(rawModel)
  if (!matchedModel) return null

  const entry = RAW_PRICES.models[matchedModel]
  if (!entry) return null

  return {
    matchedModel,
    entry: { ...entry }
  }
}

function toValidTokenCount(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null
  }
  return value
}

/**
 * Calculates estimated USD cost for a single usage record from official per-1M-token rates.
 *
 * Returns `{ totalUsd: null, ... }` (NEVER 0) when:
 * - the model is unknown or has no verified price in `prices.json`, OR
 * - none of `input`, `output`, or `cache` has a valid numeric token count.
 */
export function calculateUsageCost(
  model: string | null | undefined,
  tokens: UsageTokenCounts | null | undefined
): UsageCostResult {
  const match = getModelPrice(model)
  if (!match) {
    return {
      totalUsd: null,
      matchedModel: null,
      entry: null
    }
  }

  if (!tokens) {
    return {
      totalUsd: null,
      matchedModel: match.matchedModel,
      entry: match.entry
    }
  }

  const inputTokens = toValidTokenCount(tokens.input)
  const outputTokens = toValidTokenCount(tokens.output)
  const cacheTokens = toValidTokenCount(tokens.cache)

  if (inputTokens === null && outputTokens === null && cacheTokens === null) {
    return {
      totalUsd: null,
      matchedModel: match.matchedModel,
      entry: match.entry
    }
  }

  const inputUsd = ((inputTokens ?? 0) / 1_000_000) * match.entry.inputPer1M
  const outputUsd = ((outputTokens ?? 0) / 1_000_000) * match.entry.outputPer1M
  const cacheUsd = ((cacheTokens ?? 0) / 1_000_000) * match.entry.cacheReadPer1M
  const totalUsd = inputUsd + outputUsd + cacheUsd

  return {
    totalUsd,
    matchedModel: match.matchedModel,
    entry: match.entry,
    breakdown: {
      inputUsd,
      outputUsd,
      cacheUsd
    }
  }
}

const PROVIDER_ORDER: Record<PricingProvider, number> = {
  openai: 0,
  google: 1,
  anthropic: 2
}

/**
 * Returns a read-only snapshot of the bundled official pricing table,
 * including top-level source/date metadata and a sorted `entries` list
 * for the "Preços por 1M de tokens" popover.
 */
export function getPricingTable(): PricingTable {
  const modelsCopy: Record<string, ModelPriceEntry> = {}
  const entries: PricingTableRow[] = []

  for (const [model, entry] of Object.entries(RAW_PRICES.models)) {
    const copy: ModelPriceEntry = { ...entry }
    modelsCopy[model] = copy
    entries.push({ model, ...copy })
  }

  entries.sort((a, b) => {
    const providerDiff = PROVIDER_ORDER[a.provider] - PROVIDER_ORDER[b.provider]
    if (providerDiff !== 0) return providerDiff
    return a.model.localeCompare(b.model)
  })

  return {
    version: RAW_PRICES.version,
    updatedAt: RAW_PRICES.updatedAt,
    currency: RAW_PRICES.currency,
    unit: RAW_PRICES.unit,
    sources: RAW_PRICES.sources.map((s) => ({ ...s })),
    models: modelsCopy,
    entries
  }
}
