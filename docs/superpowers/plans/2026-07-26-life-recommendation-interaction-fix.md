# 今日推荐卡片交互修复实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让今日推荐卡片的四个操作直接生效，并支持卡片收起与恢复。

**Architecture:** 在现有 Scene WebSocket 意图入口增加生活推荐适配器，复用 `manage_life_item` 和 life repository；前端只在可折叠 stack 上维护局部收起状态，不直接修改业务数据。

**Tech Stack:** Node.js ESM、SQLite/better-sqlite3、Electron Scene WebSocket、原生 DOM/CSS、Node `assert` 测试。

## Global Constraints

- 不通过前端直接写数据库；任务变更必须经过生活事项服务。
- `snooze` 没有时间参数时不猜测固定时长。
- `ignore` 不等价于 `cancel`，事项仍保留。

---

### Task 1: 生活推荐意图适配器

**Files:**
- Modify: `src/capabilities/tools/life.js`
- Modify: `src/api.js:198-234`
- Modify: `src/test-life-scene-intent.js`
- Create: `src/test-life-recommendation-intent.js`

**Interfaces:**
- Produces `getLifeRecommendationSurfaceId(surface) -> string|null`.
- Produces `handleLifeRecommendationIntent({ surface, value, context }) -> object`.

- [ ] **Step 1: Write the failing test**

在 `src/test-life-recommendation-intent.js` 中使用 `runRepositoryTest` 创建一个计划事项，构造推荐 surface，并断言：

```js
const result = handleLifeRecommendationIntent({
  surface: 'life-recommendation:intent_item:choice',
  value: 'start',
  context: { userId: 'ID:000001', timezone: 'UTC', now },
})
assert.equal(result.ok, true)
assert.equal(result.action, 'start')
assert.equal(getLifeItemByKey('intent_item').status, 'in_progress')
```

同一测试还覆盖 `complete`、`ignore`、无 `snooze_until` 的 `snooze`，并断言 ignore 保持 `planned`、snooze 返回 `needs_follow_up: true`。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --input-type=module src/test-life-recommendation-intent.js`

Expected: FAIL because `handleLifeRecommendationIntent` is not exported.

- [ ] **Step 3: Write minimal implementation**

在 `life.js` 中解析 `life-recommendation:<item_key>:choice`，将 `start` 和 `complete` 交给 `manage_life_item`；`ignore` 通过 `appendLifeItemEvent` 写入 `ignored` 事件但不修改状态；`snooze` 在缺少 `snooze_until` 时返回 follow-up。成功的 start/complete/ignore 移除根 surface。

在 `api.js` 的通用 UI 意图处理前增加：

```js
if (name === 'select' && surface.startsWith('life-recommendation:')) {
  const result = handleLifeRecommendationIntent({ surface, value: data.value, context: {} })
  if (result.ok || result.needs_follow_up) {
    const meta = result.needs_follow_up
      ? { queue: 'user', persist: false }
      : { queue: 'background', persist: false, silent: true }
    pushMessage(`UI:${surface}`, result.message || `[life recommendation] ${result.action || 'snooze'}`, 'APP_SIGNAL', meta)
    return
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --input-type=module src/test-life-recommendation-intent.js`

Expected: PASS and all four values have deterministic results.

- [ ] **Step 5: Run related regression tests**

Run: `npm.cmd run test:life-scene-intent` and `npm.cmd run test:life-management-e2e`

Expected: both PASS.

### Task 2: 可折叠 Scene stack

**Files:**
- Modify: `src/capabilities/tools/life.js:30-47`
- Modify: `src/ui/scene-shell/kinds/layout.js`
- Modify: `src/ui/scene-shell/styles.css`
- Create: `src/test-scene-layout-collapse.js`
- Modify: `package.json`

**Interfaces:**
- A layout surface with `data.collapsible === true` renders a local collapse toggle.
- The toggle changes only DOM classes and `aria-expanded`; it emits no business intent.

- [ ] **Step 1: Write the failing test**

Add a browser smoke test that mounts a collapsible stack in a minimal page, clicks `[data-scene-collapse]`, and asserts `.is-collapsed` plus `aria-expanded="false"`; click again and assert the inverse.

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/test-scene-layout-collapse.mjs`

Expected: FAIL because the collapse control is not rendered.

- [ ] **Step 3: Write minimal implementation**

In `layout.js`, add a toolbar button only when `data.collapsible` is true, keep children in a `.k-layout-children` host so the toolbar remains visible, and toggle the nearest surface class. In `styles.css`, hide the children and reduce padding/max-width for the collapsed recommendation surface. Add `collapsible: true` and `collapse_label: '今日推荐'` to the recommendation surface data.

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/test-scene-layout-collapse.mjs`

Expected: PASS for collapse and restore.

- [ ] **Step 5: Run Scene protocol tests**

Run: `node src/scene/test-scene-e2e.js` and `node src/scene/test-scene-store.js`

Expected: PASS; recursive layout rendering and intent transport remain intact.

### Task 3: Full verification

**Files:**
- Modify: `package.json` (test scripts only if needed)

- [ ] **Step 1: Run focused life tests**

Run: `npm.cmd run test:life-items-repository`, `npm.cmd run test:life-item-service`, `npm.cmd run test:life-recommender`, `npm.cmd run test:life-tools`, `npm.cmd run test:life-management-e2e`.

- [ ] **Step 2: Run UI smoke and record environment blockers**

Run: `npm.cmd run smoke:brain-ui`.

Expected: report the exact failure if the existing graph wait remains blocked; do not claim it passes without output.

- [ ] **Step 3: Inspect final diff**

Run: `git diff --check` and `git status --short`.

Expected: no whitespace errors; unrelated user changes remain untouched.
