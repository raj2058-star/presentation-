# GKS Money Manager 2027

One app for Android phones, Android tablets and the browser, kept in sync through the owner's private Firebase project.

- **Set up sync:** [SETUP.md](SETUP.md)
- **Install on Android:** `GKS-Money-Manager-2027.apk`
- **Assistant, online and offline:** [ASSISTANT.md](ASSISTANT.md)

| Path | What it is |
|---|---|
| `web/public/` | The whole app. The Android app and the website use the same files. `cloud.js` is generated. |
| `web/public/ui.js`, `app.css` | Menu, themes and the look of every page |
| `web/public/pay.js` | Every pay and 주휴수당 calculation, without screens or storage |
| `web/public/stats.js` | Every analytics calculation, without screens or storage |
| `web/public/pdf.js` | Writes the PDF report on the device |
| `web/public/assistant.js`, `assistant.css` | The Assistant page: conversations, voice, files, models |
| `web/public/online.js`, `live.js` | Online AI: calls to the owner's server, the tools a model may use, and the online voice |
| `functions/` | The AI server: checks who is asking, limits, usage, and one adapter for each AI company |
| `setup-ai.sh` | Installs that server and saves the keys |
| `web/public/rich.js`, `voice.js` | Formatted answers and charts; the moving picture of the voice conversation |
| `web/public/brain.js` | Understands questions and calculates the answers from the records. Checks every number an AI model writes |
| `web/public/library.js` | The offline finance library, with sources and dates |
| `web/public/docs.js` | Finds records in the text of receipts, slips and statements |
| `web/public/ai/` | File reader and, for browsers, the AI engine. `web/vendor.sh` fetches the open-source parts again |
| `web/src/` | Source of `cloud.js`: `cloud.js` (account and sync), `merge.js` (conflict rules) |
| `app/` | Kotlin Android app: a WebView plus Google sign-in and file saving |
| `app/src/main/kotlin/.../ai/`, `app/src/main/cpp/` | The assistant on Android: llama.cpp, voices, microphone, downloads |
| `firestore.rules` | Who may read and write what |

## Build and test
```bash
./gradlew assembleDebug testDebugUnitTest      # Android app
cd web && npm install && npm run build         # after changing web/src
npm test                                       # conflict, pay and analytics rules, job and history screens
npm run build:test && npm run build:v5 && npm run build:v6 && npm run build:v7 && npm run build:v8   # test pages, including older versions from the git history
npm run test:cloud                             # security rules, several devices, older versions beside newer ones
```
The Android build needs NDK 28.2.13676358 and CMake 3.22.1 or newer, and downloads llama.cpp and sherpa-onnx in fixed, checked versions.
The AI companies are replaced by stand-ins in the tests (`functions/test/standin.js`). They use the same message format but do not prove that a real key works.
`MODEL=/path/model.gguf node test/assistant.test.js` also runs a real AI model in the browser test.
`test:cloud` needs Java 21 and Playwright. `assembleEmulatorTest` builds a separate test app that talks to the emulators.
To make updates that install over the existing app, put `release.jks` and `password.txt` in `signing/`. Never commit them.

## Database
Everything is under `users/{uid}`, and only the account named in `app/owner` can use it.

| Collection | One document per |
|---|---|
| `income`, `budgets` | month (`2027-03`), and in `income` also one per payment received (`r-…`) |
| `transactions`, `savingsContributions`, `remittances`, `reimbursements`, `ownTransfers` | record |
| `savingsGoals`, `bankAccounts`, `expenseCategories`, `settings` | goal, bank, category, group of settings |
| `employment`, `wageHistory` | workplace, wage and contract terms by start date |
| `workSchedules`, `workLogs` | week, working day |
| `payrollAdjustments`, `salaryPayments` | allowances and checks for a week or month, confirmed salary with its calculation |
| `annualReports` | year, calculated by the app, with weekly and monthly payroll |
| `backups`, `replacedVersions`, `migrations`, `devices` | full copy, edit that lost a conflict, completed move, device |

## How pay is calculated
- Daily pay is (shift − unpaid break) × the wage in force that day. A new wage has a start date, so earlier days never change.
- 주휴수당 is agreed weekly hours ÷ 5 × wage, for at most 40 hours. It needs an average of 15 agreed hours over four weeks and attendance on every agreed day. Extra hours never raise it.
- Agreed hours above 8 a day are left out of 주휴수당 unless the workplace has fewer than five employees.
- With five or more employees, 50% is added for hours beyond 8 a day, 40 a week or the agreed hours, and for 22:00 to 06:00. Pay for working on a holiday is not calculated; enter it as an allowance.
- Months use real dates. 주휴수당 and allowances count once, in the period that contains the Sunday of the week.
- A forecast is never income. A confirmed salary replaces the typed job income of the month it was paid in, and keeps its calculation.

## History and analytics
- Records can have any date. 2027 is the first year with a plan (income, budgets, goals). Earlier years hold records only, and later years start with an empty plan.
- Savings from before 2027 are not added to the current savings total, because "Saved before" already covers them.
- A record keeps its transaction date, the day it was entered (`created`), the day it was last changed (`edited`) and, if the date was edited, the first one (`firstDate`). Older records take the entry day from their id.
- Confirmed income is recorded income plus confirmed salaries. Typed plan amounts and expected salaries are shown apart and never added.
- Own transfers and savings are never income, expenses or remittances. K-Pass money back is a reimbursement, not income.
- Averages use only months that have records. Months without records are named as incomplete.
- Recipients are never combined unless "All recipients together" is chosen, and amounts in different currencies are never added.
- Bank totals are totals of records, not balances.
- Version 5 ignores records from other years and never deletes them, so devices can be updated one at a time.

## When income arrived
- Every payment keeps the exact date it arrived. `forMonth` is stored only when the payment was for another month, such as a late scholarship.
- It counts as income in the month it arrived. The table "When your income arrived" lists it under the month it was for.

## How sync works
- The copy on the device is what the screens use, so everything works offline. Whatever differs from the last cloud version seen is a waiting change.
- Each record keeps one id for life, so sending it twice cannot duplicate it.
- Each cloud write raises `rev` by one inside a transaction. The security rules reject a write that is not based on the latest version.
- If two devices change the same money record, the later edit wins and the other is kept in `replacedVersions`. Different budgets, goals or settings changed on two devices are combined.
- Deleting marks a record as deleted, so it can be restored. A record that is merely missing on a device is never deleted from the cloud.
