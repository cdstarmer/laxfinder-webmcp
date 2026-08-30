'use strict';

const { createAllowedFilterContext, CANONICAL_FILTERS } = require('./advisor-filter-reference.js');
const {
  ADVISOR_RESPONSE_JSON_SCHEMA,
  validateStructuredAdvisorResponse,
} = require('./advisor-response-schema.js');

const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';
const DEFAULT_OPENAI_MODEL = 'gpt-5.4-nano';
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_OUTPUT_TOKENS = 600;

const ADAPTER_ERROR_CODES = Object.freeze({
  MISSING_API_KEY: 'MISSING_API_KEY',
  AUTHENTICATION: 'OPENAI_AUTHENTICATION',
  RATE_LIMITED: 'OPENAI_RATE_LIMITED',
  TIMEOUT: 'OPENAI_TIMEOUT',
  REFUSAL: 'OPENAI_REFUSAL',
  EMPTY_RESPONSE: 'OPENAI_EMPTY_RESPONSE',
  INVALID_RESPONSE: 'OPENAI_INVALID_RESPONSE',
  UPSTREAM_UNAVAILABLE: 'OPENAI_UPSTREAM_UNAVAILABLE',
});

const SYSTEM_INSTRUCTION = [
  'You help users operate the Opportunity Pathway LaxFinder.',
  'Use only the supplied Finder filters and exact allowed values.',
  'Do not search the internet, use tools, rank schools, recommend a best college, estimate admission chances, promise recruiting outcomes, claim scholarship availability, or invent school information.',
  'Interpret the request relative to currentFilters.',
  'Use set to add or replace a filter, clear to remove one, and preserve when an active filter should remain unchanged.',
  'Use clearAll only for an explicit full reset; when clearAll is true, preserve every individual filter.',
  'Put unavailable criteria in unsupported without inventing values.',
  'Ask at most one clarification question, only when a supported request cannot be translated reliably.',
  'Return only the structured response required by the schema.',
].join(' ');

class AdvisorOpenAIError extends Error {
  constructor(code) {
    super(code);
    this.name = 'AdvisorOpenAIError';
    this.code = code;
  }
}

const canonicalCurrentFilters = (currentFilters) => Object.fromEntries(
  CANONICAL_FILTERS.map((filter) => [
    filter,
    currentFilters && Object.hasOwn(currentFilters, filter) ? currentFilters[filter] : null,
  ]),
);

const buildOpenAIRequest = ({ prompt, currentFilters, model }) => ({
  model,
  instructions: SYSTEM_INSTRUCTION,
  input: [
    {
      role: 'user',
      content: [
        {
          type: 'input_text',
          text: JSON.stringify({
            request: prompt,
            currentFilters: canonicalCurrentFilters(currentFilters),
            allowedFilterValues: createAllowedFilterContext(),
          }),
        },
      ],
    },
  ],
  text: {
    format: {
      type: 'json_schema',
      name: 'laxfinder_advisor_response',
      strict: true,
      schema: ADVISOR_RESPONSE_JSON_SCHEMA,
    },
  },
  tools: [],
  store: false,
  background: false,
  max_output_tokens: MAX_OUTPUT_TOKENS,
});

const safeOperationalLog = (logger, entry) => {
  if (!logger || typeof logger.info !== 'function') {
    return;
  }

  try {
    logger.info(entry);
  } catch {
    // Logging must never alter request handling.
  }
};

const mapStatusToError = (status) => {
  if (status === 401 || status === 403) {
    return ADAPTER_ERROR_CODES.AUTHENTICATION;
  }
  if (status === 429) {
    return ADAPTER_ERROR_CODES.RATE_LIMITED;
  }
  return ADAPTER_ERROR_CODES.UPSTREAM_UNAVAILABLE;
};

const extractStructuredAdvisorResponse = (providerResponse) => {
  if (!providerResponse || typeof providerResponse !== 'object') {
    throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.INVALID_RESPONSE);
  }

  if (providerResponse.status !== 'completed') {
    throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.INVALID_RESPONSE);
  }

  const message = Array.isArray(providerResponse.output)
    ? providerResponse.output.find((item) => item && item.type === 'message')
    : null;
  const content = Array.isArray(message?.content) ? message.content : [];
  const refusal = content.find((item) => item && item.type === 'refusal');
  if (refusal) {
    throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.REFUSAL);
  }

  const outputText = content.find((item) => item && item.type === 'output_text');
  if (!outputText || typeof outputText.text !== 'string' || !outputText.text.trim()) {
    throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.EMPTY_RESPONSE);
  }

  let parsed;
  try {
    parsed = JSON.parse(outputText.text);
  } catch {
    throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.INVALID_RESPONSE);
  }

  const validation = validateStructuredAdvisorResponse(parsed);
  if (!validation.valid) {
    throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.INVALID_RESPONSE);
  }

  return parsed;
};

const createOpenAIAdapter = ({
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  logger = null,
  now = () => Date.now(),
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
} = {}) => ({
  async requestAdvisorResponse({
    prompt,
    currentFilters = null,
    apiKey = process.env.OPENAI_API_KEY,
    model = process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
  }) {
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.MISSING_API_KEY);
    }

    if (typeof fetchImpl !== 'function') {
      throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.UPSTREAM_UNAVAILABLE);
    }

    const startedAt = now();
    let outcome = 'success';
    const controller = new AbortController();
    const timeout = setTimeoutImpl(() => controller.abort(), timeoutMs);

    try {
      let response;
      try {
        response = await fetchImpl(OPENAI_RESPONSES_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(buildOpenAIRequest({ prompt, currentFilters, model })),
          signal: controller.signal,
        });
      } catch (error) {
        if (error && error.name === 'AbortError') {
          throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.TIMEOUT);
        }
        throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.UPSTREAM_UNAVAILABLE);
      }

      if (!response || response.ok !== true) {
        throw new AdvisorOpenAIError(mapStatusToError(response?.status));
      }

      let providerResponse;
      try {
        providerResponse = await response.json();
      } catch {
        throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.INVALID_RESPONSE);
      }

      return extractStructuredAdvisorResponse(providerResponse);
    } catch (error) {
      outcome = error instanceof AdvisorOpenAIError
        ? error.code
        : ADAPTER_ERROR_CODES.UPSTREAM_UNAVAILABLE;
      if (error instanceof AdvisorOpenAIError) {
        throw error;
      }
      throw new AdvisorOpenAIError(ADAPTER_ERROR_CODES.UPSTREAM_UNAVAILABLE);
    } finally {
      clearTimeoutImpl(timeout);
      safeOperationalLog(logger, {
        event: 'advisor_openai_request',
        mode: 'live',
        outcome,
        durationMs: Math.max(0, now() - startedAt),
      });
    }
  },
});

module.exports = {
  ADAPTER_ERROR_CODES,
  ADVISOR_RESPONSE_JSON_SCHEMA,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_TIMEOUT_MS,
  MAX_OUTPUT_TOKENS,
  OPENAI_RESPONSES_URL,
  SYSTEM_INSTRUCTION,
  AdvisorOpenAIError,
  buildOpenAIRequest,
  createOpenAIAdapter,
  extractStructuredAdvisorResponse,
};
