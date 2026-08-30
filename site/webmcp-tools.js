(function initializeLaxFinderWebMcp(root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.LaxFinderWebMcp = api;
  }
}(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';

  const SEARCH_TOOL_NAME = 'search_lacrosse_programs';
  const DETAILS_TOOL_NAME = 'get_program_details';
  const DEFAULT_RESULT_LIMIT = 20;
  const MAX_RESULT_LIMIT = 25;
  const MAX_TEXT_LENGTH = 120;
  const MAX_UNSUPPORTED_CRITERIA = 5;
  const SEARCH_INPUT_KEYS = Object.freeze([
    'gender',
    'division',
    'state',
    'academicTheme',
    'schoolName',
    'unsupportedCriteria',
    'limit',
  ]);
  const FILTER_KEYS = Object.freeze(['gender', 'division', 'state', 'academicTheme']);
  const registeredContexts = new WeakSet();

  const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  const cleanString = (value, label, { allowEmpty = true } = {}) => {
    if (typeof value !== 'string') {
      throw new TypeError(`${label} must be a string.`);
    }

    const cleaned = value.trim();
    if (!allowEmpty && !cleaned) {
      throw new RangeError(`${label} is required.`);
    }
    if (Array.from(cleaned).length > MAX_TEXT_LENGTH) {
      throw new RangeError(`${label} must be ${MAX_TEXT_LENGTH} characters or fewer.`);
    }
    if (/\p{Cc}/u.test(cleaned)) {
      throw new RangeError(`${label} contains unsupported control characters.`);
    }
    return cleaned;
  };

  const normalizeAllowedValues = (values) => {
    if (!isRecord(values)) {
      throw new TypeError('The Finder bridge returned invalid filter options.');
    }

    return Object.fromEntries(FILTER_KEYS.map((key) => {
      const options = Array.isArray(values[key]) ? values[key] : [];
      return [key, options.filter((value) => typeof value === 'string' && value.trim())];
    }));
  };

  const validateSearchInput = (input, bridge) => {
    if (!isRecord(input)) {
      throw new TypeError('search_lacrosse_programs requires an object input.');
    }

    const unknownKey = Object.keys(input).find((key) => !SEARCH_INPUT_KEYS.includes(key));
    if (unknownKey) {
      throw new TypeError(`Unsupported search parameter: ${unknownKey}.`);
    }

    const normalized = {};
    [...FILTER_KEYS, 'schoolName'].forEach((key) => {
      if (Object.hasOwn(input, key)) {
        normalized[key] = cleanString(input[key], key);
      }
    });

    if (Object.hasOwn(input, 'limit')) {
      if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > MAX_RESULT_LIMIT) {
        throw new RangeError(`limit must be an integer between 1 and ${MAX_RESULT_LIMIT}.`);
      }
      normalized.limit = input.limit;
    } else {
      normalized.limit = DEFAULT_RESULT_LIMIT;
    }

    if (Object.hasOwn(input, 'unsupportedCriteria')) {
      if (!Array.isArray(input.unsupportedCriteria)) {
        throw new TypeError('unsupportedCriteria must be an array of strings.');
      }
      if (input.unsupportedCriteria.length > MAX_UNSUPPORTED_CRITERIA) {
        throw new RangeError(`unsupportedCriteria may contain at most ${MAX_UNSUPPORTED_CRITERIA} items.`);
      }
      normalized.unsupportedCriteria = input.unsupportedCriteria.map((criterion, index) => (
        cleanString(criterion, `unsupportedCriteria[${index}]`, { allowEmpty: false })
      ));
    } else {
      normalized.unsupportedCriteria = [];
    }

    const allowedValues = normalizeAllowedValues(bridge.getAllowedValues(normalized));
    FILTER_KEYS.forEach((key) => {
      const value = normalized[key];
      if (value && !allowedValues[key].includes(value)) {
        throw new RangeError(`Unsupported ${key} value: ${value}.`);
      }
    });

    return Object.freeze(normalized);
  };

  const validateDetailsInput = (input) => {
    if (!isRecord(input)) {
      throw new TypeError('get_program_details requires an object input.');
    }

    const keys = Object.keys(input);
    const unknownKey = keys.find((key) => key !== 'programId');
    if (unknownKey) {
      throw new TypeError(`Unsupported program-details parameter: ${unknownKey}.`);
    }
    if (!Object.hasOwn(input, 'programId')) {
      throw new TypeError('programId is required.');
    }

    return Object.freeze({
      programId: cleanString(input.programId, 'programId', { allowEmpty: false }),
    });
  };

  const safeText = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

  const safeTextArray = (value) => (Array.isArray(value)
    ? value.map(safeText).filter(Boolean).slice(0, 100)
    : []);

  const safeUrl = (value) => {
    const text = safeText(value);
    if (!text) return null;
    try {
      const url = new URL(text);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
    } catch (_error) {
      return null;
    }
  };

  const finiteNumberOrNull = (value) => {
    const number = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(number) ? number : null;
  };

  const sanitizeProgramSummary = (program) => {
    if (!isRecord(program)) return null;
    const programId = safeText(program.programId);
    const school = safeText(program.school);
    if (!programId || !school) return null;

    return Object.freeze({
      programId,
      school,
      city: safeText(program.city),
      state: safeText(program.state),
      gender: safeText(program.gender),
      division: safeText(program.division),
      conference: safeText(program.conference),
      schoolType: safeText(program.schoolType),
      academicThemes: Object.freeze(safeTextArray(program.academicThemes)),
      teamUrl: safeUrl(program.teamUrl),
      admissionsUrl: safeUrl(program.admissionsUrl),
    });
  };

  const sanitizeAdmissions = (admissions) => {
    if (!isRecord(admissions)) return null;

    return Object.freeze({
      admissionRatePercent: finiteNumberOrNull(admissions.admissionRatePercent),
      sat25Total: finiteNumberOrNull(admissions.sat25Total),
      sat75Total: finiteNumberOrNull(admissions.sat75Total),
      act25: finiteNumberOrNull(admissions.act25),
      act75: finiteNumberOrNull(admissions.act75),
      averageNetPrice: finiteNumberOrNull(admissions.averageNetPrice),
      costOfAttendance: finiteNumberOrNull(admissions.costOfAttendance),
      tuitionInState: finiteNumberOrNull(admissions.tuitionInState),
      tuitionOutOfState: finiteNumberOrNull(admissions.tuitionOutOfState),
      sourceName: safeText(admissions.sourceName),
      sourceUrl: safeUrl(admissions.sourceUrl),
      dataYear: safeText(admissions.dataYear),
    });
  };

  const sanitizeProgramDetails = (details) => {
    if (!isRecord(details)) return null;
    const summary = sanitizeProgramSummary(details.program);
    if (!summary) return null;

    return Object.freeze({
      ...summary,
      popularMajors: Object.freeze(safeTextArray(details.program.popularMajors)),
      fourPlusOnePrograms: Object.freeze(safeTextArray(details.program.fourPlusOnePrograms)),
      admissions: sanitizeAdmissions(details.admissions),
      visibleDetailsOpened: details.visibleDetailsOpened === true,
    });
  };

  const toolInputProperties = (allowedValues) => ({
    gender: {
      type: 'string',
      enum: allowedValues.gender,
      description: 'Optional exact gender value supported by the current LaxFinder dataset.',
    },
    division: {
      type: 'string',
      enum: allowedValues.division,
      description: 'Optional exact division value supported by the current LaxFinder dataset.',
    },
    state: {
      type: 'string',
      enum: allowedValues.state,
      description: 'Optional exact state value supported by the current LaxFinder dataset.',
    },
    academicTheme: {
      type: 'string',
      enum: allowedValues.academicTheme,
      description: 'Optional exact academic theme supported by the current LaxFinder dataset.',
    },
    schoolName: {
      type: 'string',
      maxLength: MAX_TEXT_LENGTH,
      description: 'Optional school name search. LaxFinder resolves the best match using its existing school search behavior.',
    },
    unsupportedCriteria: {
      type: 'array',
      maxItems: MAX_UNSUPPORTED_CRITERIA,
      items: { type: 'string', minLength: 1, maxLength: MAX_TEXT_LENGTH },
      description: 'Criteria from the user request that cannot be mapped to authoritative LaxFinder filters. They are returned transparently and are not applied.',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_RESULT_LIMIT,
      default: DEFAULT_RESULT_LIMIT,
      description: `Maximum number of matching program summaries to return, up to ${MAX_RESULT_LIMIT}.`,
    },
  });

  const createToolDefinitions = (bridge) => {
    if (!bridge || typeof bridge.getAllowedValues !== 'function'
      || typeof bridge.searchPrograms !== 'function'
      || typeof bridge.getProgramDetails !== 'function') {
      throw new TypeError('A complete read-only LaxFinder bridge is required.');
    }

    const allowedValues = normalizeAllowedValues(bridge.getAllowedValues({}));

    const searchTool = {
      name: SEARCH_TOOL_NAME,
      description: 'Search authoritative LaxFinder college lacrosse program data and update the visible Finder map. Supported criteria are gender, division, state, academic theme, and school name. Enrollment, school size, invented regions, recruiting outcomes, and other unsupported criteria are never inferred.',
      inputSchema: {
        type: 'object',
        properties: toolInputProperties(allowedValues),
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const normalized = validateSearchInput(input, bridge);
        const result = bridge.searchPrograms(normalized);
        if (!isRecord(result) || !Array.isArray(result.programs)) {
          throw new TypeError('The Finder bridge returned an invalid search result.');
        }

        const totalMatches = Number(result.totalMatches);
        if (!Number.isInteger(totalMatches) || totalMatches < 0) {
          throw new TypeError('The Finder bridge returned an invalid match count.');
        }

        const programs = result.programs
          .map(sanitizeProgramSummary)
          .filter(Boolean)
          .slice(0, normalized.limit);

        return Object.freeze({
          appliedFilters: Object.freeze({
            gender: normalized.gender || null,
            division: normalized.division || null,
            state: normalized.state || null,
            academicTheme: normalized.academicTheme || null,
            schoolName: normalized.schoolName || null,
          }),
          resolvedSchoolName: safeText(result.resolvedSchoolName),
          unsupportedCriteria: Object.freeze([...normalized.unsupportedCriteria]),
          limitations: Object.freeze(normalized.unsupportedCriteria.length
            ? ['Unsupported criteria were not applied because LaxFinder does not have authoritative fields for them.']
            : []),
          totalMatches,
          returnedCount: programs.length,
          truncated: totalMatches > programs.length,
          visibleMapUpdated: result.visibleMapUpdated === true,
          programs: Object.freeze(programs),
        });
      },
    };

    const detailsTool = {
      name: DETAILS_TOOL_NAME,
      description: 'Get public-facing details for one LaxFinder lacrosse program by stable program ID and open the matching visible Finder detail panel. This read-only tool never follows team or admissions links.',
      inputSchema: {
        type: 'object',
        properties: {
          programId: {
            type: 'string',
            minLength: 1,
            maxLength: MAX_TEXT_LENGTH,
            description: 'The exact stable LaxFinder Program ID returned by search_lacrosse_programs.',
          },
        },
        required: ['programId'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const { programId } = validateDetailsInput(input);
        const details = sanitizeProgramDetails(bridge.getProgramDetails(programId));
        if (!details) {
          throw new RangeError(`No LaxFinder program was found for programId: ${programId}.`);
        }
        return details;
      },
    };

    return Object.freeze([Object.freeze(searchTool), Object.freeze(detailsTool)]);
  };

  const register = async ({ bridge, modelContext } = {}) => {
    const context = modelContext || (
      typeof document === 'object' && document
        ? document.modelContext
        : null
    );

    if (!context || typeof context.registerTool !== 'function') {
      return Object.freeze({ supported: false, registered: Object.freeze([]) });
    }
    if (registeredContexts.has(context)) {
      return Object.freeze({
        supported: true,
        alreadyRegistered: true,
        registered: Object.freeze([SEARCH_TOOL_NAME, DETAILS_TOOL_NAME]),
      });
    }

    const tools = createToolDefinitions(bridge);
    for (const tool of tools) {
      await context.registerTool(tool);
    }
    registeredContexts.add(context);

    return Object.freeze({
      supported: true,
      alreadyRegistered: false,
      registered: Object.freeze(tools.map((tool) => tool.name)),
    });
  };

  return Object.freeze({
    DEFAULT_RESULT_LIMIT,
    DETAILS_TOOL_NAME,
    MAX_RESULT_LIMIT,
    SEARCH_TOOL_NAME,
    createToolDefinitions,
    register,
    validateDetailsInput,
    validateSearchInput,
  });
}));
