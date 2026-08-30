'use strict';

const { validateAdvisorResponse } = require('../../advisor-translation.js');
const {
  ALLOWED_FILTER_VALUES,
  CANONICAL_FILTERS,
  isAllowedFilterValue,
} = require('./advisor-filter-reference.js');

const ACTION_GROUPS = Object.freeze(['applied', 'changed', 'removed', 'preserved']);
const TOP_LEVEL_FIELDS = Object.freeze([
  'version',
  'clearAll',
  'filters',
  'unsupported',
  'clarification',
  'actionsTaken',
]);

const filterChangeSchema = (values) => ({
  anyOf: [
    {
      type: 'object',
      properties: {
        operation: { type: 'string', enum: ['preserve'] },
        value: { type: 'null' },
      },
      required: ['operation', 'value'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        operation: { type: 'string', enum: ['clear'] },
        value: { type: 'null' },
      },
      required: ['operation', 'value'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        operation: { type: 'string', enum: ['set'] },
        value: { type: 'string', enum: values },
      },
      required: ['operation', 'value'],
      additionalProperties: false,
    },
  ],
});

const stringArraySchema = () => ({ type: 'array', items: { type: 'string' } });

const ADVISOR_RESPONSE_JSON_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    version: { type: 'string', enum: ['1.0'] },
    clearAll: { type: 'boolean' },
    filters: {
      type: 'object',
      properties: Object.fromEntries(
        CANONICAL_FILTERS.map((filter) => [
          filter,
          filterChangeSchema(ALLOWED_FILTER_VALUES[filter]),
        ]),
      ),
      required: [...CANONICAL_FILTERS],
      additionalProperties: false,
    },
    unsupported: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterion: { type: 'string' },
          requestedValue: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
          },
          reason: { type: 'string' },
        },
        required: ['criterion', 'requestedValue', 'reason'],
        additionalProperties: false,
      },
    },
    clarification: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          properties: {
            question: { type: 'string' },
            options: stringArraySchema(),
          },
          required: ['question', 'options'],
          additionalProperties: false,
        },
      ],
    },
    actionsTaken: {
      type: 'object',
      properties: Object.fromEntries(
        ACTION_GROUPS.map((group) => [group, stringArraySchema()]),
      ),
      required: [...ACTION_GROUPS],
      additionalProperties: false,
    },
  },
  required: [...TOP_LEVEL_FIELDS],
  additionalProperties: false,
});

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const hasExactKeys = (value, expectedKeys) => (
  isRecord(value)
  && Object.keys(value).length === expectedKeys.length
  && expectedKeys.every((key) => Object.hasOwn(value, key))
);

const validateStructuredAdvisorResponse = (response) => {
  const acceptedValidation = validateAdvisorResponse(response);
  const errors = [...acceptedValidation.errors];

  if (!hasExactKeys(response, TOP_LEVEL_FIELDS)) {
    errors.push('Advisor response must contain only the required top-level fields.');
  }

  if (!hasExactKeys(response?.filters, CANONICAL_FILTERS)) {
    errors.push('filters must contain exactly the four canonical filter properties.');
  } else {
    CANONICAL_FILTERS.forEach((filter) => {
      const change = response.filters[filter];
      if (!hasExactKeys(change, ['operation', 'value'])) {
        errors.push(`filters.${filter} must contain only operation and value.`);
        return;
      }

      if (change.operation === 'set' && !isAllowedFilterValue(filter, change.value)) {
        errors.push(`filters.${filter}.value is not an allowed production value.`);
      }

      if (change.operation !== 'set' && change.value !== null) {
        errors.push(`filters.${filter}.value must be null for preserve or clear.`);
      }
    });
  }

  if (Array.isArray(response?.unsupported)) {
    response.unsupported.forEach((item, index) => {
      if (!hasExactKeys(item, ['criterion', 'requestedValue', 'reason'])) {
        errors.push(`unsupported[${index}] must contain exactly criterion, requestedValue, and reason.`);
      }
    });
  }

  if (
    response?.clarification !== null
    && !hasExactKeys(response?.clarification, ['question', 'options'])
  ) {
    errors.push('clarification must be null or contain exactly question and options.');
  }

  if (!hasExactKeys(response?.actionsTaken, ACTION_GROUPS)) {
    errors.push('actionsTaken must contain exactly applied, changed, removed, and preserved.');
  }

  return { valid: errors.length === 0, errors };
};

module.exports = {
  ADVISOR_RESPONSE_JSON_SCHEMA,
  validateStructuredAdvisorResponse,
};
