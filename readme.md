# 实现自己的 React（兼容 React 19.2.4）— 实施计划

## 1. 摘要（Summary）

从零实现一个 API 兼容 **React 19.2.4** 的 React 运行时，技术栈为 **TypeScript + pnpm monorepo**，**运行时零第三方依赖**（第三方仅用于开发期：typescript/vitest/jsdom 等）。交付物以 **独立命名 `@my/react` / `@my/react-dom`** 发布，用户仅需把 `import ... from 'react'` 改为 `'@my/react'` 即可无缝替换（API 签名与行为对齐 react 19.2.4）。

本轮落地 **优先级为「客户端渲染核心」**：Fiber reconciler + hooks + DOM host config + 并发调度 + Suspense + Actions/DOM 静态 API，保证能运行真实应用。SSR/RSC/Activity/PPR 列为后续里程碑（计划中写明但不实现）。

测试采用 **Vitest + jsdom**，构建类 React 官方行为的测试矩阵（act、hooks、并发、Suspense、表单 Action、ref 等），并附带一个真实 demo 应用验证「替换」可用。

---

## 2. 当前状态分析（Current State Analysis）

- 目录 `d:\projects\new-react` **完全为空**，为绿地项目；无既有约定/历史可直接复用。
- 经官方资料核对，`react@19.2.4` 与 `19.2.7`（2026-06-01）为同线补丁；19.2 新增 `<Activity>`、`useEffectEvent`、`cacheSignal`、PPR/静态流 API。本轮只实现客户端渲染相关，RSC/PPR/Activity 列为后续。
- 已确认关键决策：
  - 替换机制：**`@my/react` / `@my/react-dom` 独立命名**（不改 react 包名，用户改 import 来源）。
  - 范围：**先客户端渲染核心**。
  - 测试框架：**Vitest**。

### 参考架构（对标 React 官方内部结构，用于分模块设计与命名）
React 官方把「跨宿主渲染逻辑」与「DOM 宿主实现」拆成独立包，复用度高、测试友好。本项目采用同构分层：
- `@my/shared`（共享工具）
- `@my/scheduler`（合作式调度）
- `@my/react-reconciler`（工作循环 / Fiber 渲染器，宿主无关）
- `@my/react`（公共 API + hooks 入口 + JSX）
- `@my/react-dom`（DOM 宿主实现；client 入口）
- 测试期使用 react-dom + jsdom 作为 host，不需要单独 test-renderer。

---

## 3. 决策（Assumptions & Decisions）

| 决策点 | 结论 |
|---|---|
| 运行时依赖 | **零**。`packages/*` 的 `dependencies` 均留空；仅根 devDependencies 安装 typescript/vitest/jsdom/@types/*。 |
| 发布命名 | `@my/react`（对原 `react`）、`@my/react-dom`（对原 `react-dom`）、`@my/*` 其余内部包。 |
| 内部包是否对外 | `@my/scheduler`、`@my/shared`、`@my/react-reconciler` 为私有（`"private": true`），仅 workspace 内部引用。 |
| 源码语言 | TypeScript，严格模式；产物用 `tsc`(或后续 esbuild) 编译。 |
| 模块格式 | 先统一 ESM + 常见构建兼容；JSX 运行时导出 `jsx`/`jsxDEV`。 |
| JSX 转换 | 用官方 `jsx-runtime`（`jsx`/`jsxDEV`）签名，供 tsconfig `jsx: "react-jsx"` 使用。 |
| 测试环境 | Vitest + `environment: jsdom`；DOM 断言基于真实 DOM。 |
| 并发/调度 | 实现 `@my/scheduler` 的 `MessageChannel` 任务调度，`startTransition`/`useTransition`/`useDeferredValue` 走低优先级，事件处理内更新走同步/饥饿抢占。 |
| ref 语义 | 按 19 标准「ref 即 prop」，保留 `forwardRef` 兼容导出。 |

---

## 4. 目标工作区结构（Proposed Monorepo Layout）

```
new-react/
├── package.json                  # 根：scripts、devDeps、pnpm 工作区管理
├── pnpm-workspace.yaml           # packages: ['packages/*','apps/*']
├── tsconfig.base.json            # 严格 TS 公共配置
├── tsconfig.build.json
├── vitest.config.ts              # 全局 vitest 配置（jsdom）
├── .gitignore
├── README.md                     # 「如何把 react 换成 @my/react」替换指南
├── packages/
│   ├── shared/                   # @my/shared (private)
│   │   └── src/index.ts          # invariant、开发环境标识、DEV 警告等
│   ├── scheduler/                # @my/scheduler (private)
│   │   └── src/index.ts          # 调度器：优先队列 + MessageChannel
│   ├── react-reconciler/         # @my/react-reconciler (private)
│   │   └── src/                  # Fiber 类型、工作循环、hooks 宿主等
│   ├── react/                    # @my/react
│   │   ├── src/
│   │   │   ├── index.ts          # 公共 API 出口
│   │   │   ├── jsx-runtime.ts
│   │   │   ├── jsx-dev-runtime.ts
│   │   │   └── hooks.ts          # hooks 转发至 reconciler
│   │   └── package.json
│   └── react-dom/                # @my/react-dom
│       ├── src/
│       │   ├── client/index.ts   # createRoot / hydrateRoot
│       │   ├── events/           # 合成事件系统
│       │   ├── hostConfig.ts     # DOM 宿主配置
│       │   └── internals.ts
│       └── package.json
├── apps/
│   └── demo/                     # 真实应用：含按钮/列表/表单/Context/Suspense
│       └── src/main.tsx          # import from '@my/react'
├── packages/react/tests/         # 单元 + 行为测试（@my/react）
│   └── __tests__/*.test.ts(x)
└── packages/react-dom/tests/
    └── __tests__/...             # DOM 行为测试
```

> 说明：`react-reconciler` 内的 `ReactDOMHostConfig` 用泛型/types 抽离 DOM 无关逻辑，`react-dom` 实现宿主互操作（DOM 创建/属性/事件）。运行时聚合 `@my/react-dom` 直接依赖 `@my/react-reconciler`。

---

## 5. 分阶段实施（Implementation Plan — Client Rendering Core）

### 里程碑 M0：工程脚手架（可构建、可测试、CI-ready）
文件：
- 根 `package.json`：`packageManager: pnpm@9`、scripts（`build` / `test` / `test:watch` / `typecheck`）、devDeps：`typescript`、`vitest`、`jsdom`、`@types/node`。
- `pnpm-workspace.yaml`
- `tsconfig.base.json`：`"strict": true`、`"jsx":"react-jsx"`、模块解析 ESM。
- `vitest.config.ts`：`environment: 'jsdom'`、`include: packages/**/tests/**/*.test.{ts,tsx}`。
- 四个初始包骨架 + 空 `index` + 各自 `package.json`（`@my/*` 命名、`"private":true` 按需、exports 入口）。
- `.gitignore`
验证：`pnpm install` 成功；`pnpm build` 产物生成；一个冒烟测试通过。

### 里程碑 M1：共享层 + 调度器（Shared + Scheduler）
- `@my/shared/index.ts`：`invariant`、`isValidElementType`、DEV 常量、警告工具。
- `@my/scheduler/index.ts`：
  - 任务优先级分排（立即/UserBlocking/Normal/Low/Idle）。
  - 基于 `MessageChannel`（fallback `setTimeout`）的异步任务队列；`scheduleCallback`/`cancelCallback`/`shouldYield`。
  - 单元测试：优先级排序、yield 能力、取消任务。
决策：优先实现「够用且正确」的最小调度器，后续再对齐官方优先级细节。

### 里程碑 M2：Fiber 数据结构 + 元素系统（Element & Fiber Types）
- `@my/react` jsx-runtime：`jsx(type, props, key)` 生成 `ReactElement`（带 `$$typeof: Symbol.for('react.transitional.element')` 或 `react.element`），`isValidElement`。
- reconciler 内 Fiber 节点类型：`Fiber`（`tag`、`key`、`type`、`stateNode`、`child`/`sibling`/`return`、`flags`、`lanes`、`alternate`、`memoizedProps`/`memoizedState`、`updateQueue`、`ref`）。
- 工作类型：函数组件/类组件/宿主/文本/Fragment/Context/Provider/Suspense/Lazy/Memo/ForwardRef/Portal 等 tag 枚举。
- 测试：元素创建、cloneElement、fork 双缓冲结构。

### 里程碑 M3：渲染入口 + 初始挂载（Initial Mount, `createRoot().render()`） — ✅ 已完成
- `@my/react-dom/client`：`createRoot(container)` → `Root#render(element)`、`Root#unmount()`；校验 container。
- reconciler 入口 `updateContainer`/`scheduleUpdateOnFiber` 驱动首个 `performConcurrentWorkOnRoot`。
- `beginWork`/`completeWork` 首次构建 DOM：`createInstance`/`appendChild`/`setTextContent`，递归完成整棵树后 `commitRoot`。
- DOM 属性设置策略：`DOMPropertyOperations`（区分属性/属性集/`style`/`dangerouslySetInnerHTML`/事件）。
- 测试：空容器渲染文本/嵌套 div、属性名映射、首次 commit 后 DOM 结构断言。（`createRoot.test.ts` 6 用例通过）

### 里程碑 M4：更新循环 + Diff（Reconciler Update & Diff） — ✅ 已完成
- `reconcileChildFibers`：单子/多子 diff（`key`+`type`），Placement/Deletion/Update 标志；数组与 keyed children。
- `performSyncWorkOnRoot` / 打断：`shouldYield` 后让出；`Component Fiber`/宿主节点更新。
- host 更新：`commitUpdate`（属性 diff、style 差分、text 内容更新、放置/删除）。
- `useState`/`useReducer` 基于队列的按需更新与 `getNextLane`。
- 测试：插入/删除/移动/reorder、属性变更、key 复用规则、受控输入。（`update.test.ts` 12 用例通过；核心 hooks 依赖 M4 测试前移实现）
- 关键修复：`dispatchSetState` 为 fiber 打上 pending lane 防止 `beginWork` bailout；`pendingRenderingHooks` 需回写 `memoizedState` 保证二次更新复用 baseState；`updateEffectImpl` 读取克隆 hook 而非已前移的 `currentHook`。

### 里程碑 M5：Hooks 系统（核心 Hooks） — ✅ 已完成
在 reconciler 实现 `ReactFiberHooks`：
- 状态：`useState`、`useReducer`、`useRef`、`useMemo`、`useCallback`、`useDeferredValue`（低优先级）。
- 副作用：`useEffect`（passive）、`useLayoutEffect`（layout 阶段同步）、`useInsertionEffect`（插入样式）。
- 上下文：`createContext`（`Provider`/`Consumer`）、`useContext`。
- 其他：`useId`（生成稳定 id）、`useSyncExternalStore`、`useImperativeHandle`、`useDebugValue`。
- 通过 `Dispatcher` 按「mount/update」分发；hook 数量/顺序校验。
- 测试：每个 hook 的回归矩阵（含 effect 清理时机、deps 比较、context 变化重渲染）。（`hooks.test.ts` 14 用例通过）
- 关键修复：`mountState` 的急切 thenable 检查会二次调用 lazy initializer，改为仅调用一次（对齐 React 语义）。

### 里程碑 M6：合成事件系统（Synthetic Events）
- `@my/react-dom/events`：事件委托到 root、`getEventTarget`、bubbling/capture 阶段、`stopPropagation`/`preventDefault`、受控组件 onChange → `value` 同步、`disabled`、trap 仅一次。
- 事件优先级：离散（click/input）→ 同步批量；连续（scroll/mouse）→ 线程外 scheduling。
- 测试：事件触发、批处理内多次 setState 合并、合成事件属性兼容 `e.preventDefault`。

### 里程碑 M7：Context / Reducer / Transition / 并发（Context & Transitions）
- `startTransition`（含 async action）、`useTransition`、`useDeferredValue` 车道（lane）划分。
- `createContext` 默认值 + `Provider` 更新传播；跨树读最新 context。
- 测试：transition 期间 `isPending`、低优先级不阻塞点击、async action 后一次提交。

### 里程碑 M8：Suspense + lazy + use（Suspense & Lazy）
- `Suspense` 边界：捕捉 `thenable` 抛出 → 未完成挂起 → `complete` 后重新渲染；fallback → 内容切换。
- `lazy`、`use()` 读取 promise/context。
- 测试：异步组件 fallback、`use()` 条件调用、lazy 加载。

### 里程碑 M9：refs / memo / forwardRef / 类组件（Refs & Classes） — ✅ 已完成
- `ref` 作为 prop（19 语义）：宿主节点 ref 赋值/清理、函数 ref 清理返回。
- `memo`、`forwardRef`（兼容导出）。
- 类组件 `Component`/`PureComponent`：`state`/`setState`/生命周期、`this.props`、`refs`。
- 测试：ref 挂载/卸载清理、memo bailout、类组件 state 与生命周期顺序。
- 已落地 `class-refs-memo.test.ts`（22 用例）：类生命周期、函数式 setState 累加、shouldComponentUpdate/PureComponent 浅比较 bailout、memo/forwardRef/useImperativeHandle。修复 `processUpdateQueue` 的 baseState 推进、类组件 bailout 子树克隆、key 字符串化。

### 里程碑 M10：Actions + 表单（Actions & Forms） — ✅ 已完成
- `useActionState`、`useOptimistic`、`useFormStatus`（来自 `@my/react-dom`）、`<form action>` 支持、`requestFormReset`。
- 隐式 transition 包装 action、pending/error 状态。
- 测试：表单提交 pending、optimistic 回滚、useFormStatus 读取父表单状态。
- 已落地 `actions.test.tsx`（5 用例）：异步 action 期间 pending 翻转并提交状态、action 接收 (prevState, formData)、子组件经 useFormStatus 读取父表单 pending、useOptimistic 展示乐观项并在真实数据到达后回滚、requestFormReset 重置字段初值。实现侧：HostTransitionContext 驱动 pending 状态、dispatchFormAction 在 events.ts 拦截 `<form action>`、DOMPropertyOperations 跳过函数 action/formAction 属性。修复：共享 Dispatcher 增补 useHostTransitionStatus、invalid dispatcher 抛出。

### 里程碑 M11：DOM 静态 API 与预加载（Static & Preload）— 客户端可用子集
- `flushSync`、`createPortal`。
- `preconnect`/`prefetchDNS`/`preload`/`preinit`、文档元数据 hoisting（`<title>`/`<meta>` 提升到 head，客户端部分）。
- （显式标注：`renderToString` 等 `react-dom/server` 属 SSR 里程碑，本轮不实现。）

### 里程碑 M12：行为测试矩阵补全 + Demo 集成验证（Parity Tests & Demo）
- 为上述各里程碑补齐类 React 官方行为测试（见 §6）。
- `apps/demo`：计数器/列表增删/受控表单+Action/Context 主题/延迟加载分支/Suspense 加载态——全部 `import from '@my/react`、`@my/react-dom`。
- 根脚本：`pnpm test`（全量）、`pnpm demo`（启动 demo 验证真实可跑）。
- 输出 README：替换步骤示例（package.json 别名 / tsconfig paths 映射 `react`→`@my/react`）。

---

## 6. 后续里程碑（本轮不实现，仅记录）
- **SSR/静态渲染**：`@my/react-dom/server`（`renderToString`、`renderToStaticMarkup`、`renderToPipeableStream`、`renderToReadableStream`）。
- **RSC / Server Actions / `cache` / `cacheSignal`**。
- **`<Activity>`**、**PPR（`prerender`/`resume` 系列）**、**`useEffectEvent`**、**`captureOwnerStack` / DevTools Profiler tracks**。
- **性能/一致性打磨**：batching 语义、`hydrateRoot` 完整修复模式、API 细节警告对齐。

## 7. 测试策略（Testing Strategy，对标 React 官方套件）
- 工具：Vitest + jsdom；实现 `act`（同步/async）辅助做确定性渲染断言；必要时实现受控队列入队判定。
- 每个功能模块配 `__tests__`：
  - **hooks**：各 hook 初始化/更新/清理/Deps 行为边界。
  - **reconciler**：mount/update/diff/key/DOM 副作用序列。
  - **events**：委托、批量、合成事件属性、受控组件。
  - **concurrent**：transition 优先级、yield、低优先级更新。
  - **suspense**：fallback/恢复/lazy/use。
  - **refs/memo/context/classes**：语义与生命周期顺序。
  - **actions/forms**：pending/optimistic/useFormStatus/form reset。
  - **`@my/scheduler`**：优先级/取消/yield 单测。
- 用「行为即断言」（真实 DOM 结果）而非 mock 内部，保证测试与渲染实现强校验。
- 复用官方测试思路（如 ReactDOMRoot/ReactHooks/ReactDiff 的典型 case 名），确保覆盖面「比肩原库」。

## 8. 验证步骤（Verification）
1. `pnpm install` 成功、无运行时第三方依赖（`pnpm why` 校验 packages 运行时 deps 为空）。
2. `pnpm -r build` 各包产物可被引用；类型 `strict` 通过（`pnpm typecheck`）。
3. `pnpm test` 全绿（Vitest + jsdom 全量）。
4. `apps/demo` 启动后：交互（计数/列表/表单/主题/延迟分支/Suspense）均正常——证明「导入 @my/react/@my/react-dom 可运行真实应用」。
5. 替换演练：将一个已有 `import { useState } from 'react'` 的组件改指向 `@my/react`，行为不变。

## 9. 风险与约束（Risks & Constraints）
- 并发 scheduling 与 Suspense 时序是最高复杂度点，先保证同步正确、再上并发，避免一步到位失败难定位。
- 每里程碑以独立测试小组件为门禁，避免跨里程碑耦合。
- 生命周期按下述文件划分展开后再细化拆分（随实现推进可增删源文件，不影响整体计划）。

## 10. 初始源文件清单（本计划落地时首批创建/编辑）
计划以「里程碑」推进，优先 M0→M11；每个里程碑完成后建议执行 §8 验证。落盘顺序从 M0 脚手架开始，逐步填充 `packages/*/src` 与 `tests`。