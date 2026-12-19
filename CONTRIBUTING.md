# Contributing

Thanks for helping improve IFC Viewer. Bug reports, fixes, new tools and documentation are all welcome.

## Ground rules

- **Privacy first.** Files must never leave the browser. Don't add remote fonts, CDNs or any request that sends model data anywhere. Analytics stays opt-in through `VITE_ANALYTICS_ID` (off when unset), and the app must never push file names, model contents or properties to the `dataLayer`.
- **Static only.** The app must keep building to plain static files that run on any host. No server code.
- **Keep the UI quiet.** The interface follows a minimal design system: one primary button per view, space instead of boxes, no shadows or gradients. Colours, type and spacing come from the tokens in `src/styles/tokens.css`. Please reuse them rather than adding new values.

## Getting started

```bash
npm install
npm run dev
```

Open <http://localhost:5173> and drop an IFC file in. Public samples:

- [buildingSMART Sample-Test-Files](https://github.com/buildingSMART/Sample-Test-Files) (small, IFC2X3, IFC4 and IFC4X3)
- [opensourceBIM TestFiles](https://github.com/opensourceBIM/TestFiles) (includes larger models)

## Project layout

| Path | Purpose |
| --- | --- |
| `src/viewer/ifc.worker.ts` | IFC → Fragments conversion in a Web Worker |
| `src/viewer/loader.ts` | Runs the worker, reports progress, loads the result |
| `src/viewer/engine.ts` | That Open world, camera, renderer, tools |
| `src/viewer/model-store.ts` | Spatial tree, IFC classes, visibility state |
| `src/viewer/properties.ts` | Attributes and property sets for the side panel |
| `src/ui/*` | DOM panels (tree, classes, properties) |
| `src/styles/*` | Design tokens and styles |
| `scripts/copy-wasm.mjs` | Copies `web-ifc.wasm` into `public/wasm/` |

## Making a change

1. Fork the repo and create a branch from `main`.
2. Make your change. Keep pull requests focused: one fix or feature each.
3. Run `npm run build`. It type-checks and must pass.
4. Test in the browser with at least one **IFC2X3** and one **IFC4** file. If you touched loading, also try a large file (20 MB+) and check that the UI stays responsive.
5. If you changed the UI, check a narrow (mobile) viewport and both themes.
6. Open a pull request describing what changed and how you tested it.

## Code style

- TypeScript in strict mode; no framework, just small modules and the `h()` DOM helper in `src/ui/dom.ts`.
- Prefer the That Open APIs (`@thatopen/components`, `@thatopen/fragments`) over reaching into three.js directly.
- Keep anything CPU-heavy out of the main thread.
- Comments explain *why*, not what.

## Reporting bugs

Use the **Bug report** issue template. Include the browser, the IFC schema and size, and any console errors. **Please don't attach confidential models.** A small public file that reproduces the problem is ideal.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
