(function initializeAdvisorBrowserIntegration(root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.LaxFinderAdvisorBrowserIntegration = api;
  }
}(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';

  const ENDPOINT = '/.netlify/functions/advisor';
  const PROCESSING_MESSAGE = 'Finding matching opportunities...';
  const DEFAULT_TIMEOUT_MS = 15000;
  const ERROR_MESSAGES = Object.freeze({
    INVALID_REQUEST: 'Enter a request before asking the Advisor.',
    PROMPT_TOO_LONG: 'Please shorten your request and try again.',
    DEMO_CUSTOM_PROMPT: 'Custom Advisor searches are coming soon. For now, try one of the suggested searches or continue exploring with the Finder filters.',
    UPSTREAM_UNAVAILABLE: 'The Advisor is temporarily unavailable. You can continue using the Finder filters.',
    INVALID_ADVISOR_RESPONSE: "The Advisor couldn't safely apply that request. Please try rephrasing it or use the Finder filters.",
    INTERNAL_ERROR: 'The Advisor is temporarily unavailable. You can continue using the Finder filters.',
    NETWORK_ERROR: 'The Advisor is temporarily unavailable. You can continue using the Finder filters.',
    REQUEST_TIMEOUT: 'The Advisor is temporarily unavailable. You can continue using the Finder filters.',
  });

  const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const displayCriterion = (criterion) => {
    const normalized = String(criterion || '').trim().toLowerCase();
    const labels = {
      climate: 'Climate',
      enrollment: 'Enrollment size',
      'enrollment size': 'Enrollment size',
      distance: 'Distance',
      mountains: 'Mountains',
      'school size': 'School size',
      weather: 'Weather',
    };
    return labels[normalized] || normalized.replace(/\b\w/g, (letter) => letter.toUpperCase());
  };

  const naturalList = (items) => {
    if (items.length < 2) return items[0] || '';
    const normalized = [items[0], ...items.slice(1).map((item) => item.toLowerCase())];
    if (normalized.length === 2) return `${normalized[0]} and ${normalized[1]}`;
    return `${normalized.slice(0, -1).join(', ')}, and ${normalized.at(-1)}`;
  };

  const formatUnsupportedMessage = (unsupported) => {
    const criteria = [...new Set((unsupported || []).map((item) => displayCriterion(item.criterion)).filter(Boolean))];
    if (!criteria.length) return '';
    const verb = criteria.length === 1 ? "isn't" : "aren't";
    return `${naturalList(criteria)} ${verb} currently available in LaxFinder, but I can still help you search by state, division, gender, and academic themes.`;
  };

  const displayDivision = (value) => ({
    'NCAA D1': 'NCAA Division I',
    'NCAA D2': 'NCAA Division II',
    'NCAA D3': 'NCAA Division III',
  }[value] || value);

  const formatSuccessMessage = (filters, matchingCount) => {
    const gender = filters.gender === 'Women' ? "women’s" : filters.gender === 'Men' ? "men’s" : '';
    const division = displayDivision(filters.division);
    const state = filters.state;
    const theme = filters.academicTheme;
    let description = '';

    if (gender || division || state) {
      description = [gender, division, 'programs', state ? `in ${state}` : ''].filter(Boolean).join(' ');
      if (theme) description += ` connected to ${theme}`;
    } else if (theme) {
      description = `programs connected to ${theme}`;
    } else {
      description = 'all programs';
    }

    const countText = Number.isFinite(matchingCount) ? ` ${matchingCount.toLocaleString('en-US')} matches.` : '';
    return `Showing ${description}.${countText}`;
  };

  const mapErrorMessage = (code) => ERROR_MESSAGES[code] || ERROR_MESSAGES.INTERNAL_ERROR;

  const safeParseEnvelope = async (response) => {
    let payload;
    try {
      payload = JSON.parse(await response.text());
    } catch (_error) {
      const error = new Error(ERROR_MESSAGES.INVALID_ADVISOR_RESPONSE);
      error.code = 'INVALID_ADVISOR_RESPONSE';
      throw error;
    }

    if (!isRecord(payload)) {
      const error = new Error(ERROR_MESSAGES.INVALID_ADVISOR_RESPONSE);
      error.code = 'INVALID_ADVISOR_RESPONSE';
      throw error;
    }

    if (!response.ok || payload.ok !== true) {
      const error = new Error(mapErrorMessage(payload.error?.code));
      error.code = payload.error?.code || 'INTERNAL_ERROR';
      throw error;
    }

    if (!isRecord(payload.advisorResponse)) {
      const error = new Error(ERROR_MESSAGES.INVALID_ADVISOR_RESPONSE);
      error.code = 'INVALID_ADVISOR_RESPONSE';
      throw error;
    }

    return payload.advisorResponse;
  };

  const successfulActions = (contractActions, applicationResult) => {
    const operations = applicationResult?.operations;
    if (!operations) return { applied: [], changed: [], removed: [], preserved: [] };

    return Object.fromEntries(['applied', 'changed', 'removed', 'preserved'].map((group) => [
      group,
      (contractActions[group] || []).slice(0, operations[group]?.length || 0),
    ]));
  };

  const createAdvisorRequestManager = ({
    fetchImpl = globalThis.fetch,
    translationApi,
    finderAdapter,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = {}) => {
    if (typeof fetchImpl !== 'function' || !translationApi || !finderAdapter) {
      throw new TypeError('Advisor request manager dependencies are required.');
    }

    let activeRequest = null;
    let requestSequence = 0;

    const abort = () => {
      if (activeRequest) {
        activeRequest.controller.abort();
        activeRequest = null;
        requestSequence += 1;
      }
    };

    const submit = async (rawPrompt) => {
      const prompt = typeof rawPrompt === 'string' ? rawPrompt.trim() : '';
      if (!prompt) {
        const error = new Error(ERROR_MESSAGES.INVALID_REQUEST);
        error.code = 'INVALID_REQUEST';
        throw error;
      }

      abort();
      const requestId = ++requestSequence;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort('timeout'), timeoutMs);
      activeRequest = { requestId, controller };

      try {
        const currentFinderFilters = finderAdapter.getCurrentFilters();
        const currentFilters = {
          gender: currentFinderFilters.gender || null,
          division: currentFinderFilters.division || null,
          state: currentFinderFilters.state || null,
          educationTheme: currentFinderFilters.academicTheme || null,
        };
        const response = await fetchImpl(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, currentFilters, sessionId: null }),
          signal: controller.signal,
        });

        if (requestId !== requestSequence) return { kind: 'superseded' };
        const advisorResponse = await safeParseEnvelope(response);
        const validation = translationApi.validateAdvisorResponse(advisorResponse);
        if (!validation.valid) {
          const error = new Error(ERROR_MESSAGES.INVALID_ADVISOR_RESPONSE);
          error.code = 'INVALID_ADVISOR_RESPONSE';
          throw error;
        }

        const plan = translationApi.translateAdvisorResponse(advisorResponse);
        if (!plan.valid) {
          const error = new Error(ERROR_MESSAGES.INVALID_ADVISOR_RESPONSE);
          error.code = 'INVALID_ADVISOR_RESPONSE';
          throw error;
        }

        if (plan.clarification) {
          return { kind: 'clarification', clarification: plan.clarification };
        }

        const before = finderAdapter.getCurrentFilters();
        const applicationResult = translationApi.applyTranslationPlan(plan, finderAdapter);
        if (requestId !== requestSequence) return { kind: 'superseded' };
        const after = finderAdapter.getCurrentFilters();
        const unsupportedMessage = formatUnsupportedMessage(plan.unsupported);

        return {
          kind: plan.clearAll ? 'reset' : 'success',
          message: unsupportedMessage || formatSuccessMessage(after, applicationResult?.matchingCount),
          unsupportedMessage,
          before,
          currentFilters: after,
          matchingCount: applicationResult?.matchingCount ?? null,
          actionsTaken: successfulActions(plan.actionsTaken, applicationResult),
        };
      } catch (error) {
        if (requestId !== requestSequence) return { kind: 'superseded' };
        if (error?.name === 'AbortError') {
          const timeoutError = new Error(ERROR_MESSAGES.REQUEST_TIMEOUT);
          timeoutError.code = 'REQUEST_TIMEOUT';
          throw timeoutError;
        }
        if (error?.code) {
          error.message = mapErrorMessage(error.code);
          throw error;
        }
        const networkError = new Error(ERROR_MESSAGES.NETWORK_ERROR);
        networkError.code = 'NETWORK_ERROR';
        throw networkError;
      } finally {
        clearTimeout(timeoutId);
        if (activeRequest?.requestId === requestId) activeRequest = null;
      }
    };

    return Object.freeze({ abort, submit });
  };

  return Object.freeze({
    DEFAULT_TIMEOUT_MS,
    ENDPOINT,
    ERROR_MESSAGES,
    PROCESSING_MESSAGE,
    createAdvisorRequestManager,
    formatSuccessMessage,
    formatUnsupportedMessage,
    mapErrorMessage,
    safeParseEnvelope,
  });
}));
