(function initializeFinderAdvisorAdapter(root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.LaxFinderFinderAdvisorAdapter = api;
  }
}(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';

  const FINDER_FILTER_KEYS = Object.freeze(['gender', 'division', 'state', 'academicTheme']);

  const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  const cloneFilters = (filters) => Object.fromEntries(
    FINDER_FILTER_KEYS.map((key) => [key, typeof filters[key] === 'string' ? filters[key] : '']),
  );

  const classifyOperations = (previousFilters, currentFilters, patch) => {
    const operations = { applied: [], changed: [], removed: [], preserved: [] };

    FINDER_FILTER_KEYS.forEach((key) => {
      if (!Object.hasOwn(patch, key)) {
        operations.preserved.push(key);
        return;
      }

      const previousValue = previousFilters[key];
      const currentValue = currentFilters[key];

      if (previousValue === currentValue) {
        operations.preserved.push(key);
      } else if (!previousValue && currentValue) {
        operations.applied.push(key);
      } else if (previousValue && !currentValue) {
        operations.removed.push(key);
      } else {
        operations.changed.push(key);
      }
    });

    return operations;
  };

  const createFinderAdvisorAdapter = ({
    getCurrentFilters,
    getAllowedValues,
    commitFilterPatch,
    clearFilters,
  } = {}) => {
    if (
      typeof getCurrentFilters !== 'function'
      || typeof getAllowedValues !== 'function'
      || typeof commitFilterPatch !== 'function'
      || typeof clearFilters !== 'function'
    ) {
      throw new TypeError('Finder adapter dependencies are required.');
    }

    const validatePatch = (patch) => {
      if (!isRecord(patch)) {
        throw new TypeError('A filter patch object is required.');
      }

      const unknownKeys = Object.keys(patch).filter((key) => !FINDER_FILTER_KEYS.includes(key));
      if (unknownKeys.length) {
        throw new TypeError(`Unsupported Finder filter key: ${unknownKeys[0]}.`);
      }

      const previousFilters = cloneFilters(getCurrentFilters());
      const proposedFilters = { ...previousFilters };

      Object.entries(patch).forEach(([key, value]) => {
        if (typeof value !== 'string') {
          throw new TypeError(`Finder filter ${key} must be a string.`);
        }
        proposedFilters[key] = value;
      });

      Object.entries(patch).forEach(([key, value]) => {
        const allowedValues = getAllowedValues(key, proposedFilters);
        if (!Array.isArray(allowedValues) || (value !== '' && !allowedValues.includes(value))) {
          throw new RangeError(`Unsupported value for Finder filter ${key}.`);
        }
      });

      return { previousFilters, proposedFilters };
    };

    const applyFilterPatch = (patch) => {
      const { previousFilters, proposedFilters } = validatePatch(patch);
      const commitResult = commitFilterPatch({ ...patch });
      const currentFilters = cloneFilters(getCurrentFilters());

      const didCommitExactly = FINDER_FILTER_KEYS.every(
        (key) => currentFilters[key] === proposedFilters[key],
      );
      if (!didCommitExactly) {
        throw new Error('Finder rejected the proposed filter state.');
      }

      return Object.freeze({
        previousFilters: Object.freeze(previousFilters),
        currentFilters: Object.freeze(currentFilters),
        matchingCount: Number.isFinite(commitResult?.matchingCount)
          ? commitResult.matchingCount
          : null,
        operations: Object.freeze(Object.fromEntries(
          Object.entries(classifyOperations(previousFilters, currentFilters, patch))
            .map(([group, keys]) => [group, Object.freeze(keys)]),
        )),
      });
    };

    const reset = () => clearFilters();

    return Object.freeze({
      applyFilterPatch,
      clearFilters: reset,
      getCurrentFilters: () => cloneFilters(getCurrentFilters()),
    });
  };

  return Object.freeze({ FINDER_FILTER_KEYS, createFinderAdvisorAdapter });
}));
