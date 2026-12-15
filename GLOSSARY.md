# Glossary

Domain terms used by this repo. One line each; keep them in sync with the
code that defines them.

- **Root person**: the person a tree diagram is opened on; generation 0, with
  ancestors above and descendants below.
- **Spine**: the clean blood-line kinship scope — root, ancestors,
  descendants, the root's siblings and their spouses; in-laws, cousins and
  other non-blood-line chains are left out.
- **Family bus**: the edge-routing device that runs parent-child lines through
  a horizontal bus in the row gap (one stub, bus and drops per family) so
  parallel children never produce crossing diagonals.
- **Spouse link**: the dashed line between partners, drawn as an elbow when a
  straight line would cut through a third person's box; the mauve partner
  outline marks spouse status independently.
- **Kinship diagram**: the nodes-and-edges view of a GEDCOM built around a
  root person (`buildKinship`), in spine or family scope; what the tree view
  renders.
- **Pyramid view**: the tree's "pyramid" mode — the family-scope diagram drawn
  as ahnentafel ancestor rows above, and the root plus every non-ancestor
  below them.
- **TreeSession**: the tree view's interaction module (`src/tree/session.ts`):
  one small interface (render, select, focusRoving, zoomIn, zoomOut, fit,
  destroy); the module owns all interaction state — transform, drag offsets,
  pointers, click suppression, roving tabindex — rebuilt per render, with the
  SVG as a driven adapter.
