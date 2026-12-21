# 🌷 Iris Gardener

A management console for [Iris](https://github.com/pastel-biota/iris): browse the photos, and edit tags and whitelists for many photos at once.

- **Photo list**: list or grid view, infinite scroll, filter by tag (server side) or by whitelist state (over the loaded photos)
- **Bulk tag editing**: select photos (click, shift-click for ranges, or "select all"), then add or remove tags on all of them. Each tag shows how many of the selected photos already have it
- **Bulk whitelist editing**: the same, for which entities may see the selected photos
- Sign in to any Iris instance by its origin URL. The session is kept in `localStorage`

Built with React Router (SPA mode), shadcn/ui, and TanStack Query.

## Requirements on the Iris side

1. **Iris version**: v4.2.0 or later, for the whitelist API (`GET /whitelists`, `POST /whitelists/revoke`). On an older Iris, the photo list and tag editing still work, but the whitelist features are turned off. Downloading the original / RAW files needs `GET /photos/{photo_id}/files/{file_name}`, which is on Iris' `main` but not in a release yet.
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

## Docker

```sh
docker build -t iris-gardener .
docker run -p 5174:8080 iris-gardener   # http://localhost:5174
```

The image serves the static build with nginx on port 8080. It needs no configuration: the Iris origin is entered on the login screen. Add the origin you open the console from to Iris' `cors_origin`. A compose setup that runs Iris and this console together is in [Iris' `examples/`](https://github.com/pastel-biota/iris/tree/main/examples).

## How bulk editing talks to Iris

- **Tags**: Iris has no bulk tag endpoint, so each selected photo is re-read (`GET /photos/{id}`) and written back with the new tags (`PUT /photos/meta`), 4 at a time. Re-reading right before writing avoids overwriting changes made elsewhere.
- **Whitelist**: one request per changed entity covers the whole selection.
- Iris' photo list is served from its SQLite index, which catches up with metadata writes a few seconds later, so the console updates its own cache from the write responses instead of refetching.
