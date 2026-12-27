CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL DEFAULT '',
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  disabled boolean NOT NULL DEFAULT false,
  -- 個人設定（學習語言、提醒時間等）
  settings jsonb NOT NULL DEFAULT '{}',
  last_reminder text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (lower(email));

-- 只存 token 的雜湊，資料庫外流也不能直接拿來登入
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invites (
  id serial PRIMARY KEY,
  code_hash text NOT NULL UNIQUE,
  used_by int REFERENCES users(id) ON DELETE SET NULL,
  used_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day date NOT NULL,
  n int NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
  id serial PRIMARY KEY,
  name text NOT NULL,
  -- BCP-47 語言代碼；NULL 代表跟隨預設學習語言
  language text,
  kind text NOT NULL DEFAULT 'word' CHECK (kind IN ('word', 'sentence')),
  fields jsonb NOT NULL,
  ai_prompt text NOT NULL DEFAULT '',
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notes (
  id serial PRIMARY KEY,
  template_id int NOT NULL REFERENCES templates(id) ON DELETE RESTRICT,
  title text NOT NULL,
  language text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'line')),
  ai_provider text,
  ai_model text,
  ease real NOT NULL DEFAULT 2.5,
  interval_days real NOT NULL DEFAULT 0,
  reps int NOT NULL DEFAULT 0,
  mistakes int NOT NULL DEFAULT 0,
  mastery int NOT NULL DEFAULT 0,
  due_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- 使用者自己加的標籤；時間標籤由 created_at 算出，不另外存
ALTER TABLE notes ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS practice_log (
  id bigserial PRIMARY KEY,
  note_id int REFERENCES notes(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('flashcard', 'spelling', 'sentence', 'pronunciation', 'speaking', 'listening', 'line_quiz')),
  score int CHECK (score BETWEEN 0 AND 100),
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS speaking_sessions (
  id serial PRIMARY KEY,
  scenario text NOT NULL,
  language text NOT NULL,
  targets jsonb NOT NULL DEFAULT '[]',
  messages jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS line_users (
  user_id text PRIMARY KEY,
  linked_at timestamptz NOT NULL DEFAULT now()
);

-- LINE 會重送 webhook，用事件 id 去除重複
CREATE TABLE IF NOT EXISTS line_events (
  id text PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- LINE 綁定代碼，每個帳號同時只有一組
CREATE TABLE IF NOT EXISTS line_codes (
  user_id int PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);

-- 個人資料的擁有者。建立管理者帳號之前的舊資料是 NULL，建立時會歸給管理者
ALTER TABLE templates ADD COLUMN IF NOT EXISTS user_id int REFERENCES users(id);
ALTER TABLE notes ADD COLUMN IF NOT EXISTS user_id int REFERENCES users(id);
ALTER TABLE practice_log ADD COLUMN IF NOT EXISTS user_id int REFERENCES users(id);
ALTER TABLE speaking_sessions ADD COLUMN IF NOT EXISTS user_id int REFERENCES users(id);
-- line_users.user_id 是 LINE 的使用者 id，account_id 才是這個系統的帳號
ALTER TABLE line_users ADD COLUMN IF NOT EXISTS account_id int REFERENCES users(id);
DROP INDEX IF EXISTS notes_due_idx, notes_created_idx, practice_log_created_idx;
CREATE INDEX IF NOT EXISTS notes_user_due_idx ON notes (user_id, due_at);
CREATE INDEX IF NOT EXISTS notes_user_created_idx ON notes (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS practice_log_user_idx ON practice_log (user_id, created_at);
CREATE INDEX IF NOT EXISTS templates_user_idx ON templates (user_id, position);

-- 查過的單字解釋，所有帳號共用；key 是提示、模型與單字的雜湊
CREATE TABLE IF NOT EXISTS ai_cache (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- API token：給外部程式新增筆記用。資料庫只留雜湊，token 只在建立時顯示一次
CREATE TABLE IF NOT EXISTS api_tokens (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '',
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
