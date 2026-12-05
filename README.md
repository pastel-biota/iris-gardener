# 🌷 Iris Gardener

A management console for [Iris](https://github.com/pastel-biota/iris): browse the photos, and edit tags and whitelists for many photos at once.

- **Photo list**: list or grid view, infinite scroll, filter by tag (server side) or by whitelist state (over the loaded photos)
- **Bulk tag editing**: select photos (click, shift-click for ranges, or "select all"), then add or remove tags on all of them. Each tag shows how many of the selected photos already have it
- **Bulk whitelist editing**: the same, for which entities may see the selected photos
- Sign in to any Iris instance by its origin URL. The session is kept in `localStorage`

Built with React Router (SPA mode), shadcn/ui, and TanStack Query.

## Requirements on the Iris side

1. **Whitelist API**: needs `GET /whitelists` and `POST /whitelists/revoke` (Iris branch `feat/whitelist-read-revoke`). On an older Iris, the photo list and tag editing still work, but the whitelist features are turned off.
2. **CORS**: add this console's origin to Iris' config:
   ```toml
   [ingest]
   cors_origin = ["http://localhost:5174"]
   ```
3. **Account**: whitelist operations need an `administrator = true` user. Tag editing works for any user (and only on photos that user can see).

## Development

```sh
pnpm install
pnpm dev        # http://localhost:5174
pnpm typecheck
pnpm build      # static SPA in build/client/
```

## How bulk editing talks to Iris

- **Tags**: Iris has no bulk tag endpoint, so each selected photo is re-read (`GET /photos/{id}`) and written back with the new tags (`PUT /photos/meta`), 4 at a time. Re-reading right before writing avoids overwriting changes made elsewhere.
- **Whitelist**: one request per changed entity covers the whole selection.
- Iris' photo list is served from its SQLite index, which catches up with metadata writes a few seconds later, so the console updates its own cache from the write responses instead of refetching.

## Harness manager (`/harness`)

Edits the coding-agent harness of a repository: its principles, architecture, rules, checks and extra sections. The harness is stored as `harness/harness.json` in that repository; saving also regenerates `AGENTS.md` and `CLAUDE.md` (which just imports `AGENTS.md`) there. Don't edit those two by hand: the Output tab flags them when they no longer match the harness.

- **Dev server only**: the page reads and writes files in a local checkout through endpoints that `pnpm dev` adds (`server/harness-plugin.ts`). The static build shows a notice instead.
- **Which repository**: `../iris` by default; set `HARNESS_REPO=/path/to/repo` (in the shell or in `.env`) to change it.
- **Loopback plus an allowlist**: the endpoints refuse clients that aren't on this machine (SSH port forwards count as local) unless their address is in `HARNESS_ALLOWED_IPS`, and always refuse cross-origin requests and non-JSON bodies, even when the dev server listens on every interface.
  - `HARNESS_ALLOWED_IPS` takes IPs or CIDR ranges, comma-separated, either in `.env` (git-ignored) or in the shell, which wins: `HARNESS_ALLOWED_IPS=192.168.1.20,10.73.10.0/24 pnpm dev --host`. A malformed entry stops the dev server at startup.
- **Concurrent edits**: `harness.json` may also be changed by hand or by an agent. A save started from an older version is refused, and the page offers to load the new version or overwrite it.
- The schema, the validation and the Markdown renderer are in `app/lib/harness/`, shared by the page and the dev-server plugin.
