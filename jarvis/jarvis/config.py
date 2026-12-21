"""Settings loaded from the .env file, plus the list of switchable brains."""
import os
import re
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

TMP_DIR = ROOT / "tmp"
TMP_DIR.mkdir(exist_ok=True)
DB_PATH = ROOT / "jarvis.db"

TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
ALLOWED_USER_IDS = {
    int(x) for x in re.split(r"[,\s]+", os.getenv("ALLOWED_USER_IDS", "")) if x.strip().isdigit()
}

# name -> (LiteLLM model string, env var holding its API key or None for local)
MODELS = {
    "local": (os.getenv("MODEL_LOCAL", "ollama_chat/qwen3:8b"), None),
    "claude": (os.getenv("MODEL_CLAUDE", "anthropic/claude-sonnet-5-5"), "ANTHROPIC_API_KEY"),
    "chatgpt": (os.getenv("MODEL_CHATGPT", "openai/gpt-4.1-mini"), "OPENAI_API_KEY"),
    "gemini": (os.getenv("MODEL_GEMINI", "gemini/gemini-2.5-flash"), "GEMINI_API_KEY"),
    "groq": (os.getenv("MODEL_GROQ", "groq/llama-3.3-70b-versatile"), "GROQ_API_KEY"),
    "openrouter": (
        os.getenv("MODEL_OPENROUTER", "openrouter/meta-llama/llama-3.3-70b-instruct:free"),
        "OPENROUTER_API_KEY",
    ),
}

# Words you might say for each brain
ALIASES = {
    "local": "local", "ollama": "local", "offline": "local", "free": "local", "qwen": "local",
    "claude": "claude", "anthropic": "claude",
    "chatgpt": "chatgpt", "chat gpt": "chatgpt", "gpt": "chatgpt", "openai": "chatgpt",
    "gemini": "gemini", "google": "gemini",
    "groq": "groq", "grok": "groq",
    "openrouter": "openrouter", "open router": "openrouter",
}

DEFAULT_MODEL = os.getenv("DEFAULT_MODEL", "local").strip().lower()
if DEFAULT_MODEL not in MODELS:
    DEFAULT_MODEL = "local"
FALLBACK_ORDER = [
    m.strip().lower() for m in os.getenv("FALLBACK_ORDER", "local,groq,gemini").split(",")
    if m.strip().lower() in MODELS
]

OLLAMA_API_BASE = os.getenv("OLLAMA_API_BASE", "http://localhost:11434")
os.environ.setdefault("OLLAMA_API_BASE", OLLAMA_API_BASE)

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small")
WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
WHISPER_COMPUTE = os.getenv("WHISPER_COMPUTE", "int8")
TTS_VOICE = os.getenv("TTS_VOICE", "en-US-GuyNeural")

AUTO_APPROVE = os.getenv("AUTO_APPROVE", "false").strip().lower() == "true"
MAX_TOOL_STEPS = 15
HISTORY_LENGTH = 20


def resolve_model(name: str) -> str | None:
    """Turn 'Chat GPT', 'google', 'offline'... into a model key, or None."""
    n = (name or "").strip().lower()
    if n in MODELS:
        return n
    for alias in sorted(ALIASES, key=len, reverse=True):
        if alias in n:
            return ALIASES[alias]
    return None


def exact_model(name: str) -> str | None:
    """Only an exact brain name ('gemini', 'chat gpt'), for quick voice switching."""
    n = re.sub(r"\s+", " ", (name or "").strip().lower())
    return n if n in MODELS else ALIASES.get(n)


def has_key(key: str) -> bool:
    env = MODELS[key][1]
    return env is None or bool(os.getenv(env, "").strip())


def ollama_running() -> bool:
    import httpx

    try:
        return httpx.get(f"{OLLAMA_API_BASE}/api/tags", timeout=1.0).status_code == 200
    except Exception:
        return False
