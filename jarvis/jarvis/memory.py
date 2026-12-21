"""Conversation history and per-chat settings, stored in a local SQLite file."""
import sqlite3
import time

from . import config


class Memory:
    def __init__(self, path=config.DB_PATH):
        self.db = sqlite3.connect(str(path), check_same_thread=False)
        self.db.executescript(
            """
            CREATE TABLE IF NOT EXISTS messages(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_id INTEGER, role TEXT, content TEXT, ts REAL);
            CREATE TABLE IF NOT EXISTS settings(
                chat_id INTEGER, key TEXT, value TEXT, PRIMARY KEY(chat_id, key));
            """
        )
        self.db.commit()

    def add(self, chat_id: int, role: str, content: str):
        self.db.execute(
            "INSERT INTO messages(chat_id, role, content, ts) VALUES (?,?,?,?)",
            (chat_id, role, content, time.time()),
        )
        self.db.commit()

    def history(self, chat_id: int, limit: int = config.HISTORY_LENGTH) -> list[dict]:
        rows = self.db.execute(
            "SELECT role, content FROM messages WHERE chat_id=? ORDER BY id DESC LIMIT ?",
            (chat_id, limit),
        ).fetchall()
        return [{"role": r, "content": c} for r, c in reversed(rows)]

    def clear(self, chat_id: int):
        self.db.execute("DELETE FROM messages WHERE chat_id=?", (chat_id,))
        self.db.commit()

    def get(self, chat_id: int, key: str, default=None):
        row = self.db.execute(
            "SELECT value FROM settings WHERE chat_id=? AND key=?", (chat_id, key)
        ).fetchone()
        return row[0] if row else default

    def set(self, chat_id: int, key: str, value: str):
        self.db.execute(
            "INSERT OR REPLACE INTO settings(chat_id, key, value) VALUES (?,?,?)",
            (chat_id, key, value),
        )
        self.db.commit()

    def model(self, chat_id: int) -> str:
        m = self.get(chat_id, "model", config.DEFAULT_MODEL)
        return m if m in config.MODELS else config.DEFAULT_MODEL
