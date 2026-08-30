'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

delete process.env.OPENAI_API_KEY;

const webMcp = require('./site/webmcp-tools.js');

const ROOT = __dirname;
const PROGRAMS_PATH = path.join(ROOT, 'site', 'data', 'programs.csv');
const ADMISSIONS_PATH = path.join(ROOT, 'site', 'data', 'admissions.csv');
const INDEX_PATH = path.join(ROOT, 'site', 'index.html');
const APP_PATH = path.join(ROOT, 'site', 'app-wcla-batch-3.js');
const FIXTURE_PROGRAM_IDS = [
  'M-JC-0427',
  'M-MCLA-DIVISION-1-0449',
  'M-NCAA-D1-0054',
  'M-NCAA-D1-0058',
  'M-NCAA-D2-0090',
  'M-NCAA-D3-0195',
  'W-NAIA-1146',
  'W-NCAA-D2-0772',
  'W-NCAA-D2-0819',
  'W-NCAA-D3-0860',
  'W-WCLA-D1-0020',
  'W-WCLA-D1-0021',
];

const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n') {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  if (field || row.length) {
    row.push(field.replace(/\r$/, ''));
    rows.push(row);
  }

  const [headers, ...dataRows] = rows.filter((candidate) => candidate.some((value) => value !== ''));
  return {
    headers,
    records: dataRows.map((values) => Object.fromEntries(
      headers.map((header, index) => [header, values[index] || '']),
    )),
  };
};

const unique = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
const splitValues = (value) => String(value || '').split(/[;,]/).map((item) => item.trim()).filter(Boolean);

const toProgramSummary = (row) => ({
  programId: row['Program ID'],
  school: row.School,
  city: row.City,
  state: row.State,
  gender: row.Gender,
  division: row.Division,
  conference: row.Conference,
  schoolType: row['School Type'],
  academicThemes: splitValues(row['Academic Themes']),
  teamUrl: row['Team URL'],
  admissionsUrl: row['Admissions URL'],
  sourceWorkbook: 'must-not-escape',
  notes: 'must-not-escape',
});

const numberOrNull = (value) => {
  const number = Number.parseFloat(String(value || '').replace(/[$,%]/g, ''));
  return Number.isFinite(number) ? number : null;
};

const run = async () => {
  const programCsv = parseCsv(fs.readFileSync(PROGRAMS_PATH, 'utf8'));
  const admissionsCsv = parseCsv(fs.readFileSync(ADMISSIONS_PATH, 'utf8'));
  const programs = programCsv.records;
  const admissionsByProgramId = new Map();

  admissionsCsv.records.forEach((row) => {
    String(row.program_ids || '').split('|').map((id) => id.trim()).filter(Boolean)
      .forEach((id) => admissionsByProgramId.set(id, row));
  });

  assert.equal(programs.length, 12, 'The public repository must contain exactly 12 fixture programs.');
  assert.equal(admissionsCsv.records.length, 9, 'The public repository must contain exactly nine fixture admissions rows.');
  assert.deepEqual(
    programs.map((row) => row['Program ID']).sort(),
    FIXTURE_PROGRAM_IDS,
    'The fixture must contain only the reviewed program allowlist.',
  );
  assert.equal(new Set(programs.map((row) => row['Program ID'])).size, 12, 'Fixture program IDs must remain unique.');
  ['Source Workbook', 'Source Tab', 'Notes'].forEach((header) => {
    assert.equal(programCsv.headers.includes(header), false, `${header} must not be in the public runtime dataset.`);
  });
  ['scorecard_match_method', 'scorecard_match_score', 'admissions_notes', 'admissions_last_verified'].forEach((header) => {
    assert.equal(admissionsCsv.headers.includes(header), false, `${header} must not be in the public admissions dataset.`);
  });

  const uiState = {
    detailProgramId: null,
    mapUpdateCount: 0,
  };

  const bridge = {
    getAllowedValues(criteria = {}) {
      const divisionRows = criteria.gender
        ? programs.filter((row) => row.Gender === criteria.gender)
        : programs;
      return {
        gender: unique(programs.map((row) => row.Gender)),
        division: unique(divisionRows.map((row) => row.Division)),
        state: unique(programs.map((row) => row.State)),
        academicTheme: unique(programs.flatMap((row) => splitValues(row['Academic Themes']))),
      };
    },
    searchPrograms(criteria) {
      let matches = programs.filter((row) => (
        (!criteria.gender || row.Gender === criteria.gender)
        && (!criteria.division || row.Division === criteria.division)
        && (!criteria.state || row.State === criteria.state)
        && (!criteria.academicTheme || splitValues(row['Academic Themes']).includes(criteria.academicTheme))
      ));

      let resolvedSchoolName = null;
      if (criteria.schoolName) {
        const query = criteria.schoolName.toLocaleLowerCase();
        const matchedSchool = matches.find((row) => row.School.toLocaleLowerCase().includes(query));
        if (matchedSchool) {
          resolvedSchoolName = matchedSchool.School;
          matches = matches.filter((row) => row.School === matchedSchool.School);
        } else {
          matches = [];
        }
      }

      uiState.mapUpdateCount += 1;
      return {
        totalMatches: matches.length,
        resolvedSchoolName,
        visibleMapUpdated: true,
        programs: matches.map(toProgramSummary),
      };
    },
    getProgramDetails(programId) {
      const row = programs.find((candidate) => candidate['Program ID'] === programId);
      if (!row) return null;
      const admissions = admissionsByProgramId.get(programId);
      uiState.detailProgramId = programId;
      return {
        program: {
          ...toProgramSummary(row),
          popularMajors: splitValues(row['Popular Majors']),
          fourPlusOnePrograms: splitValues(row['4 + 1 Programs']),
        },
        admissions: admissions && admissions.scorecard_match_found.toLowerCase() === 'true' ? {
          admissionRatePercent: numberOrNull(admissions.admission_rate_pct),
          sat25Total: numberOrNull(admissions.sat_25_total),
          sat75Total: numberOrNull(admissions.sat_75_total),
          act25: numberOrNull(admissions.act_25),
          act75: numberOrNull(admissions.act_75),
          averageNetPrice: numberOrNull(admissions.avg_net_price),
          costOfAttendance: numberOrNull(admissions.cost_of_attendance),
          tuitionInState: numberOrNull(admissions.tuition_in_state),
          tuitionOutOfState: numberOrNull(admissions.tuition_out_of_state),
          sourceName: admissions.admissions_source_name,
          sourceUrl: admissions.admissions_source_url,
          dataYear: admissions.admissions_data_year,
          lastVerified: 'must-not-escape',
          matchMethod: 'must-not-escape',
        } : null,
        visibleDetailsOpened: true,
        sourceWorkbook: 'must-not-escape',
      };
    },
  };

  const unsupported = await webMcp.register({ bridge, modelContext: null });
  assert.deepEqual(unsupported, { supported: false, registered: [] }, 'Feature detection must fail safely.');

  const definitions = webMcp.createToolDefinitions(bridge);
  assert.deepEqual(definitions.map((tool) => tool.name), [
    'search_lacrosse_programs',
    'get_program_details',
  ]);
  definitions.forEach((tool) => {
    assert.equal(tool.annotations.readOnlyHint, true, `${tool.name} must be marked read-only.`);
    assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} must reject unknown parameters.`);
  });

  const registeredTools = [];
  const modelContext = {
    async registerTool(tool) {
      registeredTools.push(tool);
    },
  };
  const registration = await webMcp.register({ bridge, modelContext });
  assert.equal(registration.supported, true);
  assert.deepEqual(registration.registered, ['search_lacrosse_programs', 'get_program_details']);
  assert.deepEqual(registeredTools.map((tool) => tool.name), registration.registered);

  const duplicateRegistration = await webMcp.register({ bridge, modelContext });
  assert.equal(duplicateRegistration.alreadyRegistered, true, 'A page context must not register duplicates.');
  assert.equal(registeredTools.length, 2);

  const searchTool = registeredTools.find((tool) => tool.name === 'search_lacrosse_programs');
  const detailsTool = registeredTools.find((tool) => tool.name === 'get_program_details');
  const searchResult = await searchTool.execute({
    gender: 'Women',
    state: 'Colorado',
    academicTheme: 'Health Sciences',
    unsupportedCriteria: ['school enrollment or size'],
    limit: 3,
  });

  assert.equal(searchResult.totalMatches, 4, 'Tool count must agree with fixture Finder-equivalent filtering.');
  assert.equal(searchResult.returnedCount, 3);
  assert.equal(searchResult.truncated, true);
  assert.equal(searchResult.visibleMapUpdated, true);
  assert.equal(uiState.mapUpdateCount, 1, 'Search must invoke the visible-map bridge.');
  assert.deepEqual(searchResult.unsupportedCriteria, ['school enrollment or size']);
  searchResult.programs.forEach((program) => {
    assert.equal(Object.hasOwn(program, 'sourceWorkbook'), false);
    assert.equal(Object.hasOwn(program, 'notes'), false);
  });

  const schoolResult = await searchTool.execute({ schoolName: 'Colorado Mesa', limit: 25 });
  assert.equal(schoolResult.totalMatches, 2, 'School-name lookup must return both Colorado Mesa fixture programs.');
  assert.equal(schoolResult.resolvedSchoolName, 'Colorado Mesa University');

  const zeroResult = await searchTool.execute({ gender: 'Women', state: 'Arizona', academicTheme: 'Health Sciences' });
  assert.equal(zeroResult.totalMatches, 0, 'A supported zero-result combination must remain deterministic.');
  assert.equal(zeroResult.returnedCount, 0);

  const boundedResult = await searchTool.execute({ limit: 5 });
  assert.equal(boundedResult.totalMatches, 12);
  assert.equal(boundedResult.returnedCount, 5);
  assert.equal(boundedResult.programs.length, 5);
  assert.equal(boundedResult.truncated, true);

  await assert.rejects(() => searchTool.execute({ region: 'Midwest' }), /Unsupported search parameter/);
  await assert.rejects(() => searchTool.execute({ gender: 'Unknown' }), /Unsupported gender value/);
  await assert.rejects(() => searchTool.execute({ limit: 26 }), /limit must be an integer/);
  await assert.rejects(() => searchTool.execute({ unsupportedCriteria: 'small school' }), /must be an array/);
  await assert.rejects(() => searchTool.execute({ schoolName: `Bad${String.fromCharCode(0)}Name` }), /control characters/);

  const detailProgramId = 'W-NCAA-D2-0772';
  const detailsResult = await detailsTool.execute({ programId: detailProgramId });
  assert.equal(detailsResult.programId, detailProgramId);
  assert.equal(detailsResult.school, 'Colorado Mesa University');
  assert.equal(detailsResult.visibleDetailsOpened, true);
  assert.equal(uiState.detailProgramId, detailProgramId, 'Details must invoke the visible-detail bridge.');
  assert.equal(Object.hasOwn(detailsResult, 'sourceWorkbook'), false);
  assert.equal(Object.hasOwn(detailsResult, 'notes'), false);
  assert.equal(Object.hasOwn(detailsResult.admissions || {}, 'matchMethod'), false);
  assert.equal(Object.hasOwn(detailsResult.admissions || {}, 'lastVerified'), false);
  assert.equal(detailsResult.admissions?.sourceName, 'College Scorecard API');
  assert.equal(detailsResult.admissions?.sourceUrl, null, 'Scheme-less CSV URLs must not escape URL validation.');
  await assert.rejects(() => detailsTool.execute({ programId: 'NOT-A-PROGRAM' }), /No LaxFinder program was found/);
  await assert.rejects(() => detailsTool.execute({ programId: detailProgramId, openUrl: true }), /Unsupported program-details parameter/);

  const indexHtml = fs.readFileSync(INDEX_PATH, 'utf8');
  const appSource = fs.readFileSync(APP_PATH, 'utf8');
  assert.ok(indexHtml.indexOf('webmcp-tools.js') < indexHtml.indexOf('app-wcla-batch-3.js'), 'WebMCP module must load before Finder initialization.');
  assert.match(appSource, /renderPrograms\(matchingPrograms/);
  assert.match(appSource, /openDetails\(schoolGroup\)/);
  assert.match(appSource, /installWebMcpBridge\(\)/);

  const frontendSource = fs.readdirSync(path.join(ROOT, 'site'))
    .filter((name) => name.endsWith('.js') || name.endsWith('.html'))
    .map((name) => fs.readFileSync(path.join(ROOT, 'site', name), 'utf8'))
    .join('\n');
  assert.doesNotMatch(frontendSource, /sk-[A-Za-z0-9_-]{20,}/);
  assert.doesNotMatch(frontendSource, /OPENAI_API_KEY\s*[:=]\s*['"][^'"]+/);

  console.log('WebMCP contract tests: PASS');
  console.log('Registered read-only tools: 2/2');
  console.log('Women + Colorado + Health Sciences matches: 4');
  console.log('Colorado Mesa school-name matches: 2');
  console.log('Supported zero-result search: PASS');
  console.log('Search result cap: 25');
  console.log('Sanitized fixture program records: 12');
  console.log('Sanitized fixture admissions rows: 9');
  console.log('OpenAI API key required: no');
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
