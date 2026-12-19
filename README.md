# IFC Viewer

A free, open-source web app for viewing IFC building models in 3D, right in the browser.

**Your files never leave your device.** Parsing and rendering happen entirely client-side, so the app is a static site you can host anywhere, with no backend, database or login.

Built on [That Open Engine](https://docs.thatopen.com) (`@thatopen/components`, `@thatopen/components-front`, `@thatopen/fragments`), the successor to IFC.js, which runs on [three.js](https://threejs.org) and [web-ifc](https://github.com/ThatOpen/engine_web-ifc) (WebAssembly).

## Features

- **Open files**: drag and drop anywhere, or use the file picker. `.ifc` only. You can open several models at once.
- **3D view**: orbit, pan and zoom, a fit-to-model button and a ground grid.
- **Selection**: click an element to highlight it and see its IFC class, Name, GlobalId, attributes and property sets (Psets and quantities).
- **Model tree**: the spatial structure (Project → Site → Building → Storey → elements), with show/hide toggles at every level.
- **Classes**: hide, show or isolate elements by IFC class (walls, slabs, doors…) across all open models.
- **Section planes**: double-click a surface to cut, then drag the arrow to move the plane.
- **Measure**: double-click two points to measure a distance.
- **Screenshot**: save the current view as a PNG.
- **Light and Navy themes**: follows your system setting and remembers your choice.
- **Responsive**: panels become bottom sheets on phones.
- **Large files**: IFC conversion runs in a Web Worker, so the UI stays responsive while a 50+ MB file loads, with a progress bar and a cancel option.
- **Clear errors** for files that aren't IFC, are damaged, or use an unsupported schema.

Supported schemas: **IFC2X3, IFC4 and IFC4X3**.

## Quick start

Requirements: [Node.js](https://nodejs.org) 20.19+ or 22.12+ (see `.nvmrc`).

```bash
git clone https://github.com/northmatter-ai/ifc-viewer.git
cd ifc-viewer
npm install        # also copies web-ifc.wasm into public/wasm/
npm run dev        # http://localhost:5173
```

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload |
| `npm run build` | Type-check, then build the static site into `dist/` |
| `npm run preview` | Serve `dist/` locally to test the production build |
| `npm run typecheck` | Type-check only |

## Deploying

`npm run build` produces a fully static `dist/` folder. The build uses a **relative base path** (`base: "./"`), so the same output works at a domain root, in a sub-path (such as a GitHub Pages project site) or on any static host without changes.

The one server requirement: **`.wasm` files must be served with the MIME type `application/wasm`**. Every host below does this by default, and the repo includes config files that set it explicitly.

### GitHub Pages (included workflow)

1. Push the repo to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main`. [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) builds and deploys the site to `https://<user>.github.io/<repo>/`.

### Netlify

Import the repo. [`netlify.toml`](netlify.toml) sets the build command (`npm run build`), the publish folder (`dist`) and the WASM header. You can also drag `dist/` onto Netlify Drop.

### Vercel

Import the repo. [`vercel.json`](vercel.json) sets the build command, the output folder and the WASM header.

### Cloudflare Pages

Create a Pages project from the repo with build command `npm run build` and output directory `dist`. [`public/_headers`](public/_headers) is copied into `dist/` and sets the WASM MIME type.

### Analytics (optional)

Builds have **no analytics** unless you set an ID at build time. Either a Google Tag Manager container (`GTM-XXXXXXX`) or a Google Analytics 4 measurement ID (`G-XXXXXXXXXX`) works.

| Where | How |
| --- | --- |
| Local build | Copy `.env.example` to `.env` and set `VITE_ANALYTICS_ID=GTM-XXXXXXX` |
| GitHub Pages | **Settings → Secrets and variables → Actions → Variables**: add `ANALYTICS_ID` |
| Netlify / Vercel / Cloudflare Pages | Add the environment variable `VITE_ANALYTICS_ID` in the project's build settings |

When it's unset, no script is loaded and no request is made to Google. The app never pushes file names, model contents or properties to the `dataLayer`. With Tag Manager, keep it that way in the container: don't add triggers or variables that read page text (such as Click Text or DOM element variables), because the model tree and properties panel show file and element names. The ID ends up in the public build, so a repository *variable* is the right place for it, not a secret. If your audience is in the EU or UK, check whether you need a consent banner before enabling it.

### Any other static host

Upload the contents of `dist/`. If your server doesn't already know `.wasm`, add the MIME type:

```nginx
# nginx (inside http { } or a server block)
types { application/wasm wasm; }
```

```apache
# Apache (.htaccess)
AddType application/wasm .wasm
```

## How it works

```
 File (drag/drop or picker)
   │
   ▼
 ifc.worker.ts ── Web Worker ─────────────────────────────────┐
   │  web-ifc (WASM, served from /wasm) parses the IFC        │
   │  @thatopen/fragments IfcImporter → Fragments buffer      │  UI stays responsive
   ▼                                                          │
 Main thread ◄── transfer (zero-copy) ────────────────────────┘
   │  FragmentsManager.core.load(buffer)
   │  geometry streaming in That Open's own Fragments worker
   ▼
 three.js scene + Highlighter, Clipper, LengthMeasurement
```

- **`src/viewer/ifc.worker.ts`**: validates the STEP header and schema, then converts IFC → Fragments off the main thread and reports progress.
- **`src/viewer/engine.ts`**: That Open setup: world, camera, renderer, grid, fragments, selection, section planes and measurement.
- **`src/viewer/model-store.ts`**: per-model spatial tree, IFC classes and the single source of truth for visibility.
- **`src/viewer/properties.ts`**: reads attributes and property sets for the side panel.
- **`src/ui/`**: plain TypeScript and DOM (no framework): tree, classes and properties panels.
- **`src/styles/`**: design tokens and app styles.

No file data is ever uploaded. By default, the only network requests are for the app's own static assets: JS, CSS, fonts and `web-ifc.wasm`, all served from the same origin. There are no CDNs or third-party fonts. Analytics is opt-in at build time (see [Analytics](#analytics-optional)) and never receives file names or model data.

### Why the WASM file is in `public/`

`scripts/copy-wasm.mjs` copies `node_modules/web-ifc/web-ifc.wasm` into `public/wasm/` on `npm install`, `npm run dev` and `npm run build`, so the binary always matches the installed `web-ifc` version and is served from your own origin. `public/wasm/` is git-ignored for that reason.

## Keyboard and mouse

| Action | Desktop | Touch |
| --- | --- | --- |
| Orbit | Left-drag | One-finger drag |
| Pan | Right-drag | Two-finger drag |
| Zoom | Wheel | Pinch |
| Select | Click | Tap |
| Clear selection or leave a tool | <kbd>Esc</kbd> | Close button |
| Add section plane / measure point | Double-click (tool active) | Double-tap |
| Delete plane or measurement under cursor | <kbd>Delete</kbd> | Clear link |

## Testing

The viewer was checked against the [buildingSMART Sample-Test-Files](https://github.com/buildingSMART/Sample-Test-Files) (IFC2X3, IFC4 and IFC4X3 "Simple-Scene" sets and IFC4 reference-view files) and larger public models from [opensourceBIM/TestFiles](https://github.com/opensourceBIM/TestFiles). A 64 MB IFC2X3 model converted in about 25 s in a headless Chromium test run, with no main-thread long tasks during conversion.

## Browser support

Current versions of Chrome, Edge, Firefox and Safari (desktop and mobile). WebGL 2, WebAssembly and module Web Workers are required.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Third-party components keep their own licenses:

- That Open Engine (`@thatopen/*`): MIT
- three.js, camera-controls: MIT
- web-ifc: MPL-2.0
- Inter and Outfit fonts: SIL Open Font License 1.1
