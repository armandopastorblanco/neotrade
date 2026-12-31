<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Private pages live under `src/routes/_authenticated/` and read or write through the browser Supabase client in `src/lib/data.ts`, except calls that need a secret key, because row-level security already limits every row to its owner.
- Scheduled work is an App Workflow under `src/lib/workflows/`, and server logic is a TanStack server function, because this stack does not use edge functions.
- Prices are read once for everyone (`universe`, editable by `admin` in `user_roles` only, and `market_data`, written by the scan only), then each person's `settings` are applied to them, because readings are limited and thresholds are personal.
- A preference is a typed column of `settings`, listed in `src/lib/preferences.ts`; a trigger raises `version` and fills `settings_history`, because no path may change a setting without a trace.
- The scan, the settings preview and the recommendation card share `src/lib/scan/evaluate.ts` and `rules.ts`, because a page that follows other rules would lie.
- A row of `fundamental_reports` is never changed after it is saved, its card copy included, because the history must show what was true that day.
- Signal rules and indicators are pure functions in `src/lib/scan/`, and fundamental scoring in `src/lib/fundamentals.ts`, both tested, because the AI and the pages must never decide a level or a score.
- Every user-owned table has a `user_id` defaulting to `auth.uid()` and an owner-only policy, because the app must open to several people without a schema change.
- A scanned row of `opportunities` belongs to the person whose settings created it (`user_id`, `settings_version`), and only examples have no owner; the status lives in `opportunity_statuses`, because people cannot write in `opportunities`.
- Trading maths (P&L, statistics, position size, alerts) stays in pure functions in `src/lib/trading.ts` with tests in `src/test/trading.test.ts`, because pages must agree on the same figures.
- Every visible text comes from `src/lib/i18n/` (`fr.ts` is the typed source, `en.ts` and `es.ts` follow it) through `useI18n()`, and number fields use `useNumberText`, because a missing translation must fail the typecheck and separators differ by language.
- Whether sign-ups are open is set twice, in the auth settings and in `src/lib/config.ts`, because the form must not offer what the server refuses.
- The app is dark only: tokens sit in `:root` in `src/styles.css` with no `.dark` block, because there is no light theme.
- A company's figures come through `src/lib/company.server.ts`, which picks the source by market, and yearly accounts from any source become `AnnualYear` rows rated by `src/lib/annual-figures.ts`, because every source must follow the same formulas.
- Annual reports are read as a stream (`src/lib/esef/facts.ts`) and their accounts shared in `annual_accounts`, written by the server only, because one report can weigh 30 MB and the site is often unreachable.

- Portfolio parsing, weighted averages and duplicate matching are pure functions under `src/lib/portfolio/` (`parse.ts` Revolut, `model.ts` template and linked columns, `match.ts`), tested; only authenticated server functions and the weekly workflow write its owner-scoped tables, because each import must be idempotent.
- Every movement source (file, sheet, typed) writes `portfolio_movements` with its `source` through `import.server.ts` or `manual.server.ts`; only typed rows may change, and an import replaces one in place, because its note and order link must survive.
- Sheet addresses live in `portfolio_sheets`, whose address columns the browser has no grant on, because a shared link opens the whole sheet.
- Charts only read: `src/lib/scan/chart.server.ts` never saves prices or signals, because looking must not change a signal. Levels are pure in `src/lib/scan/chart.ts`.
- Orders are never sent to a broker: `src/lib/orders.ts` and `order-match.ts` hold the pure rules, and only `orders.server.ts` links a movement to a ticket, because a wrong link would falsify a position.
- Sell rules are pure in `src/lib/sales.ts`; `sales.server.ts` alone writes `sell_cards`, one row per position, and `portfolio_positions.trailing_stop`, because the scan, the sync and the button must agree.
- Technical analyses keep their figures and verdict in pure `src/lib/technical-analysis.ts`; `technical-analysis.server.ts` reads prices without saving them and `technical-analysis-ai.server.ts` only words the saved figures, because the AI must never decide a level or a verdict.

- Preselection lives in `src/lib/preselection/` and its durable workflow; market history is shared and server-written, candidates are owner-scoped, and signal rules remain in `scan/rules.ts`, because selection must never become a second signal engine.
- Portfolio quote refresh reuses `yahoo.server.ts` readers and only changes valuation; sell cards continue to use complete daily bars, because intraday quotes must not decide a sale.
