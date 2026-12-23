# Submitting Zakgeld to the HACS default catalog

This repository is prepared for the `integration` category in
[`hacs/default`](https://github.com/hacs/default). Preparation does not submit it
or make it a default repository. It can already be installed as a custom repository.

The repository owner is `dsgepers`, the integration domain is `zakgeld`, and the
catalog entry must be exactly:

```json
"dsgepers/zakgeld"
```

## Validation and release evidence

The [Validate workflow](https://github.com/dsgepers/zakgeld/actions/workflows/validate.yml)
runs the official **HACS** and **Hassfest** actions on pushes, pull requests,
published releases, weekly, and on demand. No HACS checks are ignored. The
[Tests workflow](https://github.com/dsgepers/zakgeld/actions/workflows/test.yml)
also exercises the ledger, Home Assistant registration, and terminal interactions.

The [1.3.1 release](https://github.com/dsgepers/zakgeld/releases/tag/v1.3.1)
contains the initial HACS preparation and links to the successful validation run
completed before publication. For a later submission, use the latest release and
fresh successful validation runs rather than assuming old results still apply.

## Repository requirements

- Public, active GitHub repository with a description, issues enabled, relevant
  topics, a recognized MIT license, and `@dsgepers` as code owner.
- Exactly one integration in `custom_components/zakgeld/`; all Python, frontend,
  translations, and brand files needed at runtime are in that directory.
- `hacs.json` has a name, renders the README, and declares Home Assistant
  **2026.12.3** as the minimum supported version. This is the version used in
  automated tests and installation checks; older versions are not claimed.
- `manifest.json` identifies the integration, configuration flow, version,
  dependencies, documentation, issue tracker, requirements and owners.
- `strings.json` is the canonical English configuration text; English, Dutch, German, Spanish and French
  translations are included for configuration, entities, actions and the terminal.
  A shared dashboard-language override can force a language; Automatic follows
  Home Assistant and falls back to English for unsupported languages.
- Local brand assets are bundled in `custom_components/zakgeld/brand/`:
  `icon.png` (256×256) and `icon@2x.png` (512×512), with transparency. The original
  MIT-licensed vector is `assets/zakgeld-icon.svg`; regenerate with
  `./scripts/render-brand.sh` after installing `rsvg-convert` from librsvg.
- The integration is not limited to any country: accounts are local, and each
  account can use any supported ISO currency. Therefore no `country` filter is set.
- A GitHub release must be published **after** the validation actions pass.

Local brand images are supported by Home Assistant from 2026.3 onward and accepted
by the current HACS brands check. A separate `home-assistant/brands` pull request
is not needed for this integration's supported Home Assistant versions.

## Before opening the catalog PR

1. Re-read the current [HACS inclusion requirements](https://github.com/hacs/documentation/blob/main/source/docs/publish/include.md)
   and the upstream [pull request template](https://github.com/hacs/default/blob/master/.github/PULL_REQUEST_TEMPLATE.md).
2. Confirm that installing the latest release as a **custom repository**, category
   **Integration**, works. Configure an account and check the terminal; use a test
   account rather than changing an existing household balance.
3. Run **Tests** and **Validate** against the exact changes intended for release.
   Both validation jobs must pass with no disabled checks. Check that the selected
   run is on the intended commit, not an earlier successful run.
4. Publish a GitHub release after those successful runs. A Git tag alone is not
   sufficient. Keep the release tag aligned with `manifest.json`'s version.
5. Save links to that release and the successful HACS and Hassfest job runs. The
   catalog PR template requires those links; workflow landing pages are not
   substitutes for a particular successful run.
6. In a **personal fork** of `hacs/default`, create a branch from current upstream
   `master`. Add `dsgepers/zakgeld` to the JSON array in the root `integration`
   file, preserving its alphabetical sorting and exact capitalization. Change
   no other catalog entries.
7. Complete the current upstream PR template truthfully, enable maintainer edits,
   and open the PR from the personal fork. Catalog inclusion is subject to HACS
   review; local validation does not guarantee acceptance.

No fork, catalog PR, or external brands PR is created by this preparation.

## Local checks

```sh
.venv/bin/pytest -q
npm ci
npm run test:frontend
docker run --rm -v "$PWD:/github/workspace" ghcr.io/home-assistant/hassfest
```

The HACS action also checks live GitHub repository metadata and catalog rules; use
its GitHub Actions run as the authoritative HACS validation result.

Requirements last reviewed: 2026-12-23.
