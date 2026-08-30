# LaxFinder WebMCP

LaxFinder WebMCP is a browser-based college lacrosse discovery experience with two read-only site tools registered through `document.modelContext.registerTool`. An AI agent can search the Finder's loaded data or open a program's details while the same filters, result count, map markers, and detail panel stay visible to the person using the page.

This public-repository candidate intentionally ships with a small fixture: **12 real, sanitized program records and nine matching admissions rows**. It does not include LaxFinder's separate 1,331-program production dataset. See [DATA_NOTICE.md](DATA_NOTICE.md) before using or redistributing the fixture.

The validated full-data release candidate is available at:

**https://stellar-moonbeam-c67b2a.netlify.app**

## WebMCP tools

### `search_lacrosse_programs`

Searches the loaded fixture and synchronizes the visible Finder UI. Supported inputs are:

- `gender`
- `division`
- `state`
- `academicTheme`
- `schoolName`
- `limit` (1–25)
- `unsupportedCriteria` (reported transparently, never silently applied)

Results are bounded to 25 summaries. The tool does not infer enrollment, school size, recruiting outcomes, geographic regions, or other fields absent from the data.

### `get_program_details`

Accepts an exact stable `programId`, returns public-facing program and available admissions information, and opens the matching visible detail panel. It never follows team or admissions links.

Both tools declare `readOnlyHint: true`, reject unknown properties, validate all inputs, and expose no filesystem, arbitrary network, account, messaging, form-submission, or mutation capability.

## Try the fixture

Requirements: Node.js 18 or newer.

```bash
npm start
```

Open `http://127.0.0.1:4174`.

A representative search is:

> Show me women's lacrosse programs in Colorado with Health Sciences.

The fixture returns four programs: Colorado Mesa University, Regis University, University of Colorado - Boulder, and Colorado State University. Searching for `Colorado Mesa` returns its women's and men's fixture records. A supported zero-result example is `Women + Arizona + Health Sciences`.

Run the complete deterministic suite with:

```bash
npm test
```

The tests enforce the exact 12-program allowlist and nine admissions rows; verify tool registration, schemas, validation, result bounding, searches, details, visible-map/detail bridge calls, and sanitization; and confirm the deterministic Advisor fallback makes no external or OpenAI calls.

## How visible synchronization works

1. The browser loads the sanitized fixture CSVs and initializes the normal Finder controls and Leaflet map.
2. `site/webmcp-tools.js` creates the two tool definitions.
3. When `document.modelContext.registerTool` exists, the top-level page registers both tools. Browsers without WebMCP continue to work as an ordinary Finder.
4. Tool calls use the narrow bridge installed in `site/app-wcla-batch-3.js`.
5. Search calls update the same filter state, markers, map view, and result count a person can inspect.
6. Detail calls open the same panel a person can open manually.

## Repository layout

```text
.
|-- site/
|   |-- data/                       # 12-program fixture; not production data
|   |-- app-wcla-batch-3.js         # Existing Finder plus narrow WebMCP bridge
|   |-- webmcp-tools.js             # Tool schemas, validation, registration
|   `-- ...                         # Existing UI and Advisor fallback
|-- netlify/functions/              # Existing deterministic Advisor fallback
|-- public-demo-mode.test.js        # Advisor regression contract
|-- webmcp-tools.test.js            # WebMCP, fixture-boundary, and data contracts
|-- DATA_NOTICE.md                   # Fixture scope, attribution, license boundaries
|-- CHALLENGE_BUILD.md               # Pre-existing work vs. challenge additions
|-- preview-review-server.js         # Dependency-free local preview
`-- netlify.toml
```

## Challenge scope

The Finder UI, map, filters, CSV-loading pipeline, detail panel, and deterministic Advisor fallback predate the WebMCP challenge. The challenge work adds the two WebMCP tools, the narrow visible-UI bridge, strict contracts, tests, documentation, and isolated release packaging. [CHALLENGE_BUILD.md](CHALLENGE_BUILD.md) records the distinction and validation evidence.

## Data and licensing

The MIT license in [LICENSE](LICENSE) applies to the software in this repository. It does not automatically relicense fixture data, school information, third-party data, names, marks, map data, or external services. [DATA_NOTICE.md](DATA_NOTICE.md) describes the fixture boundary and source attributions without asserting rights that have not been established.

The application displays OpenStreetMap attribution in the map UI. Admissions fields in the fixture are attributed to the U.S. Department of Education College Scorecard API where present. Third-party browser libraries retain their own licenses.

## Limitations and future direction

- WebMCP availability depends on the browser or agent environment exposing `document.modelContext.registerTool`.
- The repository fixture is deliberately too small for comprehensive college discovery and is not a replacement for the hosted full-data experience.
- LaxFinder provides discovery data, not admissions, recruiting, eligibility, or roster-placement advice.
- A future direction is opt-in reverse recruiting, where athletes could choose to share profiles with programs. That capability is not implemented here.

## Security notes

No API key is required for the WebMCP tools. The source and tests contain no deployed credentials. URL outputs are restricted to HTTP/HTTPS and are returned as data rather than followed automatically. Internal workbook, cleanup, matching, and verification metadata are excluded from the public runtime schema.
