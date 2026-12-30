# Rules for every update

The app is live. The owner's phone, tablet and web app are connected to their Firebase project and hold real financial records. An update adds features. It must never make them reconnect, sign in again, or lose or re-upload data.

## Never change without the owner's explicit yes
- The Firebase project, its sign-in settings, registered apps, web address, or the `app/owner` document.
- Setup code format, and the browser storage names `gks-money-2027`, `gks-firebase`, `gks-cloud-user`, `gks-cloud-{uid}`, `gks-money-2027-before-cloud`.
- `users/{uid}/...` paths, existing collection names, record ids and field meanings.
- Android package `kr.gks.moneymanager`, the page address `file:///android_asset/index.html`, and the signing key. A different key blocks updating and breaks Google sign-in. If `signing/` is missing, ask the owner for their copy of the key. Never create a new one.

## Allowed
- New features, new optional fields and new collections. Old records must load unchanged.
- Security rules may only be extended for new collections. Existing access stays as strict as it is. Say when the owner must publish them.

## Before delivering
- Raise `versionCode`. Run `npm test` and `npm run test:cloud` in `web/`.
- Install the new APK over the previous version and check that data, sign-in and sync still work without reconnecting.
- Confirm the APK's signing certificate SHA-256 is `3b75b513f32697daa275e9c0ca605b8e13dd88b8001684b62591d39b469a21a4`.
