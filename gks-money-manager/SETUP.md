# Set up cloud sync

About 20 minutes, once. It uses Firebase's free Spark plan, and no payment card is needed.
Do it on a computer, signed in to the **Google account you will use in the app**.

## 1. Create the project
1. Open <https://console.firebase.google.com> and choose **Create a project**. Pick any name. Google Analytics is not needed.
2. **Build > Authentication > Get started > Sign-in method > Google**. Turn it on, choose your support email, and save.
3. **Build > Firestore Database > Create database**. Choose the location **asia-northeast3 (Seoul)** and **production mode**.
4. **Project settings** (gear icon) **> General > Your apps > Web** (`</>`). Enter any nickname, tick **Also set up Firebase Hosting**, and choose **Register app**. Skip the remaining steps on that screen.
5. In the same place, choose **Add app > Android**:
   - Package name: `kr.gks.moneymanager`
   - SHA-1: `39:C2:C4:21:B4:1D:F2:3B:7C:1A:14:F2:7E:8E:AF:49:7D:5F:CD:F8`
   - Choose **Register app** and skip the rest. You do not need the `google-services.json` file.

## 2. Publish the web app and the security rules
This works in your browser, with nothing to install.

1. Open <https://shell.cloud.google.com>.
2. Paste these lines. Replace `YOUR-PROJECT-ID` with the project ID shown in Project settings.

```bash
git clone --depth 1 -b claude/wizardly-fermat-jdjh6h https://github.com/raj2058-star/presentation-.git gks
cd gks/gks-money-manager
npx -y firebase-tools@14 login --no-localhost
npx -y firebase-tools@14 deploy --only firestore,hosting --project YOUR-PROJECT-ID
```

It ends with **Deploy complete!** and your web address, `https://YOUR-PROJECT-ID.web.app`.

## 3. Connect your devices
**Sign in yourself straight after publishing.** The first Google account to connect becomes the only one allowed.

1. **Phone first, if your records are there.** Update the app with the new APK. Do not uninstall the old one. Download a backup from Reports.
2. **Computer:** open your web address, go to **Settings**, and sign in with Google.
3. Under **Connect a phone or tablet**, copy the setup code and send it to yourself, for example in KakaoTalk or by email. The code only says where your cloud is. It gives no access without your Google sign-in.
4. **Phone:** open **Settings**, paste the code, sign in with the same account, and choose **Upload and verify** or **Combine and verify**.
5. **Tablet:** install the APK, then do the same.

## 4. Online AI (optional)
The app works without this step. Online AI needs a small server in your own Firebase project, because a key inside an app or web page can be copied by others. Your sign-in, records and web address do not change.

**What it costs.** Three separate things:
- **Firebase Blaze plan.** Google asks for a payment card. The server's monthly no-cost amount (2 million calls) is far more than one person uses. A small charge for storing the server program is possible. Set a budget alert.
- **The AI company.** Billed by use, apart from any subscription. Google AI Pro, ChatGPT Plus and Claude Pro do **not** pay for API use. Gemini has a free tier for some models; there Google may use what you send to improve its products, and people may read it.
- **The app's own limit.** It starts at $5 a month and 200 requests a day. Change it under **Settings → AI providers**.

**Steps**
1. Open <https://console.firebase.google.com>, your project, **Upgrade**, and choose **Blaze**. Set a budget alert, for example $5.
2. Create a key at one company. You can add others later.
   - Gemini: <https://aistudio.google.com/apikey>. To stay on the free tier, create the key in a **new project without billing**, not in your Firebase project. A key in a project with billing is a paid key.
   - Claude: <https://platform.claude.com>, API keys. Credit must be bought first.
   - OpenAI: <https://platform.openai.com/api-keys>. Credit must be bought first.
3. Open <https://shell.cloud.google.com> with the account that owns the project and paste, with your own project ID:

```bash
cd ~/gks && git pull && cd gks-money-manager
bash setup-ai.sh YOUR-PROJECT-ID
```

4. It asks for each key. Paste it (nothing is shown) and press Enter. Press Enter alone for a company you do not use. **Never paste a key into a chat or into the app.**
5. In the app: **Settings → AI providers → Check connections**. “Connected” appears only after the company has accepted your key. If your Gemini key has no billing, tick **My Gemini key has no billing**.

To change or switch off a key, run `setup-ai.sh` again. Also set a spending limit in the account of the AI company.

| Where | Names |
|---|---|
| Google Secret Manager | `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`. The value `none` means not used. |
| Server | Cloud Function `gks`, region `asia-northeast1` (Tokyo), Node.js 22 |
| Usage counts | `users/{uid}/aiUsage/{month}` in your Firestore. No questions or answers. |

## If something goes wrong
| Message | What to do |
|---|---|
| No Google account could be used | Check the package name and SHA-1 in step 1.5, then wait a few minutes. |
| The cloud refused access | Run the `deploy` line again, and use the account that connected first. |
| The wrong account connected first | In Firestore, delete the document `app/owner`, then sign in with the right account. |
| Online AI: “Your AI server could not be reached” | Do section 4, or run `setup-ai.sh` again and read its last lines. |
| Online AI: “Not connected” | The company refused the key. Create a new one and run `setup-ai.sh` again. |
| Installing the server fails with a permission message | Wait five minutes after changing to Blaze and run it again. |
| The free daily limit was reached | Nothing is lost. Waiting changes are sent the next day. |

## Update to a newer version
Your Firebase project, link and sign-in stay the same. You do not connect anything again.

1. In the app, open **Settings** and make a cloud backup.
2. **Phone and tablet:** install the new APK over the old app. Do not uninstall the old one.
3. **Web app:** open <https://shell.cloud.google.com> with the account that owns the project and paste these lines, with your own project ID:

```bash
cd ~/gks && git pull && cd gks-money-manager
npx -y firebase-tools@14 deploy --only hosting --project YOUR-PROJECT-ID
```

4. After **Deploy complete!**, reload the web app twice.

`--only hosting` replaces the web page only. Versions 6 to 9 need no new security rules. When a later version does, its notes will say so.

If it asks you to log in, run `npx -y firebase-tools@14 login --no-localhost` first. If the folder is not there, use the folder you published from last time.

Update every device. A device on version 5 keeps working, but it does not show records from other years. Devices on version 6 and 7 work side by side.

Version 9 adds online AI. Updating does not switch it on: see section 4.

Version 7 adds the [offline assistant](ASSISTANT.md). The APK is about 60 MB, because it contains the AI and voice engines and the file reader.
