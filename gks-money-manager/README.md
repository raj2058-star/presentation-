# GKS Money Manager 2027

One app for Android phones, Android tablets and the browser, kept in sync through the owner's private Firebase project.

- **Set up sync:** [SETUP.md](SETUP.md)
- **Install on Android:** `GKS-Money-Manager-2027.apk`

| Path | What it is |
|---|---|
| `web/public/` | The whole app. The Android app and the website use the same files. `cloud.js` is generated. |
| `web/public/pay.js` | Every pay and 주휴수당 calculation, without screens or storage |
| `web/src/` | Source of `cloud.js`: `cloud.js` (account and sync), `merge.js` (conflict rules) |
| `app/` | Kotlin Android app: a WebView plus Google sign-in and file saving |
| `firestore.rules` | Who may read and write what |

## Build and test
```bash
./gradlew assembleDebug testDebugUnitTest      # Android app
cd web && npm install && npm run build         # after changing web/src
npm test                                       # conflict rules, pay rules, job screens
npm run build:test && npm run test:cloud       # security rules and several devices, on Firebase emulators
```
`test:cloud` needs Java 21 and Playwright. `assembleEmulatorTest` builds a separate test app that talks to the emulators.
To make updates that install over the existing app, put `release.jks` and `password.txt` in `signing/`. Never commit them.

## Database
Everything is under `users/{uid}`, and only the account named in `app/owner` can use it.

| Collection | One document per |
|---|---|
| `income`, `budgets` | month |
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

## How sync works
- The copy on the device is what the screens use, so everything works offline. Whatever differs from the last cloud version seen is a waiting change.
- Each record keeps one id for life, so sending it twice cannot duplicate it.
- Each cloud write raises `rev` by one inside a transaction. The security rules reject a write that is not based on the latest version.
- If two devices change the same money record, the later edit wins and the other is kept in `replacedVersions`. Different budgets, goals or settings changed on two devices are combined.
- Deleting marks a record as deleted, so it can be restored. A record that is merely missing on a device is never deleted from the cloud.
