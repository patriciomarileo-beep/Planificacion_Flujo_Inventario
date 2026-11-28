# V2 automatic financial-source boundary (F.1)

Automatic planning never reads or restores `TB_FLUJO_INVENTARIO_ANUAL`. This applies to general Brand/Class, intermediate Gender/Type, business breakdowns, opening references, receipt anchors, and automatic Collection reconstruction. V1 persistence is unchanged.

## Runtime boundaries

- The projection workspace no longer mounts the annual-plan reader or merges saved months/business details. The obsolete V2 hook is inert and carries no retained plan state. The grid adapter no longer accepts a persistence plan for previous-year sales, coverage or GMROI.
- The V2 automatic transport and planning cache reject both logical and private annual-plan URLs before network or cache reuse. The retired V2 endpoint returns 410 after authorization and imports no annual store or BigQuery client.
- `originalSourcesOnly` ignores any supplied saved months and disables historical receipt fallback and missing-as-zero in the automatic projection. Financial equations, rounding and legacy technical simulations are preserved.
- The 2026 automatic financial cutoff is September itself, including a supported zero close. Missing September cannot fall back to August; October actual closing cannot become the opening anchor. Commercial source-selection rules remain unchanged.
- Historical general-sheet receipts require original financial receipt evidence. Their absence remains null, as does the residual adjustment that would need that receipt. Existing historical GT reconstruction is unchanged.
- Future adjustments are the explicit zero planning assumption, independent of an unknown receipt budget. Missing budgets propagate pending receipts/closings/financial indicators. An unavailable residual is not a zero residual.
- `saved-plan` anchors are rejected by both receipt allocation paths. The intermediate automatic boundary also rejects historical-reference budgets; it does not silently reinstate the 2025 hypothesis.

## Explicit Collection recovery

The existing advanced **Recuperar plan guardado compatible (opcional)** action is retained. Only an explicit selection sends `recuperarPlan=1` on the specific Collection/Gender/Type reconstruction request. Default requests do not read even the annual table metadata. Server cache, in-flight requests and client cache are separated by the requested recovery mode. Automatic reconstruction strips retained plan rows/metadata/errors. The explicit mode stays inside the Collection reconstruction context; it does not publish a general receipt anchor or alter the automatic GT snapshot.

The only remaining executable annual-table SQL in V2 is this explicitly requested Collection recovery. No automatic annual request or query remains. Existing legacy `savedMonths` and saved-provenance types remain for compatibility/isolated regression; they are not automatic data sources.

## Technical regression, not production budget

`baseReceiptAnchor(..., { historicalHypothesis: true })` is used only by isolated regression tests. Together with captured original financial history it reproduces the former October–December 2025 nominal receipt hypothesis and the unchanged minimum/coverage engines. No production caller opts in. The original numerical assertions (13.718194222 MM$ attributed and 1621.658830408 MM$ residual) remain unchanged.

Production future budgets are currently pending without an authorized source or explicit local assumption. This hito does not authorize a new estimator or the blocked purchases source. Commercial forecasts and the GT September reconstruction remain available; future closing, DF, target OTB and residual require sufficient financial inputs and must remain pending where those inputs are missing.

## Validation

Run the repository Node `.test.mjs` suite with all BigQuery integration opt-ins disabled; `npm run lint` runs TypeScript in this repository. The fixture-only browser script is `scripts/menus/flujo-inventario-gtc/verify-original-financial-sources.browser.mjs`; its arguments match the existing migration browser check: commercial reader capture, Collection replay capture, pre-change project directory, output directory, monthly commercial fixture, joint snapshot fixture and original financial-history capture. Use `GTC_BROWSER_TOOLCHAIN_PACKAGE` to point to an already installed esbuild/Playwright toolchain. The browser intercepts API requests and performs no live BigQuery reads or writes.
