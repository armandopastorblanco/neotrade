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
- What the shared stock scan reads (`universe`, `scan_settings`) is common to everyone and editable by `admin` in `user_roles` only, because its signals land in the shared `opportunities` catalogue.
- Signal rules and indicators are pure functions in `src/lib/scan/`, and fundamental scoring in `src/lib/fundamentals.ts`, both tested, because the AI and the pages must never decide a level or a score.
- Every user-owned table has a `user_id` defaulting to `auth.uid()` and an owner-only policy, because the app must open to several people without a schema change.
- `opportunities` is a shared catalogue; each person's status lives in `opportunity_statuses`, because the same opportunity can be followed by one person and ignored by another.
- Trading maths (P&L, statistics, position size, alerts) stays in pure functions in `src/lib/trading.ts` with tests in `src/test/trading.test.ts`, because pages must agree on the same figures.
- Every visible text comes from `src/lib/i18n/` (`fr.ts` is the typed source, `en.ts` and `es.ts` follow it) through `useI18n()`, and number fields use `useNumberText`, because a missing translation must fail the typecheck and separators differ by language.
- Whether sign-ups are open is set twice, in the auth settings and in `src/lib/config.ts`, because the form must not offer what the server refuses.
- The app is dark only: tokens sit in `:root` in `src/styles.css` with no `.dark` block, because there is no light theme.
