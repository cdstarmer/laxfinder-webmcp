# Data Notice

## Fixture-only repository

This repository contains a deliberately small demonstration fixture:

- 12 real, sanitized college lacrosse program records
- nine real, sanitized admissions-source rows associated with ten of those programs
- two Colorado Mesa University program records (women's NCAA Division II and men's NCAA Division II)

The fixture is a reviewed subset of a separately maintained LaxFinder dataset. The full 1,331-program dataset is **not included**, is not required to run the repository, and is not licensed or offered through this repository.

No synthetic school or program record was invented for the fixture. Fields excluded from the public runtime data include source-workbook references, source tabs, notes, match methods and scores, cleanup metadata, and internal verification dates.

## License boundary

The repository's MIT license applies to the software. It does not automatically grant rights in the fixture data, school names or marks, third-party datasets, map data, linked sites, or other externally sourced material. The fixture is provided to demonstrate the software and WebMCP contracts; users are responsible for evaluating any rights needed for uses beyond that purpose.

This notice records the release boundary and attributions. It is not a legal conclusion about ownership, copyrightability, database rights, trademark rights, or the terms of any upstream source.

## Admissions attribution

Where present, the fixture's admissions and cost fields identify the **College Scorecard API** as their source. College Scorecard is provided by the U.S. Department of Education:

- https://collegescorecard.ed.gov/data/documentation/
- https://catalog.data.gov/dataset/college-scorecard

The source name and data year remain in the fixture. Internal matching and verification metadata are excluded.

## Map attribution

The application uses Leaflet to display map tiles and shows OpenStreetMap attribution in the UI. OpenStreetMap data is made available under the Open Data Commons Open Database License:

- https://www.openstreetmap.org/copyright
- https://opendatacommons.org/licenses/odbl/

This notice does not assert that every fixture coordinate originated from OpenStreetMap.

## Third-party browser libraries

The page loads Leaflet, Leaflet.markercluster, and Papa Parse from public CDNs. Those projects retain their own licenses and notices. External school, team, and admissions links are provided for reference; their content is not part of this repository.

## No endorsement or recruiting guarantee

School and organization names identify real programs. Their inclusion does not imply endorsement, affiliation, current roster availability, admissions eligibility, or recruiting outcomes. Users should verify material facts with the relevant institution.
