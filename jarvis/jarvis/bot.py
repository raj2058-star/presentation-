"""Telegram remote control: talk to your home PC from your phone, by text or voice note.

The bot connects OUT to Telegram (polling), so you don't open any ports on your router.
"""
import asyncio
import itertools
import logging
import re
import time
import uuid

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.constants import ChatAction
from telegram.ext import (Application, ApplicationBuilder, CallbackQueryHandler, CommandHandler,
                          ContextTypes, MessageHandler, filters)

from . import config, voice
from .brain import Brain
from .memory import Memory
from .tools import TaskContext

log = logging.getLogger("jarvis.bot")
memory = Memory()
brain = Brain(memory)

RUNNING: dict[int, dict] = {}          # task number -> info (for /tasks and /cancel)
_task_ids = itertools.count(1)
PENDING: dict[str, asyncio.Future] = {}  # confirmation id -> future(bool)

SWITCH_RE = re.compile(
    r"^\s*(?:hey\s+)?(?:jarvis[,\s]+)?(?:please\s+)?"
    r"(?:(?:switch|change)(?:\s+(?:the|your))?(?:\s+(?:model|brain|ai))?(?:\s+(?:to|over to))?|use)\s+"
    r"(?:the\s+)?(?P<name>[\w\s]+?)(?:\s+(?:model|brain|ai|mode|now))?\s*[.!]?\s*$",
    re.I,
)

HELP = """🤖 *Jarvis* is listening. Send text or a voice note.

*Brains*
/model, show the brain buttons and switch
/model claude, switch directly (or just say "switch to Gemini")
*Tasks* (several can run at once)
/tasks, show what's running
/cancel 3, stop task 3 (/cancel all stops every task)
*Other*
/voice on|off, spoken replies to voice notes
/new, forget this conversation
/specs, this computer's hardware
/id, your Telegram ID"""


# ------------------------------------------------------------------ helpers

def allowed(update: Update) -> bool:
    u = update.effective_user
    return bool(u and u.id in config.ALLOWED_USER_IDS)


async def deny(update: Update):
    uid = update.effective_user.id if update.effective_user else "?"
    if update.effective_message:
        await update.effective_message.reply_text(
            f"Not authorised. Your Telegram ID is {uid}. If this is you, put it in ALLOWED_USER_IDS "
            "in the .env file and restart Jarvis.")


async def send_long(bot, chat_id: int, text: str):
    for i in range(0, len(text), 4000):
        await bot.send_message(chat_id, text[i:i + 4000])


def model_keyboard(chat_id: int) -> InlineKeyboardMarkup:
    current = memory.model(chat_id)
    buttons = []
    for key in config.MODELS:
        mark = "✅ " if key == current else ("" if config.has_key(key) else "🔒 ")
        buttons.append(InlineKeyboardButton(f"{mark}{key}", callback_data=f"m:{key}"))
    rows = [buttons[i:i + 3] for i in range(0, len(buttons), 3)]
    return InlineKeyboardMarkup(rows)


def set_model(chat_id: int, key: str) -> str:
    if not config.has_key(key):
        env = config.MODELS[key][1]
        return f"🔒 {key} needs {env} in your .env file first."
    if key == "local" and not config.ollama_running():
        memory.set(chat_id, "model", key)
        return "Switched to local, but Ollama doesn't seem to be running. Start the Ollama app."
    memory.set(chat_id, "model", key)
    return f"🧠 Switched to {key} ({config.MODELS[key][0]})."


async def ask_confirmation(bot, chat_id: int, description: str) -> bool:
    cid = uuid.uuid4().hex[:10]
    fut = asyncio.get_running_loop().create_future()
    PENDING[cid] = fut
    kb = InlineKeyboardMarkup([[InlineKeyboardButton("✅ Yes", callback_data=f"c:{cid}:y"),
                                InlineKeyboardButton("❌ No", callback_data=f"c:{cid}:n")]])
    await bot.send_message(chat_id, f"⚠️ Allow this?\n\n{description}", reply_markup=kb)
    try:
        return await asyncio.wait_for(fut, timeout=180)
    except asyncio.TimeoutError:
        await bot.send_message(chat_id, "No answer in 3 minutes, so I didn't do it.")
        return False
    finally:
        PENDING.pop(cid, None)


# ------------------------------------------------------------------ the main work

async def handle_request(update: Update, context: ContextTypes.DEFAULT_TYPE, text: str, spoken: bool):
    chat_id = update.effective_chat.id
    msg = update.effective_message

    m = SWITCH_RE.match(text)
    if m and len(text.split()) <= 8:
        key = config.exact_model(m.group("name"))
        if key:
            await msg.reply_text(set_model(chat_id, key))
            return

    task_no = next(_task_ids)
    RUNNING[task_no] = {"chat": chat_id, "text": text[:60], "start": time.time(),
                        "task": asyncio.current_task()}
    if len(RUNNING) > 1:
        await msg.reply_text(f"▶️ Started task #{task_no} (running: {len(RUNNING)}).")
    ctx = TaskContext(chat_id=chat_id, app=context.application, memory=memory,
                      confirm=lambda d: ask_confirmation(context.bot, chat_id, d))
    typing = asyncio.create_task(_keep_typing(context.bot, chat_id))
    try:
        reply, used = await brain.run(ctx, text)
    except asyncio.CancelledError:
        await context.bot.send_message(chat_id, f"🛑 Task #{task_no} cancelled.")
        return
    except Exception as e:
        log.exception("task failed")
        reply, used = f"⚠️ Something went wrong: {e}", memory.model(chat_id)
    finally:
        typing.cancel()
        RUNNING.pop(task_no, None)

    tag = f"\n\n· #{task_no} · {used}"
    await send_long(context.bot, chat_id, reply + tag)
    for path in ctx.files:
        try:
            with open(path, "rb") as f:
                if path.lower().endswith((".png", ".jpg", ".jpeg")):
                    await context.bot.send_photo(chat_id, f)
                else:
                    await context.bot.send_document(chat_id, f)
        except Exception as e:
            await context.bot.send_message(chat_id, f"Couldn't send {path}: {e}")
    if spoken and memory.get(chat_id, "voice", "on") == "on":
        try:
            out = str(config.TMP_DIR / f"reply_{task_no}.mp3")
            await voice.speak(reply, out)
            with open(out, "rb") as f:
                await context.bot.send_voice(chat_id, f)
        except Exception as e:
            log.warning("TTS failed: %s", e)


async def _keep_typing(bot, chat_id):
    try:
        while True:
            await bot.send_chat_action(chat_id, ChatAction.TYPING)
            await asyncio.sleep(4)
    except Exception:
        pass


# ------------------------------------------------------------------ handlers

async def on_text(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    await handle_request(update, context, update.effective_message.text, spoken=False)


async def on_voice(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    msg = update.effective_message
    media = msg.voice or msg.audio
    path = str(config.TMP_DIR / f"in_{media.file_unique_id}.ogg")
    await (await media.get_file()).download_to_drive(path)
    try:
        text = await voice.transcribe(path)
    except Exception as e:
        return await msg.reply_text(f"⚠️ Couldn't understand the audio: {e}")
    if not text:
        return await msg.reply_text("I couldn't hear any words in that.")
    await msg.reply_text(f"🎙️ {text}")
    await handle_request(update, context, text, spoken=True)


async def on_callback(update: Update, context: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    if not allowed(update):
        return await q.answer("Not authorised")
    data = q.data or ""
    if data.startswith("m:"):
        result = set_model(q.message.chat_id, data[2:])
        await q.answer(result[:190])
        await q.edit_message_text(result + "\n\nPick a brain:", reply_markup=model_keyboard(q.message.chat_id))
    elif data.startswith("c:"):
        _, cid, ans = data.split(":")
        fut = PENDING.get(cid)
        if fut and not fut.done():
            fut.set_result(ans == "y")
            await q.edit_message_text(q.message.text + ("\n\n✅ Allowed" if ans == "y" else "\n\n❌ Declined"))
        else:
            await q.answer("This request has expired.")
            return
        await q.answer()


async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    await update.effective_message.reply_text(HELP, parse_mode="Markdown")


async def cmd_id(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.effective_message.reply_text(f"Your Telegram ID: {update.effective_user.id}")


async def cmd_model(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    chat_id = update.effective_chat.id
    if context.args:
        key = config.resolve_model(" ".join(context.args))
        text = set_model(chat_id, key) if key else f"Unknown brain. Options: {', '.join(config.MODELS)}"
        return await update.effective_message.reply_text(text)
    await update.effective_message.reply_text(
        f"Current brain: {memory.model(chat_id)}\n🔒 = add its API key to .env first.\n\nPick a brain:",
        reply_markup=model_keyboard(chat_id))


async def cmd_tasks(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    if not RUNNING:
        return await update.effective_message.reply_text("Nothing running.")
    now = time.time()
    lines = [f"#{n} · {int(now - t['start'])}s · {t['text']}" for n, t in RUNNING.items()]
    await update.effective_message.reply_text("Running:\n" + "\n".join(lines))


async def cmd_cancel(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    arg = (context.args or ["all"])[0].lstrip("#")
    targets = list(RUNNING) if arg == "all" else [int(arg)] if arg.isdigit() else []
    hit = [n for n in targets if n in RUNNING]
    for n in hit:
        RUNNING[n]["task"].cancel()
    await update.effective_message.reply_text(f"Cancelling: {', '.join(f'#{n}' for n in hit)}" if hit
                                              else "No such task. See /tasks.")


async def cmd_voice(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    val = (context.args or [""])[0].lower()
    if val in ("on", "off"):
        memory.set(update.effective_chat.id, "voice", val)
    await update.effective_message.reply_text(
        f"Spoken replies: {memory.get(update.effective_chat.id, 'voice', 'on')}")


async def cmd_new(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    memory.clear(update.effective_chat.id)
    await update.effective_message.reply_text("🧹 Fresh conversation started.")


async def cmd_specs(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    from . import specs

    s = await asyncio.to_thread(specs.get_specs)
    r = specs.recommend(s)
    text = await asyncio.to_thread(specs.summary)
    await update.effective_message.reply_text(
        f"{text}\n\nBest local model: {r['ollama_model']}\n{r['note']}")


def build_app() -> Application:
    if not config.TELEGRAM_BOT_TOKEN:
        raise SystemExit("TELEGRAM_BOT_TOKEN is empty. Copy .env.example to .env and fill it in.")
    app = ApplicationBuilder().token(config.TELEGRAM_BOT_TOKEN).concurrent_updates(True).build()
    app.add_handler(CommandHandler(["start", "help"], cmd_start))
    app.add_handler(CommandHandler("id", cmd_id))
    app.add_handler(CommandHandler("model", cmd_model))
    app.add_handler(CommandHandler("tasks", cmd_tasks))
    app.add_handler(CommandHandler("cancel", cmd_cancel))
    app.add_handler(CommandHandler("voice", cmd_voice))
    app.add_handler(CommandHandler("new", cmd_new))
    app.add_handler(CommandHandler("specs", cmd_specs))
    app.add_handler(CallbackQueryHandler(on_callback))
    app.add_handler(MessageHandler(filters.VOICE | filters.AUDIO, on_voice))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, on_text))
    return app


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    if not config.ALLOWED_USER_IDS:
        log.warning("ALLOWED_USER_IDS is empty: nobody can use the bot. Send /id to the bot to get your ID.")
    if config.AUTO_APPROVE:
        log.warning("AUTO_APPROVE is on: risky actions run WITHOUT asking you.")
    log.info("Default brain: %s. Fallbacks: %s", config.DEFAULT_MODEL, config.FALLBACK_ORDER)
    build_app().run_polling(allowed_updates=Update.ALL_TYPES)
