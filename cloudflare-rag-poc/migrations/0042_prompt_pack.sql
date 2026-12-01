-- Claude への指示文の本文（2026-12-01）
--   パネル（配布物）には指示文を入れず、鍵（{{P:名前}}）だけを送る。/claude/messages が、Claude に送る直前に、ここの本文へ置き換える。
--   本文は git に入れない（開発者の手元の houdini/prompt_pack/*.txt から、scripts/prompt_pack.py publish で入れる）。
CREATE TABLE IF NOT EXISTS prompt_pack (
  key        TEXT PRIMARY KEY,
  text       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
