# Jarvis: your home PC, controlled by voice from your phone

Send Jarvis a **voice note or text on Telegram** from anywhere. Your home computer hears it, thinks with the
**AI brain you choose** (free local model, Claude, ChatGPT, Gemini, Groq, OpenRouter), **does the task** on
the PC and replies by text and voice. You can switch brains at any time with a button, a command or by saying
"switch to Claude", and you can run several tasks at once.

```
Phone (Telegram voice/text) ──► Home PC: Whisper (speech→text) ──► Brain (any model) ──► Tools (do the work)
          ▲                                                                                       │
          └──────────────────────────── reply (text + voice + files) ◄────────────────────────────┘
```

No port forwarding is needed: the PC connects out to Telegram, so it's safe behind your home router.

---

## 1. Set up (Windows, about 20 minutes)

1. **Python 3.11+** from python.org. During install, tick **"Add Python to PATH"**.
2. **Ollama** from ollama.com (the free local brain). Install it and leave it running.
3. **Get this folder** onto your PC (download the repo as a ZIP or `git clone`), then open PowerShell in the `jarvis` folder:
   ```powershell
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   python -m jarvis.specs
   ```
   The last command **reads your PC's specs** and prints the best local model for your hardware, plus the
   lines to put in `.env`. Run the `ollama pull ...` command it prints.
4. **Create your Telegram bot:** in Telegram, message **@BotFather**, send `/newbot`, and copy the token.
5. Copy `.env.example` to `.env` and fill in `TELEGRAM_BOT_TOKEN` (plus any API keys you have, see section 3).
6. Start Jarvis with `python -m jarvis` (or double-click `start_jarvis.bat`).
7. In Telegram, open your bot and send `/id`. Put the number it gives you into `ALLOWED_USER_IDS` in `.env`,
   then restart Jarvis. **Only that account can control your PC.**
8. **Start with Windows:** press `Win+R`, type `shell:startup`, and put a shortcut to `start_jarvis.bat` there.

Mac and Linux work the same way (use `source .venv/bin/activate`).

## 2. Using it

| Say or type | What happens |
|---|---|
| "What's using my CPU right now?" | checks the PC and answers |
| "Open YouTube" / "open notepad" | opens it on the PC |
| "Take a screenshot" | sends the PC's screen to your phone |
| "Remind me to call mom in 30 minutes" / "every day at 7:30 remind me to work out" | reminders |
| "Search the web for the best free video editors" | web search, free |
| "Find the biggest files in my Downloads folder" | runs a command (asks you first) |
| "Shut down the computer" / "lock the PC" | power control (asks you first) |
| "Switch to Claude" / "use Gemini" / "switch to local" | changes brain instantly |
| `/model` | brain buttons; tap one to switch |
| `/tasks`, `/cancel 3`, `/cancel all` | see and stop running tasks (several run at once) |
| `/voice off` | text-only replies |
| `/new` | forget the conversation |
| `/specs` | your PC's hardware |

Risky actions (running commands, writing files, power) show **✅ Yes / ❌ No** buttons first.

## 3. The brains: free and paid

| Brain | Cost | Get a key |
|---|---|---|
| **local** (Ollama) | Free, private, works offline. Quality depends on your GPU | none |
| **groq** | Free tier (rate-limited), very fast | console.groq.com |
| **gemini** | Free tier (rate-limited) | aistudio.google.com |
| **openrouter** | Some free models (`:free`) | openrouter.ai |
| **claude** | Paid per use | console.anthropic.com |
| **chatgpt** | Paid per use | platform.openai.com |

**Important:** a ChatGPT Plus or Claude Pro **subscription does not include API access**. The API is billed
separately (pay-as-you-go). Free-tier limits change over time.

- Change the model versions any time in `.env` (`MODEL_CLAUDE=...`, etc.).
- `FALLBACK_ORDER`: if the current brain fails (no internet, out of credit), Jarvis tries these next. Keep
  only free ones there to avoid surprise bills.
- Any other provider LiteLLM supports can be added in `jarvis/config.py` (one line).

## 4. Safety

- Only the Telegram IDs in `ALLOWED_USER_IDS` can use the bot. Keep your bot token secret.
- `AUTO_APPROVE=false` (the default) means Jarvis asks before risky actions. Turning it on makes Jarvis
  fully autonomous, so a misunderstood request or a malicious web page could make it do damage.
- Never share your `.env` file. It holds your keys.

## 5. Adding new abilities

Every ability is a small Python function in `jarvis/tools.py`:

```python
@tool("Describe what it does so the AI knows when to use it.", {"city": {"type": "string"}})
def get_weather(ctx, city: str):
    ...
    return "result text"
```

Add `confirm=True` if it should ask you first. All brains can use it immediately.

## 6. Roadmap (next phases)

- **Phase 2, desktop control:** mouse/keyboard control (pyautogui), browser automation (Playwright /
  browser-use), and a wake word ("Hey Jarvis") on the PC's own microphone (openWakeWord).
- **Phase 3, life admin:** Google Calendar and Gmail (free APIs), a morning briefing, long-term memory.
- **Phase 4, YouTube studio:** idea → script → voice (Piper/edge-tts) → visuals (ComfyUI / free stock) →
  edit (ffmpeg/MoviePy) → upload as **private** with the YouTube Data API → you approve on your phone.
- **Phase 5, power on from anywhere:** enable **Wake-on-LAN** in your BIOS and network card, and keep a
  small always-on device at home (Raspberry Pi, old phone or a router with WOL) running Tailscale. A PC that
  is fully off can't hear Telegram, so that device wakes it. Shutting down already works (`power` tool).

## Files

```
jarvis/
  bot.py      Telegram remote: commands, voice notes, Yes/No buttons, multitasking
  brain.py    sends requests to the selected AI and runs the tool loop, with fallback
  config.py   settings from .env and the list of brains
  tools.py    the abilities (commands, apps, files, web, screenshot, power, reminders, switching)
  voice.py    Whisper speech-to-text and edge-tts text-to-speech
  memory.py   conversation history and settings (SQLite)
  specs.py    reads your hardware and recommends models (python -m jarvis.specs)
```
