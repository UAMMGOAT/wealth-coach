# Data contract

Units, calculation rules and saved state. The reference numbers are the acceptance fixture; tests get the confirmed household from `tests/fixtures/family.ts`.

## Units, dates and budget

- Amounts are Canadian dollars, income is monthly after tax. Not cents: moving to minor units is planned (ARCHITECTURE 3.2).
- The demo's "today" is 2026-10-27 and plans start in 2026-11 (month index 0). `wantBy` is YYYY-MM; `flexible=false` means a fixed month.
- Each month counts income and spending, then allocates, then buys. Ongoing costs start the month after a purchase. Interest, returns, inflation and tax changes are left out.
- Sample household: income 6,000; bills 2,500; everyday 1,600 (800 essential); debt 400. Free surplus 1,500, must-pay 3,700. Emergency fund 500 and education 300 a month leave 700 for purchases.
- Starting purchase money = chequing 3,000 − buffer 3,000 = 0. Below the buffer it stays negative.

## Unknown and invalid values

- `null`, `undefined` and blank mean unknown; only an explicit 0 means zero. An unknown payment, price or ongoing cost blocks plan calculations.
- Negative amounts, non-finite numbers, numeric strings and fractional debt months are invalid. A negative surplus is a valid result.
- `debts=[]` means no debt; a missing list does not. `ef.months=null` and `ef.necessary=null` mean "use the suggestion" and "derive from bills".
- `getFinancialSnapshot(state)` returns `status` (`ready`, `needs_info` or `invalid`), missing and invalid fields, context, facts and calculations. It is read-only.
- In the panel, clearing a known number blocks saving; filling some unknown numbers can be saved while others stay blank (#86).

## Buffer rule and feasibility (#18)

Purchases may only use chequing above the buffer. The engine compares the purchase fund with and without purchases, month by month:

- with purchases, the fund can't go below 0;
- in a month already below 0 without them, a purchase can't push it lower;
- the largest difference is `short`, first seen in `shortMonth`; `short > 0` means infeasible.

The same rule covers plan A's shortfall, B/C/D scheduling, the purchase list (alone and together) and checks of the confirmed plan. The simulation covers 36 months (2026-11 to 2029-10); a wanted month outside it is invalid.

## Number references (calcRef, #19)

Amounts trace back to their calculation. Code: `calc-ref.ts`, `calc-explain.ts` and `calc-ui.ts` in `src/legacy/`.

- **Format:** `<key>@<fingerprint>`, e.g. `sc.A.short@13rodm8`. The fingerprint hashes the engine version, the data version and the inputs that calculation reads.
- **Inputs:** `cf.*` and `alloc.*` use the profile; `sc.*` and `ind.*` add purchases, priorities, rules and preferences; `ef.*` adds the confirmed plan. `fact.<path>` points to a value the user gave.
- **Explaining:** `explainCalc(state, ref)` recalculates and returns the value, formula, inputs (fact, setting, rule or calculated), notes and date. It returns `stale` when inputs changed, `unknown` for an unrecognized reference and `needs_info` when data is missing.
- Raise `ENGINE_VERSION` when a formula changes; every older reference becomes `stale`.

## Expiry and write-once (#25)

`src/legacy/state-guard.ts`:

- Cards that lead to a write store `basis`, the fingerprint of their inputs. If the inputs change, confirming saves nothing and the card offers updated numbers.
- Each confirmed write first records an idempotency key in the append-only `state.events`, so a repeat tap or refresh doesn't write twice.
- If localStorage can't be written, the page says changes will be lost on refresh.

## Decision log (#26)

Each confirmation adds to `state.decisions` the expected outcome (purchase months and prices, allocations, the month the emergency fund fills) and the assumptions behind it. The monthly review compares them with current numbers and explains differences from changed inputs; if nothing changed, it says so. Entries aren't edited, only reconciliations are added. Code: `src/legacy/decision-log.ts`.

## When a confirmed plan stops holding (#30)

After each change the confirmed plan is rescheduled with the latest data. If a purchase moves later, no longer fits, breaks the buffer or isn't in the plan, `plan.stale` records when and why, and the coach offers a new comparison. The model sees the same flag in its snapshot. Code: `src/legacy/plan-health.ts`.

## Rules, preferences and basis

- **Rules** (`memory.ts`): `no-ef-cut` and `keep-edu`, saved only from a confirmation card, with source and date. Plans that break one stay visible but can't be chosen. Replaced rules are kept as `superseded`.
- **Coach profile** (`coach-profile.ts`): the usual trade-off (`postpone`, `cheaper` or none) and answer length. It changes the ranking, never the numbers, and the coach says when it changed the recommendation.
- **Basis** (`basis.ts`): "Why?" on a plan shows the numbers used, constraints met, the difference from the recommended plan, ranking reasons and limits. The AI coach gets the same data.

## Stress scenario (#37)

"What if investments drop 20%?" applies a 5–90% drop to education and retirement money and leaves cash alone. Custom accounts follow their asset mix. It is a scenario, not a forecast, and changes nothing. Code: `src/legacy/stress.ts`.

## Starting points and guides

- Two guides (`segments.ts`): people starting out, and families with children. They change question order and visible areas, never the numbers; suggested settings still need confirming.
- Three starting points: the sample family, Sam (19, filing taxes for the first time) and blank. Blank leaves skipped answers as `null`. The starting point can change only before anything is confirmed.
- For Sam, `benefits.ts` estimates the CGEB for July 2026 to June 2027 in the simplest case only (single, at least 19, no children, net income up to 11,564): 445 a year, 111.25 a quarter. In other cases it gives no number and points to the CRA.

## Saved state

- `State.version = 4` is the storage format; `State.dataVersion` is the sample data revision. v3 upgrades without changing any value.
- An unknown, newer or damaged save is backed up under `xiaoxiaodewo-demo-en-recovery` before a new demo opens. If the backup fails, the original isn't overwritten. (`xiaoxiaodewo` is the project's former name, kept so saved progress still loads.)

## Reference values

Free surplus 1,500; purchase budget 700; emergency fund target 11,100. A is 600 short. B buys the vacuum in 2027-05. C buys a 1,200 laptop in 2027-01. D saves 100 less into the emergency fund for 6 months, leaves education at 300 and fills the fund in 2027-10 instead of 2027-09.
