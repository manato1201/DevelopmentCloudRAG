-- トークンの追加申請と、チュートリアル生成の記録（2026-12-01）
--
-- budget_requests … 予算（Claude / RAG）を使い切った利用者が、パネルから追加を申請する。管理者が管理画面で承認・却下する。
--   承認は /admin/keys/charge と同じく used_tokens を amount だけ戻す（上限そのものは変えない）。
--   1 人 1 種類につき、未処理（pending）は 1 件まで（重ねて送ると、その 1 件を書き換える）。
-- tutorial_records … パネルで生成したチュートリアル（Markdown と条件・費用）を、管理者が Cloudflare の管理画面で読めるように保存する。
--   tutorial_key ごとに 1 件（同じ生成を保存し直したら上書き）。Markdown は 300,000 文字まで。

CREATE TABLE IF NOT EXISTS budget_requests (
  request_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT NOT NULL,
  budget_type     TEXT NOT NULL,          -- 'claude' | 'rag'
  amount_tokens   INTEGER NOT NULL,       -- 申請した量
  reason          TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'approved' | 'rejected'
  decided_amount  INTEGER,                -- 承認した量（申請と違う量で承認できる）
  admin_note      TEXT NOT NULL DEFAULT '',
  decided_by      TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  decided_at      INTEGER
);
CREATE INDEX IF NOT EXISTS idx_budget_requests_status ON budget_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_budget_requests_user ON budget_requests(user_id, budget_type, status);

CREATE TABLE IF NOT EXISTS tutorial_records (
  record_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT NOT NULL,
  tutorial_key    TEXT NOT NULL,
  title           TEXT NOT NULL DEFAULT '',
  topic           TEXT NOT NULL DEFAULT '',
  requirements    TEXT NOT NULL DEFAULT '',
  level           TEXT,
  model           TEXT,
  source_mode     TEXT,                   -- 'testgeometry' | 'auto' | 'model'
  houdini_version TEXT,
  completed       INTEGER NOT NULL DEFAULT 1,
  markdown        TEXT NOT NULL DEFAULT '',
  metrics_json    TEXT NOT NULL DEFAULT '{}',
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  UNIQUE(user_id, tutorial_key)
);
CREATE INDEX IF NOT EXISTS idx_tutorial_records_updated ON tutorial_records(updated_at);
