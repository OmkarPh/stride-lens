# Notes for Claude sessions

- Read `docs/DECISIONS.md` and `docs/BUGS.md` before changing the camera, track pipeline, route
  rendering or export. Code comments like `// D8` point to decisions there.
- When you make a non-obvious decision or fix a bug, **update the docs in the same change**: add or edit
  a `D<n>` entry or a `B<n>` entry, and leave a short `// D<n>` / `// B<n>` comment at the relevant code.
- Frames must stay a pure function of the frame index (D1). No wall-clock time, no `easeTo`/`flyTo`.
- npm uses the corporate registry. Don't switch registries without asking (B1).
- Verify in the browser (dev server on :5173) as well as with `npm test`. See the Playwright gotchas in `docs/BUGS.md`.
- Save exported test videos to `~/Downloads/exported-vids`.
