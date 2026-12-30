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
npx -y firebase-tools@14 deploy --project YOUR-PROJECT-ID
```

It ends with **Deploy complete!** and your web address, `https://YOUR-PROJECT-ID.web.app`.

## 3. Connect your devices
**Sign in yourself straight after publishing.** The first Google account to connect becomes the only one allowed.

1. **Phone first, if your records are there.** Update the app with the new APK. Do not uninstall the old one. Download a backup from Reports.
2. **Computer:** open your web address, go to **Settings**, and sign in with Google.
3. Under **Connect a phone or tablet**, copy the setup code and send it to yourself, for example in KakaoTalk or by email. The code only says where your cloud is. It gives no access without your Google sign-in.
4. **Phone:** open **Settings**, paste the code, sign in with the same account, and choose **Upload and verify** or **Combine and verify**.
5. **Tablet:** install the APK, then do the same.

## If something goes wrong
| Message | What to do |
|---|---|
| No Google account could be used | Check the package name and SHA-1 in step 1.5, then wait a few minutes. |
| The cloud refused access | Run the `deploy` line again, and use the account that connected first. |
| The wrong account connected first | In Firestore, delete the document `app/owner`, then sign in with the right account. |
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

`--only hosting` replaces the web page only. Versions 6 and 7 need no new security rules. When a later version does, its notes will say so.

If it asks you to log in, run `npx -y firebase-tools@14 login --no-localhost` first. If the folder is not there, use the folder you published from last time.

Update every device. A device on version 5 keeps working, but it does not show records from other years. Devices on version 6 and 7 work side by side.

Version 7 adds the [offline assistant](ASSISTANT.md). The APK is about 60 MB, because it contains the AI and voice engines and the file reader.
