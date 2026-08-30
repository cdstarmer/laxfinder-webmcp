'use strict';

const ALLOWED_FILTER_VALUES = Object.freeze({
  gender: Object.freeze(['Men', 'Women']),
  division: Object.freeze([
    'JC',
    'MCLA Division 1',
    'MCLA Division 2',
    'MCLA Division 3',
    'MCLA Independent',
    'NAIA',
    'NCAA D1',
    'NCAA D2',
    'NCAA D3',
    'WCLA Division 1',
    'WCLA Division 2',
  ]),
  state: Object.freeze([
    'Alabama',
    'Arizona',
    'Arkansas',
    'California',
    'Canada',
    'Colorado',
    'Connecticut',
    'Delaware',
    'District Of Columbia',
    'Florida',
    'Georgia',
    'Idaho',
    'Illinois',
    'Indiana',
    'Iowa',
    'Kansas',
    'Kentucky',
    'Louisiana',
    'Maine',
    'Maryland',
    'Massachusetts',
    'Michigan',
    'Minnesota',
    'Mississippi',
    'Missouri',
    'Montana',
    'Nebraska',
    'Nevada',
    'New Hampshire',
    'New Jersey',
    'New Mexico',
    'New York',
    'North Carolina',
    'North Dakota',
    'Ohio',
    'Oklahoma',
    'Oregon',
    'Pennsylvania',
    'Rhode Island',
    'South Carolina',
    'Tennessee',
    'Texas',
    'Utah',
    'Vermont',
    'Virginia',
    'Washington',
    'West Virginia',
    'Wisconsin',
    'Wyoming',
  ]),
  educationTheme: Object.freeze([
    'Agriculture & Natural Resources',
    'Arts & Design',
    'Business',
    'Business & Management',
    'Communications & Media',
    'Education',
    'Engineering & Technology',
    'Health Sciences',
    'Humanities',
    'Natural Sciences',
    'Social Sciences',
    'Trades & Applied Sciences',
  ]),
});

const CANONICAL_FILTERS = Object.freeze(Object.keys(ALLOWED_FILTER_VALUES));

const createAllowedFilterContext = () => Object.fromEntries(
  Object.entries(ALLOWED_FILTER_VALUES).map(([filter, values]) => [filter, [...values]]),
);

const isAllowedFilterValue = (filter, value) => (
  Object.hasOwn(ALLOWED_FILTER_VALUES, filter)
  && ALLOWED_FILTER_VALUES[filter].includes(value)
);

module.exports = {
  ALLOWED_FILTER_VALUES,
  CANONICAL_FILTERS,
  createAllowedFilterContext,
  isAllowedFilterValue,
};
