name: APK yig'ish

on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    env:
      HAS_KEYSTORE: ${{ secrets.ANDROID_KEYSTORE_BASE64 != '' }}
    defaults:
      run:
        working-directory: app
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - uses: subosito/flutter-action@v2
        with:
          channel: stable
          flutter-version: '3.35.x'
          cache: true

      - name: Android platformasini yaratish
        run: |
          flutter create --platforms=android --org uz.arxeologiya --project-name arxeologiya_tarixshunosligi .
          python3 tool/patch_android.py

      - name: Paketlar
        run: flutter pub get

      - name: Ilova belgisi (ikonka)
        run: dart run flutter_launcher_icons

      - name: Kod tahlili
        run: flutter analyze --no-fatal-infos --no-fatal-warnings

      - name: Testlar
        run: flutter test

      - name: Release imzo kaliti (ixtiyoriy)
        if: env.HAS_KEYSTORE == 'true'
        env:
          KS: ${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          KS_PASS: ${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          KEY_ALIAS: ${{ secrets.ANDROID_KEY_ALIAS }}
          KEY_PASS: ${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          echo "$KS" | base64 -d > android/app/release.jks
          printf "storeFile=release.jks\nstorePassword=%s\nkeyAlias=%s\nkeyPassword=%s\n" "$KS_PASS" "$KEY_ALIAS" "$KEY_PASS" > android/key.properties

      - name: APK
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SUPABASE_ANON_KEY: ${{ secrets.SUPABASE_ANON_KEY }}
          CONTACT_EMAIL: ${{ secrets.CONTACT_EMAIL }}
        run: |
          flutter build apk --release \
            --dart-define=SUPABASE_URL="$SUPABASE_URL" \
            --dart-define=SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY" \
            --dart-define=CONTACT_EMAIL="$CONTACT_EMAIL"
          cp build/app/outputs/flutter-apk/app-release.apk ../arxeologiya-tarixshunosligi.apk

      - uses: actions/upload-artifact@v4
        with:
          name: arxeologiya-tarixshunosligi-apk
          path: arxeologiya-tarixshunosligi.apk
