# Lunarscribe

Bun + Turborepo monorepo. Versions live in the root `package.json` catalog; workspaces
reference them with `catalog:`. When naming a concept in code, UI copy, docs or
conversation, use the terms in [GLOSSARY.md](GLOSSARY.md).

## Layout

- `apps/desktop`: Electron + React via electron-vite. Next.js-style `src/`:
  `app/layout.tsx` and `app/page.tsx` are the shell, `electron/` holds main and preload,
  `stores/` holds zustand stores.
- `apps/web`: TanStack Start with Next.js app-router routes in `src/app/`: `page.tsx` is
  an index route, `layout.tsx` or `route.ts` a layout or server-handler route, and other
  files beside them are that page's own components (rules in `tsr.config.json`). `(site)/`
  holds the landing and legal pages; `app/` is the browser editor at `/app`, whose route
  files stay thin and lazy-load `editor-*.tsx` so the Worker bundle stays small. Every
  page is listed in `pages` in `vite.config.ts` and prerendered at build time, so it is
  served as a static asset; add new pages there. `robots.txt`, `sitemap.xml` and the
  `/install` redirect (`_redirects`) are static files in `public/`, so the Worker only
  answers 404s. `packages/infra` deploys it as the `lunarscribe` Worker on push to `main`.
- `apps/mobile`: Expo app. The markdown editor, drawing editor and PDF viewer are DOM
  components (`"use dom"`) that run in a WebView. JS and assets reach installed APKs as
  OTA updates through `expo-updates`; only native changes (dependencies, `app.config.ts`)
  need a new APK. `scripts/publish-update.ts` exports, signs and uploads an OTA update.
- `apps/update-server`: the Cloudflare Worker that serves OTA updates from R2.
  `src/storage.ts` owns the R2 layout that the publish script writes.
- `packages/infra`: Alchemy stack (`alchemy.run.ts`) for all Cloudflare resources: the web
  Worker, the update server and its R2 bucket. `names.json` holds the domains and bucket
  name that the mobile app and the publish script also read.
- `packages/components`: shared UI. `src/components/ui/` is shadcn (Base UI),
  `src/components/<feature>/` holds shared non-shadcn components (the Lexical markdown
  editor, the PDF viewer), `src/lib/` holds shared DOM and React helpers (DOCX and PDF
  export, the PDFium engine behind the viewer, file feedback), `src/themes/` holds the
  color theme catalog, `src/styles/globals.css` is the theme both apps import.
- `packages/utils`: shared libs without DOM or React (`cn`, `tryCatch`, operation queue,
  file kinds, self-hosted fonts). `src/sync/` is the sync engine every app shares:
  providers, the sync plan, OAuth tokens and `createSyncService`. Each app supplies only
  its file access, settings storage, sign-in flow and how it reaches other windows.
- `tools/oxlint`: custom lint rules, including `anti-slop/*`.
- `assets/`: images and icon sources more than one app needs. Anything only the web app
  serves (landing screenshots, the web manifest) belongs in `apps/web/public`, which the
  Vite build serves and Cloudflare uploads as the Worker's static assets.

## Conventions

- Every file name is lowercase kebab-case, components included.
- UI uses shadcn components from `@lunarscribe/components/ui/*` for every button, input,
  separator and other control; plain `div`/`span`/`header` only for layout.
- Shared components stay state-agnostic: they take props and callbacks, and app state
  (zustand) is wired in the app.
- Desktop buffers live in memory in zustand; markdown is never written to disk.
- Persist app state (settings, layout, zoom) with zustand `persist`; JSON files in the
  `userData` folder are only for main-process data such as sync credentials.
- Theme: light palette is user-defined, dark is Catppuccin Mocha. Fonts are Poppins and
  Roboto Mono, bundled from `packages/utils/src/fonts` so they render offline.
- Change only what the request names. When a UI term is ambiguous (which separator, which
  buttons), ask before editing.
- Commit on the current branch. Ask before commiting or creating a new branch.
- This application is being developed for Linux and macos. Windows is not supported yet
- When releasing a new version, read the [release checklist](RELEASE.md) and follow the
  steps in order.

## shadcn

Run `bunx shadcn add <name>` inside `packages/components`. The CLI imports `cn` from the
`cn` package: rewrite that to `@lunarscribe/utils/cn` and remove the `"cn"` dependency it
adds.

## Verify

`bun run format`, `bun run lint`, `bun run check-types`, plus `bun run build` for
cross-package changes. Oxlint is the coding standard: fix diagnostics in the code, never
suppress them. Verify with these checks only; open a browser just when asked.

## Gotchas

- An inherited `ELECTRON_RUN_AS_NODE=1` makes Electron fail with "does not provide an
  export named BrowserWindow"; launch with `env -u ELECTRON_RUN_AS_NODE`.
- `bunfig.toml` blocks packages newer than 7 days; add exemptions to
  `minimumReleaseAgeExcludes`.
