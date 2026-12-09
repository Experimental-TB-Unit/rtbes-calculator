# RTBES Calculator

Responsive web calculator for the **RUTI-TB Evolution Score (RTBES)**. It can
score a single chest radiograph or an unlimited longitudinal series. It reports
two separate results: an activity score and a chronic findings score.

## Use the calculator

Current version: **1.0.0**.

Open the published GitHub Pages site in a current browser. No account is
required. Calculations occur locally in the browser and no observations are
sent to a server by the calculator.

Use coded cases only. Do not enter names, medical-record numbers, dates of
birth, images or free-text patient information. Press **Save case on this
device** to reopen a case in the same browser for later follow-up. Download a
JSON backup to move or protect the case outside that browser.

This calculator is intended for research, education and independent
evaluation. It does not interpret radiographs or provide diagnostic or
treatment recommendations.

## Attribution

**RTBES authors:** Cristina Vilaplana\*, Jordi Bechini\*, Patrícia Cuadras  
\*Jordi Bechini and Cristina Vilaplana contributed equally and led the
development of RTBES.

**Copyright and institutional owner:** Germans Trias i Pujol Research Institute
(IGTP).

When reporting results obtained with the calculator, cite the
[user guide](https://doi.org/10.5281/zenodo.24872693) and report the calculator
version used. See [`CITATION.cff`](CITATION.cff).

## Access and reuse

The hosted calculator is freely available for anyone to use. Commercial reuse
of the calculator or its source code requires prior written authorisation
from IGTP. See [`TERMS_OF_USE.md`](TERMS_OF_USE.md).

## Technical verification

The 1.0.0 release changes version labels and citation text, not scoring rules.
The 1.0.0-rc8.2 baseline passed 39 deterministic scoring and file-transfer tests plus
14 clinician-facing interface contract tests. The
static build is responsive and contains no image upload, telemetry or central
patient database. See [`VERIFICATION.md`](VERIFICATION.md) for the exact scope
and outstanding release checks.

The saved-case area now includes search, case counts and backup reminders.
Excel opens with a clinician-facing summary containing one row per CXR; the
technical long-format observations remain available for validated re-import.
The current case can also be printed or saved as a clinical PDF report, and
the longitudinal chart can be downloaded or copied as a PNG.

Anonymous usage analytics are prepared but disabled in this package. They
become available only after an authorised Plausible domain is configured; see
[`ANALYTICS_SETUP.md`](ANALYTICS_SETUP.md). Until then, no consent dialog is
shown and no analytics event is sent.

## Developers

Requires Node.js and npm:

```sh
npm ci --ignore-scripts
npm test
npm run build
```

`dist-web/` is the GitHub Pages build and `dist-offline/RTBES.html` is the
self-contained offline build.
