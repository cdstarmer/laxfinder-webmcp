'use strict';

const {
  createEmptyAdvisorResponse,
} = require('../../advisor-translation.js');
const {
  ADAPTER_ERROR_CODES,
  createOpenAIAdapter,
} = require('./openai-adapter.js');
const { validateStructuredAdvisorResponse } = require('./advisor-response-schema.js');

const CONTRACT_VERSION = '1.0';
const MAX_PROMPT_CHARACTERS = 500;
const MAX_REQUEST_BYTES = 8 * 1024;
const MAX_FILTER_VALUE_CHARACTERS = 100;
const DEFAULT_ALLOWED_ORIGINS = Object.freeze(['https://laxfinder.creatorsdomain.net']);
const CANONICAL_FILTERS = Object.freeze(['gender', 'division', 'state', 'educationTheme']);
const ALLOWED_REQUEST_PROPERTIES = Object.freeze(['prompt', 'currentFilters', 'sessionId']);

const ERROR_CODES = Object.freeze({
  METHOD_NOT_ALLOWED: 'METHOD_NOT_ALLOWED',
  ORIGIN_NOT_ALLOWED: 'ORIGIN_NOT_ALLOWED',
  INVALID_CONTENT_TYPE: 'INVALID_CONTENT_TYPE',
  REQUEST_TOO_LARGE: 'REQUEST_TOO_LARGE',
  INVALID_JSON: 'INVALID_JSON',
  INVALID_REQUEST: 'INVALID_REQUEST',
  PROMPT_TOO_LONG: 'PROMPT_TOO_LONG',
  DEMO_CUSTOM_PROMPT: 'DEMO_CUSTOM_PROMPT',
  MOCK_FIXTURE_UNKNOWN: 'MOCK_FIXTURE_UNKNOWN',
  UPSTREAM_UNAVAILABLE: 'UPSTREAM_UNAVAILABLE',
  INVALID_ADVISOR_RESPONSE: 'INVALID_ADVISOR_RESPONSE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
});

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const getHeader = (headers, requestedName) => {
  if (!isRecord(headers)) {
    return '';
  }

  const matchedName = Object.keys(headers).find(
    (name) => name.toLowerCase() === requestedName.toLowerCase(),
  );
  return matchedName ? String(headers[matchedName] || '') : '';
};

const getAllowedOrigins = () => {
  const configuredOrigins = String(process.env.ADVISOR_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return new Set(configuredOrigins.length ? configuredOrigins : DEFAULT_ALLOWED_ORIGINS);
};

const isOriginAllowed = (origin) => !origin || getAllowedOrigins().has(origin);

const responseHeaders = (origin, extraHeaders = {}) => {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
    ...extraHeaders,
  };

  if (origin && isOriginAllowed(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }

  return headers;
};

const jsonResponse = (statusCode, payload, origin = '', extraHeaders = {}) => ({
  statusCode,
  headers: responseHeaders(origin, extraHeaders),
  body: JSON.stringify(payload),
});

const errorResponse = (statusCode, code, message, origin = '', extraHeaders = {}) => jsonResponse(
  statusCode,
  { ok: false, error: { code, message } },
  origin,
  extraHeaders,
);

const decodeBody = (event) => {
  if (typeof event.body !== 'string') {
    return null;
  }

  if (!event.isBase64Encoded) {
    return event.body;
  }

  return Buffer.from(event.body, 'base64').toString('utf8');
};

const validateCurrentFilters = (currentFilters) => {
  if (currentFilters === undefined || currentFilters === null) {
    return null;
  }

  if (!isRecord(currentFilters)) {
    return 'currentFilters must be an object or null.';
  }

  const unknownFilters = Object.keys(currentFilters).filter(
    (filter) => !CANONICAL_FILTERS.includes(filter),
  );
  if (unknownFilters.length) {
    return 'currentFilters contains unsupported filter properties.';
  }

  for (const filter of CANONICAL_FILTERS) {
    if (!Object.hasOwn(currentFilters, filter)) {
      continue;
    }

    const value = currentFilters[filter];
    if (value === null) {
      continue;
    }

    if (
      typeof value !== 'string'
      || !value.trim()
      || Array.from(value).length > MAX_FILTER_VALUE_CHARACTERS
    ) {
      return `currentFilters.${filter} must be null or a short non-empty string.`;
    }
  }

  return null;
};

const validateSessionId = (sessionId) => {
  if (sessionId === undefined || sessionId === null) {
    return null;
  }

  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(sessionId)) {
    return 'sessionId must be an opaque identifier using letters, numbers, underscores, or hyphens.';
  }

  return null;
};

const validateRequest = (body) => {
  if (!isRecord(body)) {
    return { error: 'The request body must be a JSON object.' };
  }

  const unknownProperties = Object.keys(body).filter(
    (property) => !ALLOWED_REQUEST_PROPERTIES.includes(property),
  );
  if (unknownProperties.length) {
    return { error: 'The request contains unsupported properties.' };
  }

  if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
    return { error: 'Enter a request before asking the Advisor.' };
  }

  const prompt = body.prompt.trim();
  if (Array.from(prompt).length > MAX_PROMPT_CHARACTERS) {
    return {
      code: ERROR_CODES.PROMPT_TOO_LONG,
      error: `The Advisor request must be ${MAX_PROMPT_CHARACTERS} characters or fewer.`,
    };
  }

  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(prompt)) {
    return { error: 'The request contains unsupported control characters.' };
  }

  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(prompt)) {
    return { error: 'Do not include email addresses in Advisor requests.' };
  }

  const filterError = validateCurrentFilters(body.currentFilters);
  if (filterError) {
    return { error: filterError };
  }

  const sessionError = validateSessionId(body.sessionId);
  if (sessionError) {
    return { error: sessionError };
  }

  return {
    value: {
      prompt,
      currentFilters: body.currentFilters || null,
      sessionId: body.sessionId || null,
    },
  };
};

const filterChange = (operation, value = null) => ({ operation, value });

const createFixtureResponse = ({
  filters = {},
  unsupported = [],
  clarification = null,
  actionsTaken = {},
} = {}) => {
  const advisorResponse = createEmptyAdvisorResponse();
  Object.assign(advisorResponse.filters, filters);
  advisorResponse.unsupported = unsupported;
  advisorResponse.clarification = clarification;
  advisorResponse.actionsTaken = {
    ...advisorResponse.actionsTaken,
    ...actionsTaken,
  };
  return advisorResponse;
};

const MOCK_FIXTURES = Object.freeze({
  MOCK_WOMEN_COLORADO: () => createFixtureResponse({
    filters: {
      gender: filterChange('set', 'Women'),
      state: filterChange('set', 'Colorado'),
    },
    actionsTaken: { applied: ["Women's Programs", 'Colorado'] },
  }),
  MOCK_MENS_MCLA: () => createFixtureResponse({
    filters: {
      gender: filterChange('set', 'Men'),
      division: filterChange('set', 'MCLA Division 1'),
    },
    actionsTaken: { applied: ["Men's Programs", 'MCLA Division 1'] },
  }),
  MOCK_HEALTH_SCIENCES: () => createFixtureResponse({
    filters: {
      educationTheme: filterChange('set', 'Health Sciences'),
    },
    actionsTaken: { applied: ['Health Sciences'] },
  }),
  MOCK_UNSUPPORTED: () => createFixtureResponse({
    unsupported: [
      { criterion: 'climate', requestedValue: 'warm', reason: 'No production Finder filter.' },
      { criterion: 'enrollment', requestedValue: 'under 10,000', reason: 'No production Finder filter.' },
      { criterion: 'distance', requestedValue: 'within 200 miles', reason: 'No production Finder filter.' },
    ],
  }),
  MOCK_CLARIFICATION: () => createFixtureResponse({
    clarification: {
      question: 'Which MCLA division?',
      options: ['MCLA Division 1', 'MCLA Division 2', 'MCLA Division 3', 'MCLA Independent'],
    },
  }),
});

const normalizeDemoPrompt = (prompt) => String(prompt || '')
  .trim()
  .toLowerCase()
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/\s+/g, ' ')
  .replace(/[.!?]+$/, '');

const DEMO_PROMPT_FIXTURES = Object.freeze({
  "women's programs in colorado": 'MOCK_WOMEN_COLORADO',
  "men's mcla division 1 programs": 'MOCK_MENS_MCLA',
});

const mockModeEnabled = () => String(process.env.ADVISOR_MOCK_MODE || 'true').toLowerCase() !== 'false';
const liveModeEnabled = () => String(process.env.ADVISOR_LIVE_MODE || 'false').toLowerCase() === 'true';
const defaultOpenAIAdapter = createOpenAIAdapter();

const unavailableError = () => {
  const error = new Error('Live Advisor integration is not enabled.');
  error.code = ERROR_CODES.UPSTREAM_UNAVAILABLE;
  return error;
};

const getAdvisorResponse = async (request, openAIAdapter) => {
  if (mockModeEnabled()) {
    const publicDemoFixture = DEMO_PROMPT_FIXTURES[normalizeDemoPrompt(request.prompt)];
    if (publicDemoFixture) {
      return MOCK_FIXTURES[publicDemoFixture]();
    }

    if (request.prompt === 'MOCK_ERROR') {
      const error = new Error('Controlled mock failure.');
      error.code = ERROR_CODES.UPSTREAM_UNAVAILABLE;
      throw error;
    }

    const fixture = MOCK_FIXTURES[request.prompt];
    if (fixture) {
      return fixture();
    }

    if (request.prompt.startsWith('MOCK_')) {
      const error = new Error('Unknown mock fixture.');
      error.code = ERROR_CODES.MOCK_FIXTURE_UNKNOWN;
      throw error;
    }

    const error = new Error('Custom prompts are unavailable in public demo mode.');
    error.code = ERROR_CODES.DEMO_CUSTOM_PROMPT;
    throw error;
  }

  if (request.prompt.startsWith('MOCK_')) {
    const error = new Error('Mock mode is unavailable.');
    error.code = ERROR_CODES.MOCK_FIXTURE_UNKNOWN;
    throw error;
  }

  if (liveModeEnabled()) {
    return openAIAdapter.requestAdvisorResponse({
      prompt: request.prompt,
      currentFilters: request.currentFilters,
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL,
    });
  }

  if (mockModeEnabled()) {
    const error = new Error('Unknown mock fixture.');
    error.code = ERROR_CODES.MOCK_FIXTURE_UNKNOWN;
    throw error;
  }

  throw unavailableError();
};

const createHandler = ({ openAIAdapter = defaultOpenAIAdapter } = {}) => async (event = {}) => {
  const origin = getHeader(event.headers, 'origin');

  try {
    if (!isOriginAllowed(origin)) {
      return errorResponse(
        403,
        ERROR_CODES.ORIGIN_NOT_ALLOWED,
        'This origin is not allowed to use the Advisor endpoint.',
      );
    }

    const method = String(event.httpMethod || '').toUpperCase();
    if (method === 'OPTIONS') {
      return {
        statusCode: 204,
        headers: responseHeaders(origin, { 'Access-Control-Max-Age': '600' }),
        body: '',
      };
    }

    if (method !== 'POST') {
      return errorResponse(
        405,
        ERROR_CODES.METHOD_NOT_ALLOWED,
        'The Advisor endpoint accepts POST requests only.',
        origin,
        { Allow: 'POST, OPTIONS' },
      );
    }

    const contentType = getHeader(event.headers, 'content-type').toLowerCase();
    if (!/^application\/json(?:\s*;|$)/.test(contentType)) {
      return errorResponse(
        415,
        ERROR_CODES.INVALID_CONTENT_TYPE,
        'Send the Advisor request as application/json.',
        origin,
      );
    }

    const rawBody = decodeBody(event);
    if (rawBody === null) {
      return errorResponse(400, ERROR_CODES.INVALID_JSON, 'The request body must contain valid JSON.', origin);
    }

    if (Buffer.byteLength(rawBody, 'utf8') > MAX_REQUEST_BYTES) {
      return errorResponse(
        413,
        ERROR_CODES.REQUEST_TOO_LARGE,
        'The Advisor request is too large.',
        origin,
      );
    }

    let parsedBody;
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      return errorResponse(400, ERROR_CODES.INVALID_JSON, 'The request body must contain valid JSON.', origin);
    }

    const requestValidation = validateRequest(parsedBody);
    if (requestValidation.error) {
      return errorResponse(
        400,
        requestValidation.code || ERROR_CODES.INVALID_REQUEST,
        requestValidation.error,
        origin,
      );
    }

    let advisorResponse;
    try {
      advisorResponse = await getAdvisorResponse(requestValidation.value, openAIAdapter);
    } catch (error) {
      if (error && error.code === ERROR_CODES.DEMO_CUSTOM_PROMPT) {
        return errorResponse(
          400,
          ERROR_CODES.DEMO_CUSTOM_PROMPT,
          'Custom Advisor searches are coming soon. For now, try one of the suggested searches or continue exploring with the Finder filters.',
          origin,
        );
      }

      if (error && error.code === ERROR_CODES.MOCK_FIXTURE_UNKNOWN) {
        return errorResponse(
          400,
          ERROR_CODES.MOCK_FIXTURE_UNKNOWN,
          'Use one of the documented deterministic mock fixtures.',
          origin,
        );
      }

      if (error && error.code === ERROR_CODES.UPSTREAM_UNAVAILABLE) {
        return errorResponse(
          503,
          ERROR_CODES.UPSTREAM_UNAVAILABLE,
          'Advisor intelligence is not available in this milestone.',
          origin,
        );
      }

      if (
        error
        && [
          ADAPTER_ERROR_CODES.INVALID_RESPONSE,
          ADAPTER_ERROR_CODES.EMPTY_RESPONSE,
        ].includes(error.code)
      ) {
        return errorResponse(
          502,
          ERROR_CODES.INVALID_ADVISOR_RESPONSE,
          'The Advisor returned an invalid structured response.',
          origin,
        );
      }

      if (error && error.code === ADAPTER_ERROR_CODES.TIMEOUT) {
        return errorResponse(
          504,
          ERROR_CODES.UPSTREAM_UNAVAILABLE,
          'The Advisor service did not respond in time.',
          origin,
        );
      }

      if (
        error
        && [
          ADAPTER_ERROR_CODES.MISSING_API_KEY,
          ADAPTER_ERROR_CODES.AUTHENTICATION,
        ].includes(error.code)
      ) {
        return errorResponse(
          503,
          ERROR_CODES.UPSTREAM_UNAVAILABLE,
          'Live Advisor service is not configured.',
          origin,
        );
      }

      if (error && error.code === ADAPTER_ERROR_CODES.RATE_LIMITED) {
        return errorResponse(
          503,
          ERROR_CODES.UPSTREAM_UNAVAILABLE,
          'The Advisor service is temporarily busy.',
          origin,
        );
      }

      if (
        error
        && [
          ADAPTER_ERROR_CODES.REFUSAL,
          ADAPTER_ERROR_CODES.UPSTREAM_UNAVAILABLE,
        ].includes(error.code)
      ) {
        return errorResponse(
          503,
          ERROR_CODES.UPSTREAM_UNAVAILABLE,
          'The Advisor request could not be completed.',
          origin,
        );
      }

      throw error;
    }

    const responseValidation = validateStructuredAdvisorResponse(advisorResponse);
    if (!responseValidation.valid || advisorResponse.version !== CONTRACT_VERSION) {
      return errorResponse(
        502,
        ERROR_CODES.INVALID_ADVISOR_RESPONSE,
        'The Advisor returned an invalid structured response.',
        origin,
      );
    }

    return jsonResponse(200, { ok: true, advisorResponse }, origin);
  } catch {
    return errorResponse(
      500,
      ERROR_CODES.INTERNAL_ERROR,
      'The Advisor request could not be completed.',
      origin,
    );
  }
};

const handler = createHandler();

module.exports = {
  handler,
  createHandler,
  ERROR_CODES,
  MAX_PROMPT_CHARACTERS,
  MAX_REQUEST_BYTES,
};
