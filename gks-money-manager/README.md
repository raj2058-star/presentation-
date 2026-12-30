# GKS Money Manager 2027

One app for Android phones, Android tablets and the browser, kept in sync through the owner's private Firebase project.

- **Set up sync:** [SETUP.md](SETUP.md)
- **Install on Android:** `GKS-Money-Manager-2027.apk`

| Path | What it is |
|---|---|
| `web/public/` | The whole app. The Android app and the website use the same files. `cloud.js` is generated. |
| `web/src/` | Source of `cloud.js`: `cloud.js` (account and sync), `merge.js` (conflict rules) |
| `app/` | Kotlin Android app: a WebView plus Google sign-in and file saving |
| `firestore.rules` | Who may read and write what |

## Build and test
```bash
./gradlew assembleDebug testDebugUnitTest      # Android app
cd web && npm install && npm run build         # after changing web/src
npm test                                       # conflict rules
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
| `annualReports` | year, calculated by the app |
| `backups`, `replacedVersions`, `migrations`, `devices` | full copy, edit that lost a conflict, completed move, device |

## How sync works
- The copy on the device is what the screens use, so everything works offline. Whatever differs from the last cloud version seen is a waiting change.
- Each record keeps one id for life, so sending it twice cannot duplicate it.
- Each cloud write raises `rev` by one inside a transaction. The security rules reject a write that is not based on the latest version.
- If two devices change the same money record, the later edit wins and the other is kept in `replacedVersions`. Different budgets, goals or settings changed on two devices are combined.
- Deleting marks a record as deleted, so it can be restored. A record that is merely missing on a device is never deleted from the cloud.
