"""The "hands": everything Jarvis can do on your computer.

Add a new ability by writing a function and decorating it with @tool.
confirm=True means Jarvis asks you (Yes/No buttons on your phone) before running it.
"""
import asyncio
import datetime as dt
import inspect
import json
import os
import platform
import re
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Awaitable, Callable

from . import config, specs

SYSTEM = platform.system()
TOOLS: dict[str, dict] = {}


@dataclass
class TaskContext:
    chat_id: int
    app: Any                                   # telegram Application (for reminders)
    memory: Any
    confirm: Callable[[str], Awaitable[bool]]  # asks you Yes/No on the phone
    files: list = field(default_factory=list)  # files to send back (screenshots, etc.)


def tool(description: str, params: dict | None = None, required: list | None = None, confirm: bool = False):
    params = params or {}

    def deco(fn):
        TOOLS[fn.__name__] = {
            "fn": fn,
            "confirm": confirm,
            "schema": {
                "type": "function",
                "function": {
                    "name": fn.__name__,
                    "description": description,
                    "parameters": {
                        "type": "object",
                        "properties": params,
                        "required": list(params) if required is None else required,
                    },
                },
            },
        }
        return fn

    return deco


def schemas() -> list[dict]:
    return [t["schema"] for t in TOOLS.values()]


async def call_tool(name: str, raw_args, ctx: TaskContext) -> str:
    spec = TOOLS.get(name)
    if not spec:
        return f"Unknown tool '{name}'."
    try:
        args = json.loads(raw_args or "{}") if isinstance(raw_args, str) else dict(raw_args or {})
    except json.JSONDecodeError:
        return "Arguments were not valid JSON."
    if spec["confirm"] and not config.AUTO_APPROVE:
        pretty = "\n".join(f"{k}: {v}" for k, v in args.items())
        if not await ctx.confirm(f"{name}\n{pretty}"[:900]):
            return "The user declined this action. Do not try it again unless asked."
    fn = spec["fn"]
    try:
        if inspect.iscoroutinefunction(fn):
            result = await fn(ctx, **args)
        else:
            result = await asyncio.to_thread(fn, ctx, **args)
    except TypeError as e:
        return f"Bad arguments: {e}"
    except Exception as e:  # report the failure to the brain instead of crashing
        return f"Error: {type(e).__name__}: {e}"
    text = str(result)
    return text if len(text) <= 8000 else text[:8000] + "\n...[cut]"


# ---------------------------------------------------------------- computer

@tool("Run a shell command on the user's computer (PowerShell on Windows, bash elsewhere) and return its output.",
      {"command": {"type": "string", "description": "The command to run"}}, confirm=True)
def run_command(ctx, command: str):
    if SYSTEM == "Windows":
        cmd = ["powershell", "-NoProfile", "-Command", command]
    else:
        cmd = ["bash", "-lc", command]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    out = (p.stdout or "") + (("\n[stderr]\n" + p.stderr) if p.stderr else "")
    return f"exit code {p.returncode}\n{out.strip() or '(no output)'}"


@tool("Open an app, file, folder or website on the computer, e.g. 'notepad', 'chrome', 'C:/Users/me/Desktop', 'https://youtube.com'.",
      {"target": {"type": "string"}})
def open_app(ctx, target: str):
    if SYSTEM == "Windows":
        if re.match(r"^[\w.-]+$", target) and not os.path.exists(target):
            safe = target.replace("'", "''")
            subprocess.Popen(["powershell", "-NoProfile", "-Command", f"Start-Process '{safe}'"])
        else:
            os.startfile(target)  # type: ignore[attr-defined]
    elif SYSTEM == "Darwin":
        if os.path.exists(target) or "://" in target:
            subprocess.Popen(["open", target])
        else:
            subprocess.Popen(["open", "-a", target])
    else:
        if os.path.exists(target) or "://" in target:
            subprocess.Popen(["xdg-open", target])
        else:
            subprocess.Popen([target])
    return f"Opened {target}"


@tool("Power control: shutdown, restart, sleep, lock, or cancel_shutdown. Shutdown/restart wait 60 seconds.",
      {"action": {"type": "string", "enum": ["shutdown", "restart", "sleep", "lock", "cancel_shutdown"]}},
      confirm=True)
def power(ctx, action: str):
    win = {
        "shutdown": "shutdown /s /t 60",
        "restart": "shutdown /r /t 60",
        "sleep": "rundll32.exe powrprof.dll,SetSuspendState 0,1,0",
        "lock": "rundll32.exe user32.dll,LockWorkStation",
        "cancel_shutdown": "shutdown /a",
    }
    mac = {
        "shutdown": "osascript -e 'tell app \"System Events\" to shut down'",
        "restart": "osascript -e 'tell app \"System Events\" to restart'",
        "sleep": "pmset sleepnow",
        "lock": "pmset displaysleepnow",
        "cancel_shutdown": "true",
    }
    linux = {
        "shutdown": "shutdown -h +1",
        "restart": "shutdown -r +1",
        "sleep": "systemctl suspend",
        "lock": "loginctl lock-session",
        "cancel_shutdown": "shutdown -c",
    }
    table = win if SYSTEM == "Windows" else mac if SYSTEM == "Darwin" else linux
    subprocess.Popen(table[action], shell=True)
    return f"{action} started."


@tool("Show this computer's specs and live usage (CPU, RAM, GPU, disks, battery).")
def system_info(ctx):
    import psutil

    lines = [specs.summary(), f"CPU use now: {psutil.cpu_percent(interval=0.5)}%",
             f"RAM use now: {psutil.virtual_memory().percent}%"]
    bat = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
    if bat:
        lines.append(f"Battery: {bat.percent}% ({'charging' if bat.power_plugged else 'on battery'})")
    lines.append(f"Uptime: {round((time.time() - psutil.boot_time()) / 3600, 1)} hours")
    return "\n".join(lines)


@tool("Take a screenshot of the computer screen and send it to the user's phone.")
def take_screenshot(ctx):
    import mss
    import mss.tools

    path = config.TMP_DIR / f"screen_{int(time.time())}.png"
    with mss.mss() as s:
        shot = s.grab(s.monitors[0])
        mss.tools.to_png(shot.rgb, shot.size, output=str(path))
    ctx.files.append(str(path))
    return "Screenshot taken and will be sent to the user."


@tool("List files and folders in a directory.", {"path": {"type": "string"}})
def list_dir(ctx, path: str):
    p = Path(os.path.expanduser(path))
    items = sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))[:300]
    return "\n".join(("[DIR] " if i.is_dir() else "      ") + i.name for i in items) or "(empty)"


@tool("Read a text file.", {"path": {"type": "string"}})
def read_file(ctx, path: str):
    return Path(os.path.expanduser(path)).read_text(encoding="utf-8", errors="replace")[:20000]


@tool("Create or overwrite a text file with the given content.",
      {"path": {"type": "string"}, "content": {"type": "string"}}, confirm=True)
def write_file(ctx, path: str, content: str):
    p = Path(os.path.expanduser(path))
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(content, encoding="utf-8")
    return f"Wrote {len(content)} characters to {p}"


@tool("Send a file from the computer to the user's phone.", {"path": {"type": "string"}})
def send_file(ctx, path: str):
    p = Path(os.path.expanduser(path))
    if not p.is_file():
        return f"No file at {p}"
    ctx.files.append(str(p))
    return f"{p.name} will be sent."


# ---------------------------------------------------------------- internet

@tool("Search the web (free, no key) and return the top results.", {"query": {"type": "string"}})
def web_search(ctx, query: str):
    try:
        from ddgs import DDGS
    except ImportError:
        from duckduckgo_search import DDGS  # older package name
    results = DDGS().text(query, max_results=6)
    return "\n\n".join(f"{r.get('title')}\n{r.get('href')}\n{r.get('body')}" for r in results) or "No results."


@tool("Download a web page and return its readable text.", {"url": {"type": "string"}})
def fetch_url(ctx, url: str):
    import httpx

    r = httpx.get(url, follow_redirects=True, timeout=20, headers={"User-Agent": "Mozilla/5.0"})
    html = re.sub(r"(?is)<(script|style|noscript).*?</\1>", " ", r.text)
    text = re.sub(r"(?s)<[^>]+>", " ", html)
    text = re.sub(r"\s+", " ", text)
    return text[:12000]


# ---------------------------------------------------------------- jarvis itself

async def _remind(context):
    await context.bot.send_message(context.job.chat_id, f"⏰ Reminder: {context.job.data}")


@tool("Set a reminder. Give minutes_from_now for a one-time reminder, or daily_at (24h 'HH:MM') for every day.",
      {"message": {"type": "string"},
       "minutes_from_now": {"type": "number"},
       "daily_at": {"type": "string", "description": "24-hour time like 07:30"}},
      required=["message"])
async def set_reminder(ctx, message: str, minutes_from_now: float | None = None, daily_at: str | None = None):
    jq = ctx.app.job_queue
    if daily_at:
        h, m = (int(x) for x in daily_at.split(":"))
        tz = dt.datetime.now().astimezone().tzinfo
        jq.run_daily(_remind, time=dt.time(h, m, tzinfo=tz), chat_id=ctx.chat_id, data=message)
        return f"Daily reminder set for {daily_at}: {message}"
    if minutes_from_now is None:
        return "Give minutes_from_now or daily_at."
    jq.run_once(_remind, when=float(minutes_from_now) * 60, chat_id=ctx.chat_id, data=message)
    return f"Reminder set in {minutes_from_now} minutes: {message}"


@tool("Switch Jarvis's brain (AI model). Options: local, claude, chatgpt, gemini, groq, openrouter.",
      {"name": {"type": "string"}})
async def switch_model(ctx, name: str):
    key = config.resolve_model(name)
    if not key:
        return f"Unknown model '{name}'. Options: {', '.join(config.MODELS)}"
    if not config.has_key(key):
        return f"{key} has no API key in .env yet, so it can't be used."
    ctx.memory.set(ctx.chat_id, "model", key)
    return f"Switched to {key}. It will answer from the next message on."
