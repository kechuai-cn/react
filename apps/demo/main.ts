// @my/react demo — M10: Actions & Forms.
// Plain .ts using createElement (our runtime exposes the classic API), so vite
// compiles it with esbuild with zero extra plugins. No third-party runtime deps.
import {
  createElement,
  useState,
  useActionState,
  useOptimistic,
} from '@my/react';
import { createRoot } from '@my/react-dom/client';
import { useFormStatus, requestFormReset } from '@my/react-dom';

const h = createElement;

type Task = { id: number; title: string; from: 'optimistic' | 'saved' };

// ---- Simulated async server write — resolves after a delay. ----
let serverClock = 0;
async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

// ---- SubmitButton uses useFormStatus to disable itself while pending. ----
function SubmitButton() {
  const { pending } = useFormStatus();
  return h(
    'button',
    { type: 'submit', disabled: pending },
    pending ? '提交中…' : '提交',
  );
}

function ResetButton() {
  const { pending } = useFormStatus();
  return h(
    'button',
    {
      type: 'button',
      disabled: pending,
      onClick: (e: any) => requestFormReset(e.currentTarget.form),
      style: { background: '#475569', color: '#cbd5e1' },
    },
    '重置',
  );
}

function CreateForm() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [optimisticTasks, addOptimistic] = useOptimistic<Task[], string>(
    tasks,
    (list, title) => [
      { id: -Date.now(), title: `${title}（乐观）`, from: 'optimistic' },
      ...list,
    ],
  );

  // Form Action: (previousState, formData) => Promise<State>.
  const [, formAction, isPending] = useActionState<Task[], FormData>(
    async (prev, formData) => {
      const title = String(formData.get('title') || 'empty');
      addOptimistic(title); // show it immediately, rolled back once we settle
      await sleep(900); // simulate server round-trip
      serverClock += 1;
      const saved: Task = { id: serverClock, title: `${title}（已保存 #${serverClock}）`, from: 'saved' };
      setTasks((list) => [saved, ...list]);
      return prev;
    },
    [],
  );

  return h(
    'form',
    { action: formAction },
    h('div', { className: 'row' },
      h('input', { name: 'title', type: 'text', placeholder: '输入任务标题…', autoFocus: true }),
      h(SubmitButton),
      h(ResetButton),
    ),
    optimisticTasks.length === 0
      ? h('p', { className: 'hint' }, '还没有任务。填写标题并提交，先看到乐观占位，随后替换为服务器确认数据。')
      : h('ul', null,
          optimisticTasks.map((t) =>
            h('li', { key: t.id },
              h('span', null, t.title),
              h('span', { className: `tag ${t.from === 'optimistic' ? 'pending' : 'done'}` },
                t.from === 'optimistic' ? 'pending' : 'saved'),
            ),
          ),
        ),
    isPending
      ? h('div', { className: 'statusbar on' }, '● 正在提交…（useFormStatus 已禁用按钮）')
      : h('div', { className: 'statusbar off' }, '○ 空闲 — 提交一个任务看 pending 与乐观更新。'),
  );
}

createRoot(document.getElementById('root')!).render(h(CreateForm));