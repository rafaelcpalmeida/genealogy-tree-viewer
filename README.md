# genealogy-tree-viewer

A browser-only viewer that renders a family tree from a GEDCOM file.

## How to use

1. **Load a GEDCOM**: click the file input and pick a `.ged` or `.txt` file
   (UTF-8). The map and places list fill in once geocoding finishes.
2. **Map tab**: every place with a birth or death location gets a marker.
   Open a popup to see the people tied to that place; the **Show tree**
   button switches to the tree tab with that person as the root.

## Tree view

1. **Open the Tree tab**: it enables once a GEDCOM file is loaded.
2. **Search a person**: type a name into the search box, pick a person from
   the filtered results, and the family diagram opens with them as the root:
   ancestors above, descendants below, siblings and spouses on the root's
   generation. Drag to pan, scroll to zoom toward the cursor.
3. **Details and focus**: click a person for their details in the side panel
   (name, sex, birth/death, family links); **Focus here** (or double-click a
   node) re-roots the diagram on that person.

Scope note: spouses are shown; the spouses' own parents are not.

## Run it

```sh
npm ci
npm run dev
npm test
npm run build
```

## End-to-end tests

Playwright drives the built app in Chromium. Nominatim and tile requests
are intercepted, so the suite makes no external network calls.

```sh
npx playwright install chromium   # once, downloads the Chromium build
npm run test:e2e
```

## CI/CD

`.github/workflows/main.yml` runs on every push to any branch: it lints,
tests, and builds the app, then runs the Playwright end-to-end suite in
Chromium.

On `master`, a release job bumps the version from the commit-message
prefix (`fix/` → patch, `feature/` → minor, `breaking-change/` → major),
generates a changelog from the git log, and cuts a GitHub release.
Commits without a recognized prefix skip the bump.

## Deploy

The app is a static Vite build. When the `release` job in
`.github/workflows/main.yml` creates a GitHub Release (triggered by a
`fix/`, `feature/`, or `breaking-change/` commit prefix on `master`), the
`.github/workflows/deploy.yml` workflow builds `dist/` and deploys it to
GitHub Pages. Ordinary pushes to `master` run CI but do not deploy.

One-time setup by the repo owner: **Settings → Pages → Source: GitHub
Actions**. Without this, the first deploy fails.
