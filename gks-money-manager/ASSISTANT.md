# The assistant

You choose who answers, at the top of the conversation or under **Settings → AI providers**:

| | Where it runs | Needs | Cost |
|---|---|---|---|
| **Gemini, Claude, ChatGPT** | Online, through your own server | [Section 4 of SETUP.md](SETUP.md) and your own API key | Billed by the company; Gemini has a free tier |
| **Local Offline AI** | On your device | Nothing for records, calculator and library. A free download for open questions | None |

Until you choose an online company, nothing you ask leaves the device. The app never changes the company by itself.

## Online AI
- **What is sent:** your question, the conversation so far, and general instructions. If you allowed it for that company, also the figures a question needs, for example this month's spending. The model asks the app for one report at a time. It never receives the whole database.
- **Figures** are always worked out by the app. In an answer about your records, an amount that came from no record, calculation or message is replaced by […]. **From your records** under an answer shows what the model was given.
- **Changes:** the model can prepare one new record. It is saved only after you press **Yes, add it**. It cannot change or delete records, or make payments.
- **Files:** the app asks before each file is sent and says to whom. PDFs and pictures go as they are; Word, Excel, CSV and text files go as text. **Read on this device** never uploads.
- **Voice:** Google and OpenAI offer an online voice, Claude does not. Speak normally; you can interrupt. One line lasts up to 15 minutes. The Listen button under answers always uses the voice of the device.
- **If it fails**, your question stays. Try again, ask another connected company, or let the device answer.
- **Models that decline:** Claude Opus and Sonnet may hand a question to another Claude model when their safety check declines it. The answer says so.
- **Cost** under an answer and under **Usage and cost** is an estimate from token counts and published prices. The price of Gemini's live dictation was not found published, so the price of its voice service is used.

# Local Offline AI

This part runs on your own phone, tablet or computer. No question, record, file or recording is sent anywhere.

## What works at once, without any download
- Answers from your records in English, Korean and Nepali: spending, income, savings, remittances, budgets, comparisons, pay and 주휴수당
- The calculator, and currency conversion with your last recorded rate or one you type
- The finance library, with sources
- Reading PDF, DOCX, XLSX, CSV, TXT, JPG and PNG files

An AI model is optional. It adds explanations in its own words, comments on your figures, and answers to general questions.

## The conversation
- **New conversation** (pen) starts an empty one. The menu shows all conversations by day. Search looks inside the answers too, and opens the place it found.
- Under each message: copy, listen, answer again, and change and send again. Earlier versions stay behind the small arrows, so nothing is lost.
- **+** reads a photo or file inside the conversation. On a computer you can also drop or paste it.
- Answers can hold headings, lists, tables, formulas, code and charts. Charts and formulas in answers about your money are drawn from the app's own figures.
- Light, dark or as the device: **Settings → Appearance**, for the whole app.
- The microphone in the message field writes down what you say, for you to check and send.

## The voice conversation
Press the round button with the sound wave. The circle shows what is happening:

| | Colour | Movement |
|---|---|---|
| Listening | Blue | Rays follow your voice |
| Thinking | Violet | Dots circle around it |
| Speaking | Orange and pink | Waves follow the spoken voice |
| Paused or microphone off | Grey | Still |

Tap the circle to finish speaking, or to interrupt an answer. **Pause**, **Mute**, **Mic** and **End** are below. After two silences it stops listening until you tap. Nepali is shown for you to check before it is asked. Adding or deleting a record is never done by voice alone: you confirm it on the screen.

## Set up on Android
1. Install the APK over the app you have. Your data and sign-in stay.
2. Open **Assistant**, then **Set-up**, on Wi-Fi.
3. Under **AI models**, download the one marked "Suggested". You can pause and continue.
4. Under **Voice**, download the voice packs you want.
5. Turn on airplane mode and ask something, to see that it works offline.

## Set up on a computer
1. Open your web app in Chrome or Edge, open **Assistant** once, and wait a minute so that the parts are stored.
2. To have it as a desktop app, choose **Install** in the address bar.
3. Under **Set-up**, download a model, or press **Open a model file** and choose a GGUF file you already have.
4. For larger and faster models, run llama.cpp on the same computer and connect to it under **Larger models on a computer**:
   `llama-server -m model.gguf --port 8080`

## Models
| Model | Storage | Device memory | Notes |
|---|---|---|---|
| None | 0 | any | Calculator, records, library and files |
| Qwen3.5 0.8B | 0.5 GB | 4 GB | Simple answers. Weak in Nepali, and may answer in English |
| Qwen3.5 2B | 1.3 GB | 6 GB | Better in English and Korean |
| Gemma 4 E2B | 2.6 GB | 8 GB | Best of those tested, also in Nepali |
| Gemma 4 E4B | 4.2 GB | 12 GB | Android only. Not tested |

Any other chat model in GGUF form can be opened with **Open a model file**. The app does not need to be rebuilt.

## Voice packs on Android
| Pack | Download | Notes |
|---|---|---|
| Female voice, English and Korean | 129 MB | Five voices |
| Female voice, Nepali | 33 MB | |
| Speech recognition, English and Korean | 208 MB | |
| Speech recognition, Nepali | 293 MB | Makes spelling mistakes, so the text is shown for you to check first |

In a browser, only voices and recognition that work inside the computer are used. Which languages are available depends on the computer. Nepali is usually missing there.

## How answers are kept right
- Figures are calculated from your records by the app, never by the AI model.
- If the model writes a number that is not in your records, the library, your file or your question, the app replaces it with […].
- Library articles show their source. Rules that change, such as the minimum wage, are marked when they may be outdated.
- Offline, the assistant cannot know today's exchange rates, prices or news.
- Adding, deleting and budget changes always wait for your confirmation. So does importing from a file.

## What each device needs
| Device | Works |
|---|---|
| Android 8 or newer | Records, calculator, library, voice and AI models. Memory decides which model fits |
| Android with a WebView from 2022 or newer (version 97) | Also PDF, JPG and PNG files. Update "Android System WebView" in the Play Store if the app says it is too old |
| Windows, Mac, Linux or Chromebook with Chrome or Edge | Everything except downloadable voice packs. The computer's own offline voices are used |
| Firefox, Safari, iPhone | Records, calculator, library and files should work. AI models are not tested there |

## Where things are kept
Conversations, models and voices stay on the device. They are not in backups or cloud sync, so each device has its own. Files are forgotten when you close the app; only their names stay in the conversation. **Set-up → Delete all conversations** clears them, and so does **Log out and remove records from this device**.

Licences of the open-source parts: [web/public/ai/LICENSES.txt](web/public/ai/LICENSES.txt)
