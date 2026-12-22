# 🌷 Iris Gardener

A management console for [Iris](https://github.com/pastel-biota/iris): browse the photos, and edit tags and whitelists for many photos at once.

- **Photo list**: list or grid view, infinite scroll, filter by tag (server side) or by whitelist state (over the loaded photos)
- **Bulk tag editing**: select photos (click, shift-click for ranges, or "select all"), then add or remove tags on all of them. Each tag shows how many of the selected photos already have it
- **Bulk whitelist editing**: the same, for which entities may see the selected photos
- **Upload**: choose or drop many photos at once, or import them from a camera connected over USB. Uploads run in the background, so you can go on browsing and editing meanwhile
- Sign in to any Iris instance by its origin URL, or to a fixed one (see [Docker](#docker)). The session is kept in `localStorage`

Built with React Router (SPA mode), shadcn/ui, and TanStack Query.

## Requirements on the Iris side

1. **Iris version**: v4.2.0 or later, for the whitelist API (`GET /whitelists`, `POST /whitelists/revoke`). On an older Iris, the photo list and tag editing still work, but the whitelist features are turned off. Downloading the original / RAW files (`GET /photos/{photo_id}/files/{file_name}`) needs v4.3.0 or later, as does importing RAW files. Images without EXIF can be uploaded to v4.3.0 or later only.
2. **CORS**: add this console's origin to Iris' config:
   ```toml
   [ingest]
   cors_origin = ["http://localhost:5174"]
   ```
3. **Account**: whitelist operations need an `administrator = true` user. Tag editing works for any user (and only on photos that user can see).

## Importing from a camera

"Upload" → "From a camera…" lists the JPEG photos on a camera connected over USB (PTP), and uploads the selected ones to Iris without saving them on the computer.

- It needs a browser with WebUSB (Chrome or Edge), and the console served over HTTPS or from `localhost`.
- The camera's USB (PC connection) mode must be a PTP one, not the card reader one. For photos on a card, use "Choose files…".
- It is written for a FUJIFILM X-T4. Other cameras work only if they support `GetObjectPropList`.
- Photos that were imported from this browser are marked as such. Iris itself rejects a file it already has, so importing one again is harmless.
- RAW files are imported along with the JPEG of the same shot, unless "Include RAW files" is off. Photos imported without their RAW can be imported again to add it. RAW files without a JPEG can't be imported.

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

The image serves the static build with nginx on port 8080. By default, the Iris origin is entered on the login screen. To fix it to one Iris, set `IRIS_ORIGIN`; the login screen then shows it but doesn't let it be changed, and sessions for another Iris are signed out:

```sh
docker run -p 5174:8080 -e IRIS_ORIGIN=https://iris.example.com iris-gardener
```

This is the origin that the browser connects to, so an address internal to the containers' network doesn't work. Without the image, edit `config.json` next to `index.html` instead.

nginx sends a Content-Security-Policy and other security headers (`docker/security-headers.inc`). With `IRIS_ORIGIN` set, the console can only connect to that Iris; without it, to any origin, since the Iris is entered on the login screen. Serve the console and Iris over HTTPS when they are reachable from other machines: the password and the session token are sent to Iris.

Add the origin you open the console from to Iris' `cors_origin`. A compose setup that runs Iris and this console together is in [Iris' `examples/`](https://github.com/pastel-biota/iris/tree/main/examples).

## How uploading talks to Iris

Each photo is one `POST /photos`, 2 at a time. They are queued in the page, so closing or reloading the tab drops the ones that aren't sent yet (the browser asks first). Iris generates the resized images after it answers; the list is refreshed for them a few seconds later.

## How bulk editing talks to Iris

- **Tags**: Iris has no bulk tag endpoint, so each selected photo is re-read (`GET /photos/{id}`) and written back with the new tags (`PUT /photos/meta`), 4 at a time. Re-reading right before writing avoids overwriting changes made elsewhere.
- **Whitelist**: one request per changed entity covers the whole selection.
- Iris' photo list is served from its SQLite index, which catches up with metadata writes a few seconds later, so the console updates its own cache from the write responses instead of refetching.
