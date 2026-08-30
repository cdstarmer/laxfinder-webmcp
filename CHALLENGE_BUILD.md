# WebMCP Challenge Build

## Build identity

- Release candidate: `laxfinder-webmcp-rc1-20260829`
- Validated hosted build: https://stellar-moonbeam-c67b2a.netlify.app
- Hosted release validation completed: 2026-08-29
- Public repository form: fixture-data reference implementation

The hosted release candidate and this repository candidate serve different purposes. The hosted build retains the separately managed 1,331-program runtime dataset. This repository contains only the 12-program fixture described in `DATA_NOTICE.md`. The hosted build was not rebuilt or redeployed to create this repository.

## Work that existed before the challenge

- Finder page structure and visual design
- College lacrosse program map, markers, filters, search, result counts, and detail panel
- Static CSV loading and program/admissions data model
- Existing school, team, and admissions links
- Deterministic Advisor demo, translation contract, UI, and serverless fallback functions

## Work added for the challenge

- Imperative registration through `document.modelContext.registerTool`
- `search_lacrosse_programs`
- `get_program_details`
- A narrow bridge between tool calls and the existing visible Finder state
- Feature-detection fallback for browsers without WebMCP
- Strict schemas, runtime input validation, read-only annotations, bounded results, and URL filtering
- Contract coverage for registration, valid and invalid calls, zero/multiple results, school lookup, details, sanitization, and visible UI bridge calls
- Isolated deployment and release-candidate validation
- Fixture-only public repository packaging, data notice, challenge history, and publication checks

## Tool behavior

`search_lacrosse_programs` operates on the data already loaded into the page. A successful call updates the visible filters, result count, map markers, and map view before returning a structured response.

`get_program_details` accepts an exact stable program ID, opens the corresponding visible detail panel, and returns sanitized program and available admissions fields. Neither tool follows links or performs a mutation.

## Validation record

The release candidate was checked in ordinary desktop and ChatGPT Work / Cloud Browser paths. The visible Finder loaded, filters and school search worked, details opened, the two tools registered in the WebMCP-capable cloud browser, and tool calls synchronized with the page. The frozen hosted package matched its approved manifest at validation time.

This fixture repository adds deterministic assertions for:

- exactly 12 allowlisted program IDs and nine admissions rows
- four `Women + Colorado + Health Sciences` matches
- two Colorado Mesa school-name matches
- a supported zero-result search
- exact details lookup for Colorado Mesa's women's program
- two read-only tools and duplicate-registration protection
- schema bounds, invalid input rejection, result truncation, sanitized outputs, and no frontend API keys
- zero external/OpenAI calls in the deterministic Advisor fallback test

Run all checks with `npm test`. Run the local page with `npm start` and open `http://127.0.0.1:4174`.

## Deliberate exclusions

- the full 1,331-program dataset
- credentials, environment files, logs, screenshots, recordings, deployment archives, and internal recovery notes
- source-workbook and source-tab metadata, notes, cleanup fields, admissions match diagnostics, and internal verification dates
- production deployment configuration changes or production mutations
- reverse-recruiting, athlete-profile submission, messaging, account, or roster-placement capabilities

## Future direction

An opt-in reverse-recruiting experience is a possible future direction: athletes could choose what profile information to share and programs could discover potential fits. It is not part of this release and should not be represented as implemented.
