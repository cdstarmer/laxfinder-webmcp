(function initializeAdvisorTranslation(root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.LaxFinderAdvisorTranslation = api;
  }
}(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';

  const CONTRACT_VERSION = '1.0';

  const FILTER_OPERATIONS = Object.freeze({
    PRESERVE: 'preserve',
    SET: 'set',
    CLEAR: 'clear',
  });

  // Only filters exposed by the production Finder are supported here.
  const SUPPORTED_FILTER_MAPPING = Object.freeze({
    gender: Object.freeze({ finderKey: 'gender', label: 'Gender' }),
    division: Object.freeze({ finderKey: 'division', label: 'Division' }),
    state: Object.freeze({ finderKey: 'state', label: 'State' }),
    educationTheme: Object.freeze({ finderKey: 'academicTheme', label: 'Academic theme' }),
  });

  const ACTION_GROUPS = Object.freeze(['applied', 'changed', 'removed', 'preserved']);

  const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  const createEmptyActionsTaken = () => ({
    applied: [],
    changed: [],
    removed: [],
    preserved: [],
  });

  const createPreserveFilters = () => Object.fromEntries(
    Object.keys(SUPPORTED_FILTER_MAPPING).map((canonicalKey) => [
      canonicalKey,
      { operation: FILTER_OPERATIONS.PRESERVE, value: null },
    ]),
  );

  const createEmptyAdvisorResponse = () => ({
    version: CONTRACT_VERSION,
    clearAll: false,
    filters: createPreserveFilters(),
    unsupported: [],
    clarification: null,
    actionsTaken: createEmptyActionsTaken(),
  });

  const validateUnsupported = (unsupported, errors) => {
    if (!Array.isArray(unsupported)) {
      errors.push('unsupported must be an array.');
      return;
    }

    unsupported.forEach((item, index) => {
      if (!isRecord(item)) {
        errors.push(`unsupported[${index}] must be an object.`);
        return;
      }

      if (typeof item.criterion !== 'string' || !item.criterion.trim()) {
        errors.push(`unsupported[${index}].criterion must be a non-empty string.`);
      }

      if (
        item.requestedValue !== undefined
        && item.requestedValue !== null
        && typeof item.requestedValue !== 'string'
      ) {
        errors.push(`unsupported[${index}].requestedValue must be a string or null.`);
      }

      if (item.reason !== undefined && typeof item.reason !== 'string') {
        errors.push(`unsupported[${index}].reason must be a string when provided.`);
      }
    });
  };

  const validateClarification = (clarification, errors) => {
    if (clarification === null) {
      return;
    }

    if (!isRecord(clarification)) {
      errors.push('clarification must be an object or null.');
      return;
    }

    if (typeof clarification.question !== 'string' || !clarification.question.trim()) {
      errors.push('clarification.question must be a non-empty string.');
    }

    if (
      !Array.isArray(clarification.options)
      || clarification.options.some((option) => typeof option !== 'string' || !option.trim())
    ) {
      errors.push('clarification.options must be an array of non-empty strings.');
    }
  };

  const validateActionsTaken = (actionsTaken, errors) => {
    if (!isRecord(actionsTaken)) {
      errors.push('actionsTaken must be an object.');
      return;
    }

    ACTION_GROUPS.forEach((group) => {
      if (
        !Array.isArray(actionsTaken[group])
        || actionsTaken[group].some((item) => typeof item !== 'string' || !item.trim())
      ) {
        errors.push(`actionsTaken.${group} must be an array of non-empty strings.`);
      }
    });
  };

  const validateFilters = (filters, clearAll, errors) => {
    if (!isRecord(filters)) {
      errors.push('filters must be an object.');
      return;
    }

    const unknownFilters = Object.keys(filters).filter(
      (canonicalKey) => !Object.hasOwn(SUPPORTED_FILTER_MAPPING, canonicalKey),
    );

    unknownFilters.forEach((canonicalKey) => {
      errors.push(`Unsupported filter property: ${canonicalKey}.`);
    });

    Object.entries(filters).forEach(([canonicalKey, change]) => {
      if (!Object.hasOwn(SUPPORTED_FILTER_MAPPING, canonicalKey)) {
        return;
      }

      if (!isRecord(change)) {
        errors.push(`filters.${canonicalKey} must be an object.`);
        return;
      }

      if (!Object.values(FILTER_OPERATIONS).includes(change.operation)) {
        errors.push(`filters.${canonicalKey}.operation must be preserve, set, or clear.`);
        return;
      }

      if (change.operation === FILTER_OPERATIONS.SET) {
        if (typeof change.value !== 'string' || !change.value.trim()) {
          errors.push(`filters.${canonicalKey}.value must be a non-empty string for set.`);
        }
      } else if (change.value !== undefined && change.value !== null && change.value !== '') {
        errors.push(`filters.${canonicalKey}.value must be null or empty unless operation is set.`);
      }

      if (clearAll && change.operation !== FILTER_OPERATIONS.PRESERVE) {
        errors.push(`filters.${canonicalKey} must be preserved when clearAll is true.`);
      }
    });
  };

  const validateAdvisorResponse = (response) => {
    const errors = [];

    if (!isRecord(response)) {
      return { valid: false, errors: ['Advisor response must be an object.'] };
    }

    if (response.version !== CONTRACT_VERSION) {
      errors.push(`version must be ${CONTRACT_VERSION}.`);
    }

    if (typeof response.clearAll !== 'boolean') {
      errors.push('clearAll must be a boolean.');
    }

    validateFilters(response.filters, response.clearAll === true, errors);
    validateUnsupported(response.unsupported, errors);
    validateClarification(response.clarification, errors);
    validateActionsTaken(response.actionsTaken, errors);

    return { valid: errors.length === 0, errors };
  };

  const cloneUnsupported = (unsupported) => unsupported.map((item) => ({
    criterion: item.criterion.trim(),
    requestedValue: typeof item.requestedValue === 'string' ? item.requestedValue.trim() : null,
    reason: typeof item.reason === 'string' ? item.reason.trim() : '',
  }));

  const cloneActionsTaken = (actionsTaken) => Object.fromEntries(
    ACTION_GROUPS.map((group) => [group, actionsTaken[group].map((item) => item.trim())]),
  );

  const freezeActionsTaken = (actionsTaken) => Object.freeze(Object.fromEntries(
    ACTION_GROUPS.map((group) => [group, Object.freeze([...actionsTaken[group]])]),
  ));

  // Pure translation: validates and produces a Finder-facing plan without side effects.
  const translateAdvisorResponse = (response) => {
    const validation = validateAdvisorResponse(response);

    if (!validation.valid) {
      return Object.freeze({
        contractVersion: CONTRACT_VERSION,
        valid: false,
        errors: Object.freeze([...validation.errors]),
        clearAll: false,
        finderFilterPatch: Object.freeze({}),
        preservedFilters: Object.freeze([]),
        unsupported: Object.freeze([]),
        clarification: null,
        actionsTaken: freezeActionsTaken(createEmptyActionsTaken()),
      });
    }

    const finderFilterPatch = {};
    const preservedFilters = [];

    Object.entries(SUPPORTED_FILTER_MAPPING).forEach(([canonicalKey, mapping]) => {
      const change = response.filters[canonicalKey]
        || { operation: FILTER_OPERATIONS.PRESERVE, value: null };

      if (change.operation === FILTER_OPERATIONS.SET) {
        finderFilterPatch[mapping.finderKey] = change.value.trim();
      } else if (change.operation === FILTER_OPERATIONS.CLEAR) {
        finderFilterPatch[mapping.finderKey] = '';
      } else {
        preservedFilters.push(canonicalKey);
      }
    });

    const clarification = response.clarification === null
      ? null
      : Object.freeze({
        question: response.clarification.question.trim(),
        options: Object.freeze(response.clarification.options.map((option) => option.trim())),
      });

    return Object.freeze({
      contractVersion: CONTRACT_VERSION,
      valid: true,
      errors: Object.freeze([]),
      clearAll: response.clearAll,
      finderFilterPatch: Object.freeze(finderFilterPatch),
      preservedFilters: Object.freeze(preservedFilters),
      unsupported: Object.freeze(cloneUnsupported(response.unsupported).map(Object.freeze)),
      clarification,
      actionsTaken: freezeActionsTaken(cloneActionsTaken(response.actionsTaken)),
    });
  };

  const validateTranslationPlan = (plan) => {
    if (!isRecord(plan) || plan.valid !== true || plan.contractVersion !== CONTRACT_VERSION) {
      return false;
    }

    if (typeof plan.clearAll !== 'boolean' || !isRecord(plan.finderFilterPatch)) {
      return false;
    }

    const allowedFinderKeys = new Set(
      Object.values(SUPPORTED_FILTER_MAPPING).map((mapping) => mapping.finderKey),
    );
    const patchIsSafe = Object.entries(plan.finderFilterPatch).every(
      ([finderKey, value]) => allowedFinderKeys.has(finderKey) && typeof value === 'string',
    );

    return patchIsSafe && (!plan.clearAll || Object.keys(plan.finderFilterPatch).length === 0);
  };

  // Explicit execution boundary. Translation alone never changes Finder state.
  // A future Finder-owned adapter must implement these methods using authoritative Finder logic.
  const applyTranslationPlan = (plan, finderAdapter) => {
    if (!validateTranslationPlan(plan)) {
      throw new TypeError('A valid translation plan is required.');
    }

    if (!isRecord(finderAdapter)) {
      throw new TypeError('A Finder adapter is required.');
    }

    if (plan.clearAll) {
      if (typeof finderAdapter.clearFilters !== 'function') {
        throw new TypeError('Finder adapter must provide clearFilters().');
      }

      return finderAdapter.clearFilters();
    }

    if (Object.keys(plan.finderFilterPatch).length === 0) {
      return undefined;
    }

    if (typeof finderAdapter.applyFilterPatch !== 'function') {
      throw new TypeError('Finder adapter must provide applyFilterPatch().');
    }

    return finderAdapter.applyFilterPatch({ ...plan.finderFilterPatch });
  };

  return Object.freeze({
    CONTRACT_VERSION,
    FILTER_OPERATIONS,
    SUPPORTED_FILTER_MAPPING,
    createEmptyAdvisorResponse,
    validateAdvisorResponse,
    translateAdvisorResponse,
    applyTranslationPlan,
  });
}));
