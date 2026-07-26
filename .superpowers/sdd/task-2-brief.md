# Task 2: 可折叠 Scene stack

**Files:**
- Modify: `src/capabilities/tools/life.js:30-47`
- Modify: `src/ui/scene-shell/kinds/layout.js`
- Modify: `src/ui/scene-shell/styles.css`
- Create: `scripts/test-scene-layout-collapse.mjs`
- Modify: `package.json`

Implement test-first. Add a browser smoke test that mounts a collapsible stack, clicks `[data-scene-collapse]`, and asserts `.is-collapsed` plus `aria-expanded="false"`; click again and assert the inverse. The test must fail before the implementation.

Add `collapsible: true` and `collapse_label: '今日推荐'` to the recommendation surface data. In `layout.js`, render a local collapse button only for `data.collapsible === true`. Keep children in a `.k-layout-children` host so the toolbar remains visible while collapsed. Toggle only DOM classes and `aria-expanded`; do not emit business intents. Use an icon-like familiar symbol and a tooltip/title.

In `styles.css`, hide children and reduce padding/max-width for the collapsed recommendation surface while leaving a small “今日推荐” bar and restore button. Preserve existing recursive layout rendering and Scene protocol behavior.

Global constraints:
- Do not write the database from the frontend.
- The collapse state is local UI state only.

Report file: `.superpowers/sdd/task-2-report.md`. Report status, changed files, tests and output, and concerns. Do not commit because this checkout may reject `.git/index.lock`; leave changes in the shared worktree.
