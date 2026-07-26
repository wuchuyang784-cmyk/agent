# 今日推荐卡片交互修复设计

## 背景

Brain UI 的“今日推荐”卡片可以显示四个操作，但当前点击后只记录通用 UI 意图，没有把推荐事项交给生活事项服务处理，因此用户看不到状态变化。用户还需要将推荐卡片收起为小条，并可以恢复完整卡片。

## 目标

- 让推荐卡片的四个操作在不依赖 LLM 的情况下立即产生确定行为。
- 保持卡片操作与文本命令使用同一套生活事项状态服务。
- 支持卡片收起和恢复，不改变任务状态。

## 行为设计

### Scene 意图路由

推荐卡片内部的 `choice` 子 surface 上报 `select` 意图。后端从 `life-recommendation:<item_key>:choice` 还原事项键，并映射操作：

| value | 行为 |
| --- | --- |
| `start` | 调用 `manage_life_item(action=start)`，事项进入进行中 |
| `complete` | 调用 `manage_life_item(action=complete)`，事项标记完成 |
| `ignore` | 记录 `ignored` 反馈事件，关闭卡片，不取消事项 |
| `snooze` | 请求用户提供延后时间，不猜测固定时长；卡片保持可处理状态 |

成功处理 `start`、`complete`、`ignore` 后移除对应推荐 surface，并产生 UI/事件记录。不存在的事项或不支持的 value 返回可读错误，不影响 WebSocket 连接。

### 卡片收起

推荐 surface 的 stack 数据声明 `collapsible: true`。Scene shell 为该 surface 渲染一个带 tooltip 的收起按钮：

- 展开状态显示完整卡片和收起按钮。
- 收起状态隐藏卡片内容，只保留“今日推荐”小条和恢复按钮。
- 点击恢复按钮回到展开状态。
- 状态仅保存在浏览器当前页面的 shell 实例中；scene 更新或卡片移除时不改变生活事项数据。

## 边界与安全

- 不通过前端直接写数据库；所有任务变更仍经生活事项服务和现有策略。
- `snooze` 没有时间参数时不写入 `snoozed_until`，避免产生错误提醒。
- `ignore` 不等价于 `cancel`，事项仍可通过文本命令查询和再次规划。
- 无效的 surface ID、事项键或操作值只生成错误事件，不抛出未捕获异常。

## 测试策略

- 意图路由测试覆盖四个 value、子 surface ID 解析、事项状态和事件记录。
- `snooze` 测试确认会提示补充时间且不会修改事项。
- Scene shell 测试覆盖收起、恢复和重复点击。
- 运行现有生活管理、Scene 协议和 Brain UI 烟测；若烟测受环境阻塞，单独记录阻塞原因。
