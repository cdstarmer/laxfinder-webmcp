'use strict';

const assert = require('node:assert/strict');

process.env.ADVISOR_MOCK_MODE = 'true';
process.env.ADVISOR_LIVE_MODE = 'false';
process.env.ADVISOR_ALLOWED_ORIGINS = 'http://127.0.0.1:4174';
delete process.env.OPENAI_API_KEY;

let externalCallCount = 0;
global.fetch = async () => {
  externalCallCount += 1;
  throw new Error('External calls are prohibited during public demo validation.');
};

const { handler, ERROR_CODES } = require('./netlify/functions/advisor.js');
const { validateAdvisorResponse } = require('./advisor-translation.js');

const invoke = async (prompt, currentFilters = null) => {
  const response = await handler({
    httpMethod: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://127.0.0.1:4174',
    },
    body: JSON.stringify({ prompt, currentFilters, sessionId: null }),
    isBase64Encoded: false,
  });

  return {
    statusCode: response.statusCode,
    body: JSON.parse(response.body),
  };
};

const assertValidResponse = (result) => {
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.ok, true);
  assert.equal(validateAdvisorResponse(result.body.advisorResponse).valid, true);
  return result.body.advisorResponse;
};

const run = async () => {
  const womenColorado = assertValidResponse(await invoke('Women’s programs in Colorado'));
  assert.equal(womenColorado.filters.gender.value, 'Women');
  assert.equal(womenColorado.filters.state.value, 'Colorado');

  const mensMcla = assertValidResponse(await invoke("Men's MCLA Division 1 programs"));
  assert.equal(mensMcla.filters.gender.value, 'Men');
  assert.equal(mensMcla.filters.division.value, 'MCLA Division 1');

  for (const removedExample of [
    'Schools with Health Sciences',
    'Small warm-weather schools near home',
    'Show me MCLA programs',
  ]) {
    const result = await invoke(removedExample);
    assert.equal(result.statusCode, 400);
    assert.equal(result.body.error.code, ERROR_CODES.DEMO_CUSTOM_PROMPT);
  }

  const customFilters = {
    gender: 'Women',
    division: null,
    state: 'Colorado',
    educationTheme: null,
  };
  const custom = await invoke('Find schools with architecture', customFilters);
  assert.equal(custom.statusCode, 400);
  assert.equal(custom.body.ok, false);
  assert.equal(custom.body.error.code, ERROR_CODES.DEMO_CUSTOM_PROMPT);
  assert.equal(
    custom.body.error.message,
    'Custom Advisor searches are coming soon. For now, try one of the suggested searches or continue exploring with the Finder filters.',
  );

  assert.equal(externalCallCount, 0);
  console.log('Public demo contract tests: PASS');
  console.log('Approved visible natural-language prompts: 2/2');
  console.log('Removed example fallbacks: 3/3');
  console.log('Custom-prompt fallback: PASS');
  console.log('External/OpenAI calls: 0');
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
