const CSV_PATH = `data/programs.csv?v=${Date.now()}`;
const ADMISSIONS_CSV_PATH = `data/admissions.csv?v=${Date.now()}`;

const fields = {
  id: 'Program ID',
  gender: 'Gender',
  sourceWorkbook: 'Source Workbook',
  sourceTab: 'Source Tab',
  school: 'School',
  cityState: 'City and State',
  city: 'City',
  state: 'State',
  schoolType: 'School Type',
  conference: 'Conference',
  division: 'Division',
  admissionsUrl: 'Admissions URL',
  teamUrl: 'Team URL',
  popularMajors: 'Popular Majors',
  fourPlusOne: '4 + 1 Programs',
  latitude: 'Latitude',
  longitude: 'Longitude',
  notes: 'Notes',
  academicThemes: 'Academic Themes',
};

const US_VIEW = {
  center: [39.5, -98.35],
  zoom: 4,
};

const map = L.map('map', {
  center: US_VIEW.center,
  zoom: US_VIEW.zoom,
  minZoom: 3,
  zoomControl: true,
});

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 18,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

const markers = L.markerClusterGroup({
  chunkedLoading: true,
  maxClusterRadius: 48,
  chunkProgress: (processed, total) => {
    if (processed === total) {
      requestAnimationFrame(updateMarkerLabels);
    }
  },
});

let allPrograms = [];
let admissionsByProgramId = new Map();

const refreshMapSize = () => {
  requestAnimationFrame(() => {
    map.invalidateSize();
  });
};

const detailsPanel = document.querySelector('#details-panel');
const detailsContent = document.querySelector('#details-content');
const detailsClose = document.querySelector('#details-close');
const filterControls = {
  gender: document.querySelector('#filter-gender'),
  division: document.querySelector('#filter-division'),
  state: document.querySelector('#filter-state'),
  academicTheme: document.querySelector('#filter-academic-theme'),
};
const clearFiltersButton = document.querySelector('#clear-filters');
const filterPanel = document.querySelector('.filter-panel');
const filterToggle = document.querySelector('#filter-toggle');
const desktopFilterToggle = document.querySelector('#desktop-filter-toggle');
const closeFiltersButton = document.querySelector('#close-filters');
const desktopCloseFiltersButton = document.querySelector('#desktop-close-filters');
const filterCount = document.querySelector('#filter-count');
const mobileFilterCount = document.querySelector('#mobile-filter-count');
const desktopFilterCount = document.querySelector('#desktop-filter-count');
const emptyState = document.querySelector('#empty-state');
const schoolSearchInput = document.querySelector('#school-search-input');
const schoolSuggestions = document.querySelector('#school-suggestions');
let selectedSchoolKey = '';
let lastTrackedFilters = null;
let lastMatchingProgramCount = 0;
let markerLabelRecords = [];
let persistentLabelTooltips = new Set();
let advisorUi = null;
let advisorRequestManager = null;
let finderAdvisorAdapter = null;

const repairDisplayEncoding = (value) => String(value || '')
  .replace(/\u00e2\u20ac\u201c/g, '\u2013');

const clean = (value) => repairDisplayEncoding(value).trim();

const removeEmptyParams = (params) => Object.fromEntries(
  Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''),
);

function trackFinderEvent(eventName, params = {}) {
  try {
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, removeEmptyParams(params));
    }
  } catch (error) {
    // Analytics must never break Finder behavior.
  }
}

const fallback = (value) => {
  const text = clean(value);
  return text || 'Not listed';
};

const isValidUrl = (value) => {
  const text = clean(value);

  if (!text) {
    return false;
  }

  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

const escapeHtml = (value) => clean(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const normalizeText = (value) => clean(value)
  .toLowerCase()
  .replace(/[‐‑‒–—―-]/g, ' ')
  .replace(/[^\w\s]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const normalizeSchoolText = (value) => clean(value)
  .toLowerCase()
  .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015-]/g, ' ')
  .replace(/[^\w\s]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const normalizedSchoolName = (program) => {
  const school = normalizeSchoolText(program[fields.school]);
  const city = normalizeSchoolText(program[fields.city]);

  if (city && school.endsWith(` ${city}`)) {
    return school.slice(0, -city.length).trim();
  }

  return school;
};

const locationText = (program) => {
  const city = clean(program[fields.city]);
  const state = clean(program[fields.state]);
  const cityState = clean(program[fields.cityState]);

  if (city && state) {
    return `${city}, ${state}`;
  }

  return cityState || [city, state].filter(Boolean).join(', ');
};

const programLine = (program) => [
  fallback(program[fields.gender]),
  fallback(program[fields.division]),
  fallback(program[fields.conference]),
].join(' - ');

const firstValue = (programs, fieldName) => {
  const found = programs.find((program) => clean(program[fieldName]));
  return found ? found[fieldName] : '';
};

const firstValidUrl = (programs, fieldName) => {
  const found = programs.find((program) => isValidUrl(program[fieldName]));
  return found ? clean(found[fieldName]) : '';
};

const academicThemesForProgram = (program) => clean(program[fields.academicThemes])
  .split(/[;,]/)
  .map((theme) => clean(theme))
  .filter(Boolean);

const formatNumber = (value) => new Intl.NumberFormat('en-US').format(value);

const formatProgramCount = (count) => `${count} available lacrosse program${count === 1 ? '' : 's'}`;

const parseAdmissionsNumber = (value) => {
  const number = Number.parseFloat(clean(value).replace(/[$,%]/g, ''));
  return Number.isFinite(number) ? number : null;
};

const formatAdmissionsPercent = (value) => {
  const number = parseAdmissionsNumber(value);
  return number === null ? '' : `${number.toFixed(1)}%`;
};

const formatAdmissionsMoney = (value) => {
  const number = parseAdmissionsNumber(value);
  return number === null ? '' : `$${formatNumber(Math.round(number))}`;
};

const formatAdmissionsRange = (low, high) => {
  const lowNumber = parseAdmissionsNumber(low);
  const highNumber = parseAdmissionsNumber(high);

  if (lowNumber === null || highNumber === null) {
    return '';
  }

  return `${Math.round(lowNumber)}&ndash;${Math.round(highNumber)}`;
};

const linkHtml = (url, label) => {
  if (!isValidUrl(url)) {
    return '';
  }

  return `<a class="details-link" href="${escapeHtml(url)}" target="_blank" rel="noopener">${label}</a>`;
};

const teamLinkHtml = (program, schoolName) => {
  const teamUrl = clean(program[fields.teamUrl]);

  if (!isValidUrl(teamUrl)) {
    return '';
  }

  return `
    <a
      class="details-link"
      href="${escapeHtml(teamUrl)}"
      target="_blank"
      rel="noopener"
      data-analytics-event="team_website_clicked"
      data-school-name="${escapeHtml(schoolName)}"
      data-gender="${escapeHtml(program[fields.gender])}"
      data-division="${escapeHtml(program[fields.division])}"
      data-conference="${escapeHtml(program[fields.conference])}"
      data-team-url="${escapeHtml(teamUrl)}"
      data-program-id="${escapeHtml(program[fields.id])}"
    >Team URL</a>
  `;
};

const admissionsActionHtml = (url, program, schoolName) => {
  const safeUrl = clean(url);
  const link = isValidUrl(safeUrl) ? `
    <a
      class="details-link"
      href="${escapeHtml(safeUrl)}"
      target="_blank"
      rel="noopener"
      data-analytics-event="admissions_link_clicked"
      data-school-name="${escapeHtml(schoolName)}"
      data-program-id="${escapeHtml(program?.[fields.id])}"
      data-gender="${escapeHtml(program?.[fields.gender])}"
      data-division="${escapeHtml(program?.[fields.division])}"
      data-state="${escapeHtml(program?.[fields.state])}"
      data-conference="${escapeHtml(program?.[fields.conference])}"
    >Admissions URL</a>
  ` : '';

  return `
    <div class="school-actions">
      ${link || '<span class="action-empty">Admissions link not available yet.</span>'}
    </div>
  `;
};

const detailItem = (label, value) => `
  <div>
    <dt>${label}</dt>
    <dd>${escapeHtml(fallback(value))}</dd>
  </div>
`;

const splitListValues = (value) => clean(value)
  .split(/[;,]/)
  .map((item) => clean(item))
  .filter(Boolean);

const popularMajorsHtml = (value) => {
  const majors = splitListValues(value);

  return `
    <div>
      <dt>Popular Majors</dt>
      <dd>
        ${majors.length ? `
          <div class="major-chips">
            ${majors.map((major) => `<span class="major-chip">${escapeHtml(major)}</span>`).join('')}
          </div>
        ` : '<span class="details-empty">Popular majors not available yet.</span>'}
      </dd>
    </div>
  `;
};

const buildAdmissionsLookup = (admissionsRows) => {
  const lookup = new Map();

  admissionsRows.forEach((row) => {
    clean(row.program_ids)
      .split('|')
      .map((programId) => clean(programId))
      .filter(Boolean)
      .forEach((programId) => {
        lookup.set(programId, row);
      });
  });

  return lookup;
};

const admissionsForPrograms = (programs) => {
  const found = programs
    .map((program) => admissionsByProgramId.get(clean(program[fields.id])))
    .find(Boolean);

  return found || null;
};

const hasMatchedAdmissions = (admissions) => clean(admissions?.scorecard_match_found).toLowerCase() === 'true';

const admissionsSnapshotHtml = (programs) => {
  const admissions = admissionsForPrograms(programs);
  const unavailable = `
    <section class="admissions-snapshot" aria-label="Admissions Snapshot">
      <h3>Admissions Snapshot</h3>
      <p class="admissions-empty">Admissions data is not available yet for this school. Please verify details directly with the institution.</p>
    </section>
  `;

  if (!admissions || !hasMatchedAdmissions(admissions)) {
    return unavailable;
  }

  const items = [
    ['Acceptance rate', formatAdmissionsPercent(admissions.admission_rate_pct)],
    ['SAT range', formatAdmissionsRange(admissions.sat_25_total, admissions.sat_75_total)],
    ['ACT range', formatAdmissionsRange(admissions.act_25, admissions.act_75)],
    ['Average net price', formatAdmissionsMoney(admissions.avg_net_price)],
    ['Cost of attendance', formatAdmissionsMoney(admissions.cost_of_attendance)],
    ['In-state tuition', formatAdmissionsMoney(admissions.tuition_in_state)],
    ['Out-of-state tuition', formatAdmissionsMoney(admissions.tuition_out_of_state)],
  ].filter(([, value]) => clean(value));

  if (!items.length) {
    return unavailable;
  }

  return `
    <section class="admissions-snapshot" aria-label="Admissions Snapshot">
      <h3>Admissions Snapshot</h3>
      <div class="admissions-grid">
        ${items.map(([label, value]) => `
          <div class="admissions-item">
            <span>${escapeHtml(label)}</span>
            <strong>${value}</strong>
          </div>
        `).join('')}
      </div>
      <p class="admissions-note">Admissions and cost data from College Scorecard. Please verify directly with the institution.</p>
    </section>
  `;
};

const scholarshipPathwayHtml = (programs) => {
  const admissions = admissionsForPrograms(programs);
  const hasAdmissionsData = admissions && hasMatchedAdmissions(admissions);
  const hasSatRange = hasAdmissionsData && formatAdmissionsRange(admissions.sat_25_total, admissions.sat_75_total);
  const hasActRange = hasAdmissionsData && formatAdmissionsRange(admissions.act_25, admissions.act_75);
  const testRangeText = hasSatRange && hasActRange
    ? 'SAT and ACT ranges can help families understand academic fit, even when a school is test optional.'
    : hasSatRange
      ? 'SAT ranges can help families understand academic fit, even when a school is test optional.'
      : 'ACT ranges can help families understand academic fit, even when a school is test optional.';
  const interpretationItems = hasAdmissionsData ? [
    [formatAdmissionsPercent(admissions.admission_rate_pct), 'Acceptance rate can help you understand how selective a school may be.'],
    [hasSatRange || hasActRange, testRangeText],
    [formatAdmissionsMoney(admissions.avg_net_price), 'Average net price shows what families have paid on average after aid.'],
    [formatAdmissionsMoney(admissions.cost_of_attendance), 'Cost of attendance shows the broader published cost before aid.'],
    [
      formatAdmissionsMoney(admissions.tuition_in_state) || formatAdmissionsMoney(admissions.tuition_out_of_state),
      'Tuition is only one part of the total college cost.',
    ],
  ]
    .filter(([value]) => clean(value))
    .map(([, text]) => text) : [];

  const interpretationHtml = interpretationItems.length ? `
    <ul class="scholarship-pathway-list">
      ${interpretationItems.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
    </ul>
  ` : `
    <p class="scholarship-pathway-note">Admissions and cost data are not available yet for this school in the Finder. Use the questions below as a starting point and verify details directly with the institution.</p>
  `;

  return `
    <section class="scholarship-pathway" aria-label="Scholarship Pathway">
      <h3>Scholarship Pathway</h3>
      <p class="scholarship-pathway-subtitle">How academics may affect affordability and opportunity</p>
      <div class="scholarship-pathway-content">
        <p><strong>Your grades are part of your game.</strong></p>
        <p>Strong grades, challenging coursework, and test preparation may help student-athletes expand admissions options and strengthen consideration for academic scholarships, sometimes called merit aid. Use the admissions and cost information above as a starting point for better questions.</p>
        <h4>How to read the data</h4>
        ${interpretationHtml}
        <h4>Questions to ask this school</h4>
        <ul class="scholarship-pathway-list">
          <li>Are academic scholarships, sometimes called merit scholarships, automatic or do they require a separate application?</li>
          <li>Are test scores considered for academic scholarships or merit aid?</li>
          <li>Does this school superscore SAT or ACT?</li>
          <li>What is the priority scholarship or financial aid deadline?</li>
          <li>Is athletic aid available for this division or program?</li>
          <li>Where is the school's net price calculator?</li>
        </ul>
        <p class="scholarship-pathway-note">Scholarship, financial aid, admissions, and cost details can change. Always verify directly with each institution.</p>
      </div>
    </section>
  `;
};

const admissionsScholarshipPathwayHtml = (programs, admissionsUrl, schoolName) => {
  const admissionsProgram = programs.find((program) => isValidUrl(program[fields.admissionsUrl])) || programs[0];
  const admissionsLink = admissionsActionHtml(admissionsUrl, admissionsProgram, schoolName);

  return `
    <details class="admissions-pathway">
      <summary>
        <span>Admissions &amp; Scholarship Pathway</span>
        <small>View admissions data, affordability context, and questions to ask this school.</small>
      </summary>
      <div class="admissions-pathway-content">
        ${admissionsSnapshotHtml(programs)}
        ${scholarshipPathwayHtml(programs)}
        ${admissionsLink}
      </div>
    </details>
  `;
};

const programDetailHtml = (program, schoolName) => {
  const teamLink = teamLinkHtml(program, schoolName);

  return `
    <article class="program-card">
      <h4>${escapeHtml(fallback(program[fields.gender]))}</h4>
      <p>${escapeHtml(fallback(program[fields.division]))}</p>
      <p>${escapeHtml(fallback(program[fields.conference]))}</p>
      <div class="program-links">
        ${teamLink || '<span class="details-empty">No team link listed.</span>'}
      </div>
    </article>
  `;
};

const openDetails = (schoolGroup) => {
  advisorUi?.close({ restoreFocus: false });

  if (isMobileViewport()) {
    setFilterPanelExpanded(false);
  } else {
    collapseDesktopFilterPanel();
  }

  const [primaryProgram] = schoolGroup.programs;
  const schoolName = fallback(displaySchoolName(schoolGroup.programs));
  const admissionsUrl = firstValidUrl(schoolGroup.programs, fields.admissionsUrl);
  const popularMajors = firstValue(schoolGroup.programs, fields.popularMajors);
  const programCount = formatProgramCount(schoolGroup.programs.length);
  const allSchoolPrograms = allPrograms.filter((program) => schoolLocationKey(program) === schoolGroup.key);

  detailsContent.innerHTML = `
    <h2 class="details-title">${escapeHtml(schoolName)}</h2>
    <p class="details-location">${escapeHtml(fallback(locationText(primaryProgram)))}</p>
    <p class="program-count-badge">${escapeHtml(programCount)}</p>
    <dl class="details-list">
      ${popularMajorsHtml(popularMajors)}
    </dl>
    <section class="programs-section">
      <h3>Available Lacrosse Programs</h3>
      <div class="programs-list">
        ${schoolGroup.programs.map((program) => programDetailHtml(program, schoolName)).join('')}
      </div>
    </section>
    ${admissionsScholarshipPathwayHtml(schoolGroup.programs, admissionsUrl, schoolName)}
  `;

  detailsPanel.classList.add('is-open');
  detailsPanel.setAttribute('aria-hidden', 'false');

  trackFinderEvent('school_opened', {
    school_name: schoolName,
    city: clean(primaryProgram[fields.city]),
    state: clean(primaryProgram[fields.state]),
    program_count: allSchoolPrograms.length || schoolGroup.programs.length,
    visible_programs: schoolGroup.programs.length,
    divisions: sortedDivisions(schoolGroup.programs).join('|'),
    genders: sortedUnique(schoolGroup.programs, fields.gender).join('|'),
  });
};

const closeDetails = () => {
  detailsPanel.classList.remove('is-open');
  detailsPanel.setAttribute('aria-hidden', 'true');
};

const setFilterPanelExpanded = (isExpanded) => {
  filterPanel.classList.toggle('is-expanded', isExpanded);
  filterToggle.setAttribute('aria-expanded', String(isExpanded));
  desktopFilterToggle.setAttribute('aria-expanded', String(isExpanded));
  const label = isExpanded ? 'Close program filters' : 'Open program filters';
  filterToggle.setAttribute('aria-label', label);
  desktopFilterToggle.setAttribute('aria-label', label);
};

const collapseDesktopFilterPanel = () => {
  if (isMobileViewport() || !filterPanel.classList.contains('is-expanded')) {
    return;
  }

  setFilterPanelExpanded(false);
  refreshMapSize();
};

const schoolLocationKey = (program) => [
  normalizedSchoolName(program),
  normalizeSchoolText(program[fields.city]),
  normalizeSchoolText(program[fields.state]),
].join('|');

const displaySchoolName = (programs) => {
  const names = programs
    .map((program) => clean(program[fields.school]))
    .filter(Boolean);

  if (!names.length) {
    return '';
  }

  return names.reduce((best, name) => {
    const bestLooksSpecific = /[‐‑‒–—―-]/.test(best);
    const nameLooksSpecific = /[‐‑‒–—―-]/.test(name);

    if (nameLooksSpecific && !bestLooksSpecific) {
      return name;
    }

    if (nameLooksSpecific === bestLooksSpecific && name.length > best.length) {
      return name;
    }

    return best;
  }, names[0]);
};

const schoolSuggestionLabel = (schoolGroup) => {
  const [primaryProgram] = schoolGroup.programs;
  return `${displaySchoolName(schoolGroup.programs)} — ${locationText(primaryProgram)}`;
};

const schoolSearchLabel = (schoolGroup) => {
  const [primaryProgram] = schoolGroup.programs;
  return `${displaySchoolName(schoolGroup.programs)} \u2014 ${locationText(primaryProgram)}`;
};

const buildSchoolGroups = (programs) => {
  const schoolGroups = new Map();

  programs.forEach((program) => {
    const latitude = Number.parseFloat(program[fields.latitude]);
    const longitude = Number.parseFloat(program[fields.longitude]);

    if (
      Number.isNaN(latitude) ||
      Number.isNaN(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return;
    }

    const key = schoolLocationKey(program);

    if (!schoolGroups.has(key)) {
      schoolGroups.set(key, {
        key,
        latitude,
        longitude,
        programs: [],
      });
    }

    schoolGroups.get(key).programs.push(program);
  });

  return Array.from(schoolGroups.values());
};

const sortedUnique = (programs, fieldName) => Array.from(new Set(
  programs
    .map((program) => clean(program[fieldName]))
    .filter(Boolean),
)).sort((a, b) => a.localeCompare(b));

const divisionRank = (division) => {
  const normalized = clean(division)
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ');

  const ranks = [
    [/^ncaa (d1|division i|division 1)$/, 1],
    [/^ncaa (d2|division ii|division 2)$/, 2],
    [/^ncaa (d3|division iii|division 3)$/, 3],
    [/^naia$/, 4],
    [/^mcla (division 1|d1)$/, 5],
    [/^mcla (division 2|d2)$/, 6],
    [/^mcla (division 3|d3)$/, 7],
    [/^njcaa$/, 8],
    [/^jc$/, 9],
  ];

  const match = ranks.find(([pattern]) => pattern.test(normalized));
  return match ? match[1] : Number.POSITIVE_INFINITY;
};

const sortDivisions = (divisions) => divisions.sort((a, b) => {
  const aRank = divisionRank(a);
  const bRank = divisionRank(b);

  if (aRank !== bRank) {
    return aRank - bRank;
  }

  return a.localeCompare(b);
});

const sortedDivisions = (programs) => sortDivisions(Array.from(new Set(
  programs
    .map((program) => clean(program[fields.division]))
    .filter(Boolean),
)));

const sortedAcademicThemes = (programs) => Array.from(new Set(
  programs.flatMap(academicThemesForProgram),
)).sort((a, b) => a.localeCompare(b));

const schoolSearchAliases = {
  usc: ['usc', 'university of southern california'],
  byu: ['byu', 'brigham young university'],
  tcu: ['tcu', 'texas christian university'],
  lsu: ['lsu', 'louisiana state university'],
  mit: ['mit', 'massachusetts institute of technology'],
  rpi: ['rpi', 'rensselaer polytechnic institute'],
  jmu: ['jmu', 'james madison university'],
  pitt: ['pitt', 'university of pittsburgh'],
  uvu: ['uvu', 'utah valley university'],
  vmi: ['vmi', 'virginia military institute'],
};

const uniqueNormalizedSchoolNames = (programs) => Array.from(new Set(
  programs
    .map((program) => normalizeSchoolText(program[fields.school]))
    .filter(Boolean),
));

const normalizedWords = (value) => normalizeSchoolText(value).split(' ').filter(Boolean);

const containsWholeWord = (value, word) => normalizedWords(value).includes(word);

const acronymForName = (value) => normalizedWords(value)
  .filter((word) => !['and', 'at', 'of', 'the'].includes(word))
  .map((word) => word[0])
  .join('');

const rankedAliasTargets = (normalizedQuery) => schoolSearchAliases[normalizedQuery] || [];

const aliasTargetScore = (name, target, normalizedQuery) => {
  if (name === target) {
    return 1;
  }

  if (target === normalizedQuery && containsWholeWord(name, target)) {
    return 0.5;
  }

  if (containsWholeWord(name, target)) {
    return 1.1;
  }

  if (name.startsWith(`${target} `)) {
    return 1.2;
  }

  return Number.POSITIVE_INFINITY;
};

const schoolSearchScore = (school, normalizedQuery) => {
  const exactAliasTargets = rankedAliasTargets(normalizedQuery);
  const { names } = school;
  const aliasScore = Math.min(
    ...names.flatMap((name) => exactAliasTargets.map((target) => (
      aliasTargetScore(name, target, normalizedQuery)
    ))),
  );

  if (names.some((name) => name === normalizedQuery)) {
    return 0;
  }

  if (Number.isFinite(aliasScore)) {
    return aliasScore;
  }

  if (names.some((name) => name.startsWith(normalizedQuery))) {
    return 2;
  }

  if (
    exactAliasTargets.length &&
    names.some((name) => exactAliasTargets.some((target) => name.startsWith(target)))
  ) {
    return 3;
  }

  if (
    names.some((name) => containsWholeWord(name, normalizedQuery)) ||
    names.some((name) => acronymForName(name) === normalizedQuery)
  ) {
    return 4;
  }

  if (school.searchText.includes(normalizedQuery)) {
    return 5;
  }

  return Number.POSITIVE_INFINITY;
};

const sortedSchoolSearchItems = (programs) => buildSchoolGroups(programs)
  .map((schoolGroup) => {
    const names = uniqueNormalizedSchoolNames(schoolGroup.programs);

    return {
      key: schoolGroup.key,
      label: schoolSearchLabel(schoolGroup),
      names,
      searchText: names.join(' '),
    };
  })
  .sort((a, b) => a.label.localeCompare(b.label));

const populateSelect = (select, values, defaultLabel) => {
  select.innerHTML = `<option value="">${defaultLabel}</option>`;

  values.forEach((value) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  });
};

const populateFilters = (programs) => {
  populateSelect(filterControls.gender, sortedUnique(programs, fields.gender), 'All genders');
  populateSelect(filterControls.division, sortedDivisions(programs), 'All divisions');
  populateSelect(filterControls.state, sortedUnique(programs, fields.state), 'All states');
  populateSelect(filterControls.academicTheme, sortedAcademicThemes(programs), 'All themes');
};

const updateDivisionOptionsForGender = () => {
  const selectedDivision = filterControls.division.value;
  const selectedGender = filterControls.gender.value;
  const divisionSource = selectedGender
    ? allPrograms.filter((program) => clean(program[fields.gender]) === selectedGender)
    : allPrograms;
  const divisions = sortedDivisions(divisionSource);

  populateSelect(filterControls.division, divisions, 'All divisions');

  if (divisions.includes(selectedDivision)) {
    filterControls.division.value = selectedDivision;
  }
};

const activeFilters = () => ({
  gender: filterControls.gender.value,
  division: filterControls.division.value,
  state: filterControls.state.value,
  academicTheme: filterControls.academicTheme.value,
  schoolKey: selectedSchoolKey,
});

const activeProgramFilters = () => ({
  gender: filterControls.gender.value,
  division: filterControls.division.value,
  state: filterControls.state.value,
  academicTheme: filterControls.academicTheme.value,
  schoolKey: '',
});

const filtersForAnalytics = (filters = activeFilters()) => ({
  active_gender: clean(filters.gender),
  active_division: clean(filters.division),
  active_state: clean(filters.state),
  active_academic_theme: clean(filters.academicTheme),
  active_conference: '',
  active_school_type: '',
});

const filterSignature = (filters) => [
  filters.gender,
  filters.division,
  filters.state,
  filters.academicTheme,
  filters.schoolKey,
].map(clean).join('|');

const activeFilterSummary = (filters = activeFilters()) => Object.entries({
  gender: filters.gender,
  division: filters.division,
  state: filters.state,
  academic_theme: filters.academicTheme,
  school: filters.schoolKey,
})
  .filter(([, value]) => clean(value))
  .map(([key, value]) => `${key}:${clean(value)}`)
  .join('|');

const trackFilterApplied = (filterType, previousValue, nextValue, matchingProgramCount, filters = activeFilters()) => {
  const previous = clean(previousValue);
  const next = clean(nextValue);

  if (previous === next) {
    return;
  }

  trackFinderEvent('filter_applied', {
    filter_type: filterType,
    filter_value: next || 'all',
    ...filtersForAnalytics(filters),
    matching_program_count: matchingProgramCount,
    total_program_count: allPrograms.length,
  });
};

const matchesFilters = (program, filters) => {
  if (filters.gender && clean(program[fields.gender]) !== filters.gender) {
    return false;
  }

  if (filters.division && clean(program[fields.division]) !== filters.division) {
    return false;
  }

  if (filters.state && clean(program[fields.state]) !== filters.state) {
    return false;
  }

  if (filters.academicTheme && !academicThemesForProgram(program).includes(filters.academicTheme)) {
    return false;
  }

  if (filters.schoolKey && schoolLocationKey(program) !== filters.schoolKey) {
    return false;
  }

  return true;
};

const updateCount = (matchingCount) => {
  filterCount.textContent = `${formatNumber(allPrograms.length)} total programs | ${formatNumber(matchingCount)} matching current filters`;
  const activeCount = Object.values(activeFilters()).filter((value) => clean(value)).length;
  filterToggle.textContent = activeCount ? `Filters (${activeCount})` : 'Filters';
  desktopFilterToggle.textContent = activeCount ? `Filters (${activeCount})` : 'Filters';
  mobileFilterCount.textContent = activeCount
    ? `${formatNumber(matchingCount)} ${matchingCount === 1 ? 'match' : 'matches'}`
    : `${formatNumber(allPrograms.length)} programs`;
  desktopFilterCount.textContent = activeCount
    ? `${formatNumber(matchingCount)} ${matchingCount === 1 ? 'match' : 'matches'}`
    : `${formatNumber(allPrograms.length)} programs`;
};

const isMobileViewport = () => window.matchMedia('(max-width: 720px)').matches;
const DESKTOP_HOVER_LABEL_ZOOM = 7;
const PERSISTENT_LABEL_MIN_ZOOM = 5;

const labelsSubstantiallyOverlap = (first, second) => !(
  first.right + 4 < second.left
  || first.left - 4 > second.right
  || first.bottom + 3 < second.top
  || first.top - 3 > second.bottom
);

const isMarkerIndividuallyVisible = (marker) => {
  const element = marker.getElement();
  return Boolean(
    element
    && element.isConnected
    && map.getBounds().contains(marker.getLatLng())
  );
};

const markerLabelPriority = (record, eligibleRecords) => {
  const markerRect = record.marker.getElement().getBoundingClientRect();
  const markerCenter = {
    x: markerRect.left + (markerRect.width / 2),
    y: markerRect.top + (markerRect.height / 2),
  };
  const nearbyCount = eligibleRecords.filter((other) => {
    if (other === record) {
      return false;
    }

    const otherRect = other.marker.getElement().getBoundingClientRect();
    const deltaX = markerCenter.x - (otherRect.left + (otherRect.width / 2));
    const deltaY = markerCenter.y - (otherRect.top + (otherRect.height / 2));
    return (deltaX * deltaX) + (deltaY * deltaY) < 28900;
  }).length;

  return nearbyCount;
};

const protectedLabelRects = () => [
  filterPanel,
  document.querySelector('.leaflet-control-zoom'),
  document.querySelector('.leaflet-control-attribution'),
  document.querySelector('.site-footer'),
].filter((element) => element && getComputedStyle(element).display !== 'none')
  .map((element) => element.getBoundingClientRect());

const suppressOverlappingMarkerLabels = (orderedRecords) => {
  const acceptedRects = [];
  const protectedRects = protectedLabelRects();
  const mapRect = document.querySelector('#map').getBoundingClientRect();
  persistentLabelTooltips = new Set();

  orderedRecords.forEach(({ marker, tooltip }) => {
    if (!isMarkerIndividuallyVisible(marker) || !map.hasLayer(tooltip)) {
      return;
    }

    const element = tooltip.getElement();

    if (!element) {
      return;
    }

    const rect = element.getBoundingClientRect();

    const outsideMap = rect.left < mapRect.left + 4
      || rect.right > mapRect.right - 4
      || rect.top < mapRect.top + 4
      || rect.bottom > mapRect.bottom - 4;
    const conflictsWithControl = protectedRects.some((protectedRect) => (
      labelsSubstantiallyOverlap(rect, protectedRect)
    ));
    const conflictsWithLabel = acceptedRects.some((accepted) => (
      labelsSubstantiallyOverlap(rect, accepted)
    ));

    if (outsideMap || conflictsWithControl || conflictsWithLabel) {
      map.removeLayer(tooltip);
      return;
    }

    acceptedRects.push(rect);
    persistentLabelTooltips.add(tooltip);
  });
};

const updateMarkerLabels = () => {
  const zoom = map.getZoom();
  persistentLabelTooltips = new Set();

  markerLabelRecords.forEach(({ marker, tooltip }) => {
    if (map.hasLayer(tooltip)) {
      map.removeLayer(tooltip);
    }

  });

  if (zoom < PERSISTENT_LABEL_MIN_ZOOM) {
    return;
  }

  const eligibleRecords = markerLabelRecords
    .filter(({ marker }) => isMarkerIndividuallyVisible(marker));
  const orderedRecords = eligibleRecords
    .map((record) => ({ ...record, nearbyCount: markerLabelPriority(record, eligibleRecords) }))
    .sort((first, second) => first.nearbyCount - second.nearbyCount);

  orderedRecords.forEach(({ marker, tooltip }) => {
    tooltip.setLatLng(marker.getLatLng()).addTo(map);
  });

  requestAnimationFrame(() => suppressOverlappingMarkerLabels(orderedRecords));
};

const popupPanPadding = () => {
  const filterRect = filterPanel.getBoundingClientRect();
  const mapRect = document.querySelector('#map').getBoundingClientRect();
  const filterBottom = Math.max(0, filterRect.bottom - mapRect.top);
  const topPadding = Math.ceil(filterBottom + 28);

  return {
    topLeft: L.point(18, topPadding),
    bottomRight: L.point(18, 72),
  };
};

const schoolPopupHtml = (schoolGroup) => {
  const [primaryProgram] = schoolGroup.programs;
  const count = schoolGroup.programs.length;
  const countLabel = formatProgramCount(count);

  return `
    <h3 class="popup-title">${escapeHtml(fallback(displaySchoolName(schoolGroup.programs)))}</h3>
    <p class="popup-meta">${escapeHtml(fallback(locationText(primaryProgram)))}</p>
    <p class="popup-count">${escapeHtml(countLabel)}</p>
    <ul class="popup-programs">
      ${schoolGroup.programs.map((program) => `<li>${escapeHtml(programLine(program))}</li>`).join('')}
    </ul>
    <button class="popup-button" type="button">View School Details</button>
  `;
};

const addSchoolMarker = (schoolGroup) => {
  const { latitude, longitude } = schoolGroup;
  const markerIcon = L.divIcon({
    className: '',
    html: `<span class="school-marker${schoolGroup.programs.length > 1 ? ' is-multi-program' : ''}" aria-hidden="true"></span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -12],
  });

  const marker = L.marker([latitude, longitude], {
    icon: markerIcon,
  });
  const schoolName = fallback(displaySchoolName(schoolGroup.programs));
  const tooltip = L.tooltip({
    permanent: true,
    interactive: true,
    direction: 'right',
    offset: L.point(14, 0),
    opacity: 0.96,
    className: 'school-name-tooltip',
  }).setLatLng(marker.getLatLng()).setContent(escapeHtml(schoolName));

  tooltip.on('add', () => {
    const element = tooltip.getElement();

    if (!element) {
      return;
    }

    if (element.dataset.markerLabelReady === 'true') {
      return;
    }

    element.dataset.markerLabelReady = 'true';

    element.setAttribute('title', schoolName);
    element.setAttribute('aria-label', `Open ${schoolName}`);
    element.setAttribute('role', 'button');
    element.setAttribute('tabindex', '0');
    L.DomEvent.disableClickPropagation(element);
    L.DomEvent.on(element, 'click', () => marker.fire('click'));
    L.DomEvent.on(element, 'keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        L.DomEvent.preventDefault(event);
        marker.fire('click');
      }
    });
  });

  marker.on('mouseover', () => {
    const zoom = map.getZoom();

    if (!isMobileViewport() && zoom >= DESKTOP_HOVER_LABEL_ZOOM && !map.hasLayer(tooltip)) {
      tooltip.setLatLng(marker.getLatLng()).addTo(map);
    }
  });
  marker.on('mouseout', () => {
    if (!persistentLabelTooltips.has(tooltip) && map.hasLayer(tooltip)) {
      map.removeLayer(tooltip);
    }
  });
  marker.on('add', () => {
    const element = marker.getElement();

    if (element && element.dataset.hoverLabelReady !== 'true') {
      element.dataset.hoverLabelReady = 'true';
      element.addEventListener('pointerenter', () => {
        const zoom = map.getZoom();

        if (!isMobileViewport() && zoom >= DESKTOP_HOVER_LABEL_ZOOM && !map.hasLayer(tooltip)) {
          tooltip.setLatLng(marker.getLatLng()).addTo(map);
        }
      });
      element.addEventListener('pointerleave', () => {
        if (!persistentLabelTooltips.has(tooltip) && map.hasLayer(tooltip)) {
          map.removeLayer(tooltip);
        }
      });
    }

    requestAnimationFrame(updateMarkerLabels);
  });
  marker.on('click', () => {
    if (isMobileViewport()) {
      setFilterPanelExpanded(false);
    } else {
      collapseDesktopFilterPanel();
    }

    const currentPadding = popupPanPadding();
    const popup = marker.getPopup();

    if (popup) {
      popup.options.autoPanPaddingTopLeft = currentPadding.topLeft;
      popup.options.autoPanPaddingBottomRight = currentPadding.bottomRight;
    }

    const [primaryProgram] = schoolGroup.programs;

    trackFinderEvent('map_marker_clicked', {
      school: fallback(displaySchoolName(schoolGroup.programs)),
      program_id: schoolGroup.programs.length === 1 ? clean(primaryProgram[fields.id]) : '',
      grouped_program_count: schoolGroup.programs.length,
      state: clean(primaryProgram[fields.state]),
      available_program_count: schoolGroup.programs.length,
    });
  });
  const initialPadding = popupPanPadding();

  marker.bindPopup(schoolPopupHtml(schoolGroup), {
    autoPan: true,
    closeOnClick: !isMobileViewport(),
    autoPanPaddingTopLeft: initialPadding.topLeft,
    autoPanPaddingBottomRight: initialPadding.bottomRight,
    keepInView: true,
    maxWidth: 320,
    minWidth: 220,
  });
  marker.on('popupopen', (event) => {
    if (isMobileViewport()) {
      setFilterPanelExpanded(false);
      positionMobilePopupBelowFilters(event.popup);
    } else {
      collapseDesktopFilterPanel();
      ensurePopupVisible(event.popup);
    }

    const button = event.popup.getElement().querySelector('.popup-button');
    button.addEventListener('click', () => {
      map.closePopup();
      openDetails(schoolGroup);
    });
  });
  markerLabelRecords.push({ marker, tooltip, schoolKey: schoolGroup.key });
  markers.addLayer(marker);
  return true;
};

const closeSchoolSuggestions = () => {
  schoolSuggestions.hidden = true;
  schoolSuggestions.innerHTML = '';
  schoolSearchInput.setAttribute('aria-expanded', 'false');
};

const openSchoolSuggestions = () => {
  schoolSuggestions.hidden = false;
  schoolSearchInput.setAttribute('aria-expanded', 'true');
};

const matchingSchoolSuggestions = (query) => {
  const normalizedQuery = normalizeSchoolText(query);

  if (normalizedQuery.length < 2) {
    return [];
  }

  const matchingPrograms = allPrograms.filter((program) => matchesFilters(program, activeProgramFilters()));

  return sortedSchoolSearchItems(matchingPrograms)
    .map((school) => ({
      ...school,
      searchScore: schoolSearchScore(school, normalizedQuery),
    }))
    .filter((school) => Number.isFinite(school.searchScore))
    .sort((a, b) => a.searchScore - b.searchScore || a.label.localeCompare(b.label))
    .slice(0, 10);
};

const renderSchoolSuggestions = () => {
  const query = clean(schoolSearchInput.value);

  if (query.length < 2) {
    closeSchoolSuggestions();
    return;
  }

  const matches = matchingSchoolSuggestions(query);

  if (!matches.length) {
    schoolSuggestions.innerHTML = '<div class="school-suggestion-empty">No matching schools found.</div>';
    openSchoolSuggestions();
    return;
  }

  schoolSuggestions.innerHTML = matches.map((school) => `
    <button class="school-suggestion" type="button" role="option" data-school-key="${escapeHtml(school.key)}" data-school-label="${escapeHtml(school.label)}">
      ${escapeHtml(school.label)}
    </button>
  `).join('');
  openSchoolSuggestions();
};

const focusSchoolOnMap = (programs) => {
  const schoolGroups = buildSchoolGroups(programs);

  if (!schoolGroups.length) {
    return;
  }

  const group = schoolGroups[0];
  map.setView([group.latitude, group.longitude], Math.max(map.getZoom(), 8), {
    animate: true,
  });
};

const ensurePopupVisible = (popup, attempt = 0) => {
  requestAnimationFrame(() => {
    const popupElement = popup.getElement();
    const headerElement = document.querySelector('.site-header');
    const filterPanel = document.querySelector('.filter-panel');
    const mapElement = document.querySelector('#map');

    if (!popupElement || !headerElement || !filterPanel || !mapElement) {
      return;
    }

    const popupRect = popupElement.getBoundingClientRect();
    const headerRect = headerElement.getBoundingClientRect();
    const panelRect = filterPanel.getBoundingClientRect();
    const mapRect = mapElement.getBoundingClientRect();
    const margin = 18;
    const horizontallyOverlapsPanel = popupRect.right > panelRect.left && popupRect.left < panelRect.right;
    const protectedHeaderBottom = Math.max(mapRect.top + margin, headerRect.bottom + margin);
    const protectedTop = horizontallyOverlapsPanel
      ? Math.max(protectedHeaderBottom, panelRect.bottom + margin)
      : protectedHeaderBottom;
    let shiftX = 0;
    let shiftY = 0;

    if (popupRect.left < mapRect.left + margin) {
      shiftX = mapRect.left + margin - popupRect.left;
    } else if (popupRect.right > mapRect.right - margin) {
      shiftX = mapRect.right - margin - popupRect.right;
    }

    if (popupRect.top < protectedTop) {
      shiftY = protectedTop - popupRect.top;
    } else if (popupRect.bottom > mapRect.bottom - margin) {
      shiftY = mapRect.bottom - margin - popupRect.bottom;
    }

    if (shiftX || shiftY) {
      map.panBy([-shiftX, -shiftY], {
        animate: true,
        duration: 0.25,
      });

      if (attempt < 2) {
        requestAnimationFrame(() => ensurePopupVisible(popup, attempt + 1));
      }
    }
  });
};

const positionMobilePopupBelowFilters = (popup) => {
  if (!isMobileViewport()) {
    return;
  }

  const popupElement = popup.getElement();
  const mapElement = document.querySelector('#map');

  if (!popupElement || !mapElement) {
    return;
  }

  const popupRect = popupElement.getBoundingClientRect();
  const panelRect = filterPanel.getBoundingClientRect();
  const mapRect = mapElement.getBoundingClientRect();
  const margin = 18;
  const targetTop = Math.max(mapRect.top + margin, panelRect.bottom + margin);
  let shiftX = 0;

  if (popupRect.left < mapRect.left + margin) {
    shiftX = mapRect.left + margin - popupRect.left;
  } else if (popupRect.right > mapRect.right - margin) {
    shiftX = mapRect.right - margin - popupRect.right;
  }

  const shiftY = targetTop - popupRect.top;

  if (shiftX || shiftY) {
    map.panBy([-shiftX, shiftY], { animate: false });
  }
};

const renderPrograms = (programs, options = {}) => {
  markerLabelRecords.forEach(({ tooltip }) => {
    if (map.hasLayer(tooltip)) {
      map.removeLayer(tooltip);
    }
  });
  markerLabelRecords = [];
  markers.clearLayers();
  map.closePopup();
  closeDetails();

  const schoolGroups = buildSchoolGroups(programs);

  schoolGroups.forEach((schoolGroup) => {
    addSchoolMarker(schoolGroup);
  });

  if (!map.hasLayer(markers)) {
    map.addLayer(markers);
  }

  updateCount(programs.length);
  emptyState.hidden = programs.length > 0;

  if (options.resetView) {
    map.setView(US_VIEW.center, US_VIEW.zoom);
  }

  if (options.focusSchool) {
    focusSchoolOnMap(programs);
  }

  refreshMapSize();
  requestAnimationFrame(updateMarkerLabels);
};

const applyFilters = (options = {}) => {
  const filters = activeFilters();
  const matchingPrograms = allPrograms.filter((program) => matchesFilters(program, filters));
  lastMatchingProgramCount = matchingPrograms.length;
  lastTrackedFilters = filterSignature(filters);
  renderPrograms(matchingPrograms, options);
  return matchingPrograms.length;
};

const webMcpProgramSummary = (program) => ({
  programId: clean(program[fields.id]),
  school: fallback(program[fields.school]),
  city: clean(program[fields.city]),
  state: clean(program[fields.state]),
  gender: clean(program[fields.gender]),
  division: clean(program[fields.division]),
  conference: clean(program[fields.conference]),
  schoolType: clean(program[fields.schoolType]),
  academicThemes: academicThemesForProgram(program),
  teamUrl: isValidUrl(program[fields.teamUrl]) ? clean(program[fields.teamUrl]) : null,
  admissionsUrl: isValidUrl(program[fields.admissionsUrl]) ? clean(program[fields.admissionsUrl]) : null,
});

const webMcpProgramDetails = (program) => ({
  ...webMcpProgramSummary(program),
  popularMajors: splitListValues(program[fields.popularMajors]),
  fourPlusOnePrograms: splitListValues(program[fields.fourPlusOne]),
});

const webMcpAdmissionsDetails = (program) => {
  const admissions = admissionsByProgramId.get(clean(program[fields.id]));
  if (!admissions || !hasMatchedAdmissions(admissions)) return null;

  return {
    admissionRatePercent: parseAdmissionsNumber(admissions.admission_rate_pct),
    sat25Total: parseAdmissionsNumber(admissions.sat_25_total),
    sat75Total: parseAdmissionsNumber(admissions.sat_75_total),
    act25: parseAdmissionsNumber(admissions.act_25),
    act75: parseAdmissionsNumber(admissions.act_75),
    averageNetPrice: parseAdmissionsNumber(admissions.avg_net_price),
    costOfAttendance: parseAdmissionsNumber(admissions.cost_of_attendance),
    tuitionInState: parseAdmissionsNumber(admissions.tuition_in_state),
    tuitionOutOfState: parseAdmissionsNumber(admissions.tuition_out_of_state),
    sourceName: clean(admissions.admissions_source_name) || 'College Scorecard',
    sourceUrl: isValidUrl(admissions.admissions_source_url)
      ? clean(admissions.admissions_source_url)
      : null,
    dataYear: clean(admissions.admissions_data_year),
  };
};

const webMcpAllowedValues = (criteria = {}) => {
  const selectedGender = clean(criteria.gender);
  const divisionSource = selectedGender
    ? allPrograms.filter((program) => clean(program[fields.gender]) === selectedGender)
    : allPrograms;

  return Object.freeze({
    gender: Object.freeze(sortedUnique(allPrograms, fields.gender)),
    division: Object.freeze(sortedDivisions(divisionSource)),
    state: Object.freeze(sortedUnique(allPrograms, fields.state)),
    academicTheme: Object.freeze(sortedAcademicThemes(allPrograms)),
  });
};

const bestWebMcpSchoolMatch = (programs, schoolName) => {
  const normalizedQuery = normalizeSchoolText(schoolName);
  if (normalizedQuery.length < 2) return null;

  return sortedSchoolSearchItems(programs)
    .map((school) => ({
      ...school,
      searchScore: schoolSearchScore(school, normalizedQuery),
    }))
    .filter((school) => Number.isFinite(school.searchScore))
    .sort((a, b) => a.searchScore - b.searchScore || a.label.localeCompare(b.label))[0] || null;
};

const validateWebMcpCriteria = (criteria = {}) => {
  const allowedValues = webMcpAllowedValues(criteria);
  ['gender', 'division', 'state', 'academicTheme'].forEach((key) => {
    const value = clean(criteria[key]);
    if (value && !allowedValues[key].includes(value)) {
      throw new RangeError(`Unsupported ${key} value: ${value}.`);
    }
  });
};

const webMcpSearchPrograms = (criteria = {}) => {
  validateWebMcpCriteria(criteria);
  advisorUi?.reset();
  selectedSchoolKey = '';
  schoolSearchInput.value = '';
  closeSchoolSuggestions();

  filterControls.gender.value = clean(criteria.gender);
  updateDivisionOptionsForGender();
  filterControls.division.value = clean(criteria.division);
  filterControls.state.value = clean(criteria.state);
  filterControls.academicTheme.value = clean(criteria.academicTheme);

  let matchingPrograms = allPrograms.filter((program) => matchesFilters(program, activeProgramFilters()));
  let resolvedSchoolName = null;
  const requestedSchoolName = clean(criteria.schoolName);

  if (requestedSchoolName) {
    const schoolMatch = bestWebMcpSchoolMatch(matchingPrograms, requestedSchoolName);
    if (schoolMatch) {
      selectedSchoolKey = schoolMatch.key;
      schoolSearchInput.value = schoolMatch.label;
      matchingPrograms = matchingPrograms.filter(
        (program) => schoolLocationKey(program) === schoolMatch.key,
      );
      resolvedSchoolName = displaySchoolName(matchingPrograms);
    } else {
      schoolSearchInput.value = requestedSchoolName;
      matchingPrograms = [];
    }
  }

  lastMatchingProgramCount = matchingPrograms.length;
  lastTrackedFilters = filterSignature(activeFilters());
  Object.values(filterControls).forEach((select) => {
    select.dataset.previousValue = select.value;
  });
  renderPrograms(matchingPrograms, {
    resetView: !resolvedSchoolName,
    focusSchool: Boolean(resolvedSchoolName),
  });

  return Object.freeze({
    totalMatches: matchingPrograms.length,
    resolvedSchoolName,
    visibleMapUpdated: true,
    programs: Object.freeze(matchingPrograms.map(webMcpProgramSummary)),
  });
};

const webMcpGetProgramDetails = (programId) => {
  const requestedId = clean(programId);
  const program = allPrograms.find((candidate) => clean(candidate[fields.id]) === requestedId);
  if (!program) return null;

  const schoolGroup = {
    key: schoolLocationKey(program),
    programs: [program],
  };
  openDetails(schoolGroup);
  focusSchoolOnMap([program]);

  return Object.freeze({
    program: Object.freeze(webMcpProgramDetails(program)),
    admissions: webMcpAdmissionsDetails(program),
    visibleDetailsOpened: true,
  });
};

const installWebMcpBridge = () => {
  const bridge = Object.freeze({
    getAllowedValues: webMcpAllowedValues,
    getProgramDetails: webMcpGetProgramDetails,
    searchPrograms: webMcpSearchPrograms,
  });
  window.LaxFinderWebMcpBridge = bridge;

  if (window.LaxFinderWebMcp && typeof window.LaxFinderWebMcp.register === 'function') {
    Promise.resolve(window.LaxFinderWebMcp.register({ bridge })).catch(() => {
      // WebMCP is an optional browser capability. Registration failure must not break Finder.
    });
  }
};

const advisorCurrentFilters = () => ({
  gender: filterControls.gender.value,
  division: filterControls.division.value,
  state: filterControls.state.value,
  academicTheme: filterControls.academicTheme.value,
});

const advisorAllowedFilterValues = (filterKey, proposedFilters) => {
  if (filterKey === 'gender') return sortedUnique(allPrograms, fields.gender);
  if (filterKey === 'state') return sortedUnique(allPrograms, fields.state);
  if (filterKey === 'academicTheme') return sortedAcademicThemes(allPrograms);
  if (filterKey === 'division') {
    const source = proposedFilters.gender
      ? allPrograms.filter((program) => clean(program[fields.gender]) === proposedFilters.gender)
      : allPrograms;
    return sortedDivisions(source);
  }
  return [];
};

const commitAdvisorFilterPatch = (patch) => {
  const previousFilters = advisorCurrentFilters();

  try {
    if (Object.hasOwn(patch, 'gender')) filterControls.gender.value = patch.gender;
    updateDivisionOptionsForGender();
    if (Object.hasOwn(patch, 'division')) filterControls.division.value = patch.division;
    if (Object.hasOwn(patch, 'state')) filterControls.state.value = patch.state;
    if (Object.hasOwn(patch, 'academicTheme')) filterControls.academicTheme.value = patch.academicTheme;

    const matchingCount = applyFilters();
    Object.values(filterControls).forEach((select) => {
      select.dataset.previousValue = select.value;
    });
    return { matchingCount };
  } catch (error) {
    filterControls.gender.value = previousFilters.gender;
    updateDivisionOptionsForGender();
    filterControls.division.value = previousFilters.division;
    filterControls.state.value = previousFilters.state;
    filterControls.academicTheme.value = previousFilters.academicTheme;
    applyFilters();
    throw error;
  }
};

const handleGenderChange = () => {
  advisorUi?.reset();
  const previousValue = filterControls.gender.dataset.previousValue || '';
  updateDivisionOptionsForGender();
  const matchingCount = applyFilters();
  trackFilterApplied('gender', previousValue, filterControls.gender.value, matchingCount);
  filterControls.gender.dataset.previousValue = filterControls.gender.value;
  filterControls.division.dataset.previousValue = filterControls.division.value;
};

const clearFilters = () => {
  const previousFilters = activeFilters();
  const previousSummary = activeFilterSummary(previousFilters);
  const previousMatchingCount = lastMatchingProgramCount || allPrograms.filter((program) => matchesFilters(program, previousFilters)).length;

  Object.values(filterControls).forEach((select) => {
    select.value = '';
  });
  selectedSchoolKey = '';
  schoolSearchInput.value = '';
  closeSchoolSuggestions();
  updateDivisionOptionsForGender();
  renderPrograms(allPrograms, { resetView: true });
  lastMatchingProgramCount = allPrograms.length;
  lastTrackedFilters = filterSignature(activeFilters());
  Object.values(filterControls).forEach((select) => {
    select.dataset.previousValue = select.value;
  });

  trackFinderEvent('filters_cleared', {
    previous_active_filters: previousSummary || 'none',
    previous_matching_program_count: previousMatchingCount,
    total_program_count: allPrograms.length,
  });

  advisorUi?.reset();
  return {
    currentFilters: advisorCurrentFilters(),
    matchingCount: allPrograms.length,
  };
};

const selectSchool = (schoolKeyValue, schoolLabel) => {
  advisorUi?.reset();
  const selectedSchool = clean(schoolLabel);
  selectedSchoolKey = schoolKeyValue;
  schoolSearchInput.value = selectedSchool;
  closeSchoolSuggestions();
  const matchingCount = applyFilters({ focusSchool: true });

  trackFinderEvent('search_used', {
    search_term_length: selectedSchool.length,
    result_count: 1,
    matching_program_count: matchingCount,
    selected_school: selectedSchool,
    ...filtersForAnalytics(activeFilters()),
  });
};

const handleSchoolSearchInput = () => {
  advisorUi?.reset();
  const typedSchool = clean(schoolSearchInput.value);
  const selectedItem = sortedSchoolSearchItems(allPrograms).find((school) => school.key === selectedSchoolKey);
  const hadSelectedSchool = Boolean(selectedSchoolKey);

  if (!selectedItem || typedSchool !== selectedItem.label) {
    selectedSchoolKey = '';
  }

  renderSchoolSuggestions();

  if (!typedSchool) {
    closeSchoolSuggestions();
    applyFilters();
  } else if (hadSelectedSchool && !selectedSchoolKey) {
    applyFilters();
  }
};

detailsClose.addEventListener('click', closeDetails);
detailsContent.addEventListener('click', (event) => {
  const teamLink = event.target.closest('a[data-analytics-event="team_website_clicked"]');
  const admissionsLink = event.target.closest('a[data-analytics-event="admissions_link_clicked"]');

  if (teamLink) {
    trackFinderEvent('team_website_clicked', {
      school_name: teamLink.dataset.schoolName || '',
      gender: teamLink.dataset.gender || '',
      division: teamLink.dataset.division || '',
      conference: teamLink.dataset.conference || '',
      team_url: teamLink.href || teamLink.dataset.teamUrl || '',
      program_id: teamLink.dataset.programId || '',
    });
  }

  if (admissionsLink) {
    trackFinderEvent('admissions_link_clicked', {
      school: admissionsLink.dataset.schoolName || '',
      program_id: admissionsLink.dataset.programId || '',
      gender: admissionsLink.dataset.gender || '',
      division: admissionsLink.dataset.division || '',
      state: admissionsLink.dataset.state || '',
      conference: admissionsLink.dataset.conference || '',
    });
  }
});
if (
  window.LaxFinderFinderAdvisorAdapter
  && window.LaxFinderAdvisorTranslation
  && window.LaxFinderAdvisorBrowserIntegration
) {
  finderAdvisorAdapter = window.LaxFinderFinderAdvisorAdapter.createFinderAdvisorAdapter({
    getCurrentFilters: advisorCurrentFilters,
    getAllowedValues: advisorAllowedFilterValues,
    commitFilterPatch: commitAdvisorFilterPatch,
    clearFilters,
  });
  advisorRequestManager = window.LaxFinderAdvisorBrowserIntegration.createAdvisorRequestManager({
    translationApi: window.LaxFinderAdvisorTranslation,
    finderAdapter: finderAdvisorAdapter,
  });
}
if (typeof window.createLaxFinderAdvisorUi === 'function' && advisorRequestManager) {
  advisorUi = window.createLaxFinderAdvisorUi({
    onClearFilters: clearFilters,
    onClose: () => advisorRequestManager.abort(),
    onOpen: () => {
      setFilterPanelExpanded(false);
      closeSchoolSuggestions();
      closeDetails();
    },
    onSubmit: (prompt) => advisorRequestManager.submit(prompt),
  });
}
filterControls.gender.addEventListener('change', handleGenderChange);
filterControls.division.addEventListener('change', () => {
  advisorUi?.reset();
  const previousValue = filterControls.division.dataset.previousValue || '';
  const matchingCount = applyFilters();
  trackFilterApplied('division', previousValue, filterControls.division.value, matchingCount);
  filterControls.division.dataset.previousValue = filterControls.division.value;
});
filterControls.state.addEventListener('change', () => {
  advisorUi?.reset();
  const previousValue = filterControls.state.dataset.previousValue || '';
  const matchingCount = applyFilters();
  trackFilterApplied('state', previousValue, filterControls.state.value, matchingCount);
  filterControls.state.dataset.previousValue = filterControls.state.value;
});
filterControls.academicTheme.addEventListener('change', () => {
  advisorUi?.reset();
  const previousValue = filterControls.academicTheme.dataset.previousValue || '';
  const matchingCount = applyFilters();
  trackFilterApplied('academic_theme', previousValue, filterControls.academicTheme.value, matchingCount);
  filterControls.academicTheme.dataset.previousValue = filterControls.academicTheme.value;
});
clearFiltersButton.addEventListener('click', clearFilters);
filterToggle.addEventListener('click', () => {
  advisorUi?.close({ restoreFocus: false });
  setFilterPanelExpanded(!filterPanel.classList.contains('is-expanded'));
  refreshMapSize();
});
desktopFilterToggle.addEventListener('click', () => {
  advisorUi?.close({ restoreFocus: false });
  setFilterPanelExpanded(!filterPanel.classList.contains('is-expanded'));
  refreshMapSize();
});
closeFiltersButton.addEventListener('click', () => {
  setFilterPanelExpanded(false);
  refreshMapSize();
});
desktopCloseFiltersButton.addEventListener('click', () => {
  setFilterPanelExpanded(false);
  desktopFilterToggle.focus();
  refreshMapSize();
});
schoolSearchInput.addEventListener('input', handleSchoolSearchInput);
schoolSearchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeSchoolSuggestions();
  }
});
schoolSuggestions.addEventListener('click', (event) => {
  const button = event.target.closest('.school-suggestion');

  if (button) {
    selectSchool(button.dataset.schoolKey, button.dataset.schoolLabel);
  }
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.school-search')) {
    closeSchoolSuggestions();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !isMobileViewport() && filterPanel.classList.contains('is-expanded')) {
    setFilterPanelExpanded(false);
    desktopFilterToggle.focus();
    refreshMapSize();
  }
});
window.addEventListener('load', refreshMapSize);
window.addEventListener('resize', refreshMapSize);
map.on('zoomend moveend', updateMarkerLabels);
markers.on('animationend spiderfied unspiderfied', updateMarkerLabels);
refreshMapSize();

const parseCsv = (path) => new Promise((resolve, reject) => {
  Papa.parse(path, {
    download: true,
    header: true,
    skipEmptyLines: true,
    complete: resolve,
    error: reject,
  });
});

const showDataLoadError = (error) => {
  detailsContent.innerHTML = `
    <h2 class="details-title">Data could not load</h2>
    <p class="details-location">${escapeHtml(error.message)}</p>
  `;
  detailsPanel.classList.add('is-open');
  detailsPanel.setAttribute('aria-hidden', 'false');
};

Promise.all([
  parseCsv(CSV_PATH),
  parseCsv(ADMISSIONS_CSV_PATH),
])
  .then(([programResults, admissionsResults]) => {

    allPrograms = programResults.data;
    admissionsByProgramId = buildAdmissionsLookup(admissionsResults.data);
    populateFilters(allPrograms);
    renderPrograms(allPrograms, { resetView: true });
    lastMatchingProgramCount = allPrograms.length;
    lastTrackedFilters = filterSignature(activeFilters());
    Object.values(filterControls).forEach((select) => {
      select.dataset.previousValue = select.value;
    });
    installWebMcpBridge();
  })
  .catch(showDataLoadError);
