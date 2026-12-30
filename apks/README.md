# Drop APKs Here

Upload any Android `.apk` file into this `apks/` folder (max 100 MB per file on GitHub).

As soon as you commit the APK:
1. GitHub Actions automatically reads your single popup template from `../gate-template.json`.
2. It injects the Join Channel + Welcome Key popup before that APK's real launcher activity.
3. Download the signed, installable `*-gated.apk` from the **Actions** tab.

To change the channel link, title, colors, or access keys for all future builds, just edit `../gate-template.json`.
