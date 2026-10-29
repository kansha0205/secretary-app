// Cloudflare Pages Functions: /api/* の全ルートを1ファイルで処理する。
// データは Cloudflare KV（バインディング名: SECRETARY_KV）に保存する。
//   ※ ローカルの server.js はファイル(data.json)保存、こちらは KV 保存。
//      どちらも public/index.html と同じ API 仕様。

const DATA_KEY = 'data';

// KV からデータを読み込む（無ければ初期値）
async function loadData(env) {
  try {
    const raw = await env.SECRETARY_KV.get(DATA_KEY);
    const data = raw ? JSON.parse(raw) : {};
    return {
      memos: Array.isArray(data.memos) ? data.memos : [],
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
      reviews: Array.isArray(data.reviews) ? data.reviews : [],
      nextId: typeof data.nextId === 'number' ? data.nextId : 1,
    };
  } catch (e) {
    return { memos: [], tasks: [], reviews: [], nextId: 1 };
  }
}

// KV にデータを保存する
async function saveData(env, data) {
  await env.SECRETARY_KV.put(DATA_KEY, JSON.stringify(data));
}

// JSON レスポンスを返す
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function onRequest(context) {
  const { request, env } = context;

  // KV バインディング未設定のときは分かりやすく返す
  if (!env.SECRETARY_KV) {
    return json({ error: 'KVバインディング SECRETARY_KV が未設定です（Cloudflareの設定を確認してください）' }, 500);
  }

  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // GET /api/data — 全データ＋ダッシュボード集計
  if (path === '/api/data' && method === 'GET') {
    const data = await loadData(env);
    const reviews = [...data.reviews].sort((a, b) => b.week.localeCompare(a.week));
    return json({
      memos: data.memos,
      tasks: data.tasks,
      reviews,
      stats: {
        memoCount: data.memos.length,
        taskCount: data.tasks.length,
        pendingTaskCount: data.tasks.filter((t) => !t.done).length,
        completedTaskCount: data.tasks.filter((t) => t.done).length,
        reviewCount: reviews.length,
        latestReview: reviews[0] || null,
      },
    });
  }

  // POST /api/memos — メモ追加
  if (path === '/api/memos' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const title = (body.title || '').toString().trim();
    const content = (body.content || '').toString().trim();
    if (!title && !content) return json({ error: 'タイトルか本文を入力してください' }, 400);
    const data = await loadData(env);
    const memo = { id: data.nextId++, title, content, createdAt: new Date().toISOString() };
    data.memos.unshift(memo);
    await saveData(env, data);
    return json(memo, 201);
  }

  // DELETE /api/memos/:id — メモ削除
  let match = path.match(/^\/api\/memos\/(\d+)$/);
  if (match && method === 'DELETE') {
    const id = Number(match[1]);
    const data = await loadData(env);
    data.memos = data.memos.filter((x) => x.id !== id);
    await saveData(env, data);
    return json({ ok: true });
  }

  // POST /api/tasks — タスク追加
  if (path === '/api/tasks' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const text = (body.text || '').toString().trim();
    if (!text) return json({ error: 'タスク内容を入力してください' }, 400);
    const data = await loadData(env);
    const task = { id: data.nextId++, text, done: false, createdAt: new Date().toISOString() };
    data.tasks.unshift(task);
    await saveData(env, data);
    return json(task, 201);
  }

  // PATCH /api/tasks/:id/toggle — 完了状態の切り替え
  match = path.match(/^\/api\/tasks\/(\d+)\/toggle$/);
  if (match && method === 'PATCH') {
    const id = Number(match[1]);
    const data = await loadData(env);
    const task = data.tasks.find((t) => t.id === id);
    if (!task) return json({ error: 'タスクが見つかりません' }, 404);
    task.done = !task.done;
    task.completedAt = task.done ? new Date().toISOString() : null;
    await saveData(env, data);
    return json(task);
  }

  // DELETE /api/tasks/:id — タスク削除
  match = path.match(/^\/api\/tasks\/(\d+)$/);
  if (match && method === 'DELETE') {
    const id = Number(match[1]);
    const data = await loadData(env);
    data.tasks = data.tasks.filter((t) => t.id !== id);
    await saveData(env, data);
    return json({ ok: true });
  }

  // POST /api/reviews — 週次の振り返りを記録（同じ週は上書き）
  if (path === '/api/reviews' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const week = (body.week || '').toString().trim();
    const comment = (body.comment || '').toString().trim();
    if (!/^\d{4}-W\d{2}$/.test(week)) return json({ error: '週を選択してください' }, 400);
    if (!comment) return json({ error: '振り返りコメントを入力してください' }, 400);
    const data = await loadData(env);
    const now = new Date().toISOString();
    const existing = data.reviews.find((r) => r.week === week);
    if (existing) {
      existing.comment = comment;
      existing.updatedAt = now;
      await saveData(env, data);
      return json(existing);
    }
    const review = { id: data.nextId++, week, comment, createdAt: now, updatedAt: now };
    data.reviews.push(review);
    await saveData(env, data);
    return json(review, 201);
  }

  // DELETE /api/reviews/:id — 振り返り削除
  match = path.match(/^\/api\/reviews\/(\d+)$/);
  if (match && method === 'DELETE') {
    const id = Number(match[1]);
    const data = await loadData(env);
    data.reviews = data.reviews.filter((r) => r.id !== id);
    await saveData(env, data);
    return json({ ok: true });
  }

  return json({ error: 'Not Found' }, 404);
}
