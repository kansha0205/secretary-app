// 自分専用の秘書アプリ - サーバー本体
// Node.jsの標準モジュールのみ使用（追加インストール不要）

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---- データの読み書き ----

// データを読み込む。ファイルが無ければ初期データを返す。
function loadData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const data = JSON.parse(raw);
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

// データをファイルに保存する。
function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// ---- リクエストボディ（JSON）を読む ----
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      // 過大なデータを防ぐ
      if (body.length > 1e6) {
        req.destroy();
        reject(new Error('body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

// JSONレスポンスを返す
function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(payload);
}

// 静的ファイルを返す
function sendStatic(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
  };
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

// ---- サーバー ----
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const { pathname } = url;

  // API: 全データ取得
  if (pathname === '/api/data' && req.method === 'GET') {
    const data = loadData();
    // 振り返りは週（ISO週キー）の新しい順に並べる
    const reviews = [...data.reviews].sort((a, b) => b.week.localeCompare(a.week));
    return sendJson(res, 200, {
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

  // API: メモ追加
  if (pathname === '/api/memos' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const title = (body.title || '').toString().trim();
      const content = (body.content || '').toString().trim();
      if (!title && !content) {
        return sendJson(res, 400, { error: 'タイトルか本文を入力してください' });
      }
      const data = loadData();
      const memo = {
        id: data.nextId++,
        title,
        content,
        createdAt: new Date().toISOString(),
      };
      data.memos.unshift(memo);
      saveData(data);
      return sendJson(res, 201, memo);
    } catch (e) {
      return sendJson(res, 400, { error: '不正なリクエストです' });
    }
  }

  // API: メモ削除
  const memoDelMatch = pathname.match(/^\/api\/memos\/(\d+)$/);
  if (memoDelMatch && req.method === 'DELETE') {
    const id = Number(memoDelMatch[1]);
    const data = loadData();
    data.memos = data.memos.filter((m) => m.id !== id);
    saveData(data);
    return sendJson(res, 200, { ok: true });
  }

  // API: タスク追加
  if (pathname === '/api/tasks' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const text = (body.text || '').toString().trim();
      if (!text) {
        return sendJson(res, 400, { error: 'タスク内容を入力してください' });
      }
      const data = loadData();
      const task = {
        id: data.nextId++,
        text,
        done: false,
        createdAt: new Date().toISOString(),
      };
      data.tasks.unshift(task);
      saveData(data);
      return sendJson(res, 201, task);
    } catch (e) {
      return sendJson(res, 400, { error: '不正なリクエストです' });
    }
  }

  // API: タスク完了状態の切り替え
  const taskToggleMatch = pathname.match(/^\/api\/tasks\/(\d+)\/toggle$/);
  if (taskToggleMatch && req.method === 'PATCH') {
    const id = Number(taskToggleMatch[1]);
    const data = loadData();
    const task = data.tasks.find((t) => t.id === id);
    if (!task) return sendJson(res, 404, { error: 'タスクが見つかりません' });
    task.done = !task.done;
    task.completedAt = task.done ? new Date().toISOString() : null;
    saveData(data);
    return sendJson(res, 200, task);
  }

  // API: タスク削除
  const taskDelMatch = pathname.match(/^\/api\/tasks\/(\d+)$/);
  if (taskDelMatch && req.method === 'DELETE') {
    const id = Number(taskDelMatch[1]);
    const data = loadData();
    data.tasks = data.tasks.filter((t) => t.id !== id);
    saveData(data);
    return sendJson(res, 200, { ok: true });
  }

  // API: 週次の振り返りを記録（同じ週があれば上書き）
  if (pathname === '/api/reviews' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const week = (body.week || '').toString().trim();
      const comment = (body.comment || '').toString().trim();
      // 週キーの形式チェック（例: 2026-W43）
      if (!/^\d{4}-W\d{2}$/.test(week)) {
        return sendJson(res, 400, { error: '週を選択してください' });
      }
      if (!comment) {
        return sendJson(res, 400, { error: '振り返りコメントを入力してください' });
      }
      const data = loadData();
      const now = new Date().toISOString();
      const existing = data.reviews.find((r) => r.week === week);
      if (existing) {
        existing.comment = comment;
        existing.updatedAt = now;
        saveData(data);
        return sendJson(res, 200, existing);
      }
      const review = { id: data.nextId++, week, comment, createdAt: now, updatedAt: now };
      data.reviews.push(review);
      saveData(data);
      return sendJson(res, 201, review);
    } catch (e) {
      return sendJson(res, 400, { error: '不正なリクエストです' });
    }
  }

  // API: 振り返り削除
  const reviewDelMatch = pathname.match(/^\/api\/reviews\/(\d+)$/);
  if (reviewDelMatch && req.method === 'DELETE') {
    const id = Number(reviewDelMatch[1]);
    const data = loadData();
    data.reviews = data.reviews.filter((r) => r.id !== id);
    saveData(data);
    return sendJson(res, 200, { ok: true });
  }

  // 静的ファイル
  if (req.method === 'GET') {
    let filePath = pathname === '/' ? '/index.html' : pathname;
    // ディレクトリトラバーサル対策
    const safePath = path.normalize(path.join(PUBLIC_DIR, filePath));
    if (!safePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    return sendStatic(res, safePath);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(PORT, () => {
  console.log(`秘書アプリが起動しました → http://localhost:${PORT}`);
});
