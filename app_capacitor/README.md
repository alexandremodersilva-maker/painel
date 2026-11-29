# TigerBot Android (Capacitor)

This is a native Android shell around the existing TigerBot website. The React
frontend remains hosted by Railway; this project does not copy, rebuild, or
change its screens.

The hosted website URL is centralized in `src/config.ts`. The app loads the
hosted website, so its first content load depends on the network and site
response. After changing the URL, generate and install a new APK for the app to
load the updated address. The Android WebView clears its cache at each launch so
a newly deployed website is fetched on the next app start.

The native launcher icon and splash use `resources/logo.png`; changing that
asset does not change the website's logo or typing indicator. The app uses
immersive fullscreen; Android system bars can be temporarily revealed with a
swipe. The Android back button follows WebView history and exits at the root.
Links with `target="_blank"` are handed to Android to open the matching app or
the user's default browser.

## Requirements

- Node.js 22.12 or newer
- JDK 21 (the Android Gradle wrapper does not run with JDK 25)
- Android SDK with Android platform 36 and Build Tools 36.0.0

## Generate the debug APK

```powershell
$env:JAVA_HOME = "C:\path\to\jdk-21"
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
npm install
npm run assets:android
npm run android:debug
```

The installable debug APK is written to
`android/app/build/outputs/apk/debug/app-debug.apk`.

## Payment notifications

While the app is open, it listens for this account's transaction updates and
shows local notifications for newly generated and confirmed sales. Background
push notifications require `android/app/google-services.json` from the Firebase
project and the `FIREBASE_SERVICE_ACCOUNT_JSON` secret on the server. The
Firebase JSON is intentionally excluded from source control. Android
notification permission must also be allowed for TigerBot.

The existing Expo project in `../app_mobile` is intentionally left unchanged.
