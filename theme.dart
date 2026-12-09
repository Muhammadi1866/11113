"""`flutter create` yaratgan android/ papkasini loyiha talablariga moslaydi."""
import pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent / "android" / "app"
man = root / "src" / "main" / "AndroidManifest.xml"
s = man.read_text(encoding="utf-8")
if "android.permission.INTERNET" not in s:
    s = s.replace("<application", '<uses-permission android:name="android.permission.INTERNET"/>\n    <application', 1)
s = re.sub(r'android:label="[^"]*"', 'android:label="Arxeologiya tarixshunosligi"', s, count=1)
if "<queries>" in s and "mailto" not in s:
    s = s.replace("<queries>", '<queries>\n        <intent>\n            <action android:name="android.intent.action.SENDTO"/>\n            <data android:scheme="mailto"/>\n        </intent>', 1)
man.write_text(s, encoding="utf-8")

# Release imzo: GitHub Secrets berilgan bo'lsa key.properties ishlatiladi, aks holda debug kalit
for name in ("build.gradle.kts", "build.gradle"):
    g = root / name
    if not g.exists():
        continue
    t = g.read_text(encoding="utf-8")
    if "key.properties" in t:
        break
    if name.endswith(".kts"):
        t = "import java.util.Properties\nimport java.io.FileInputStream\n\n" + t
        t = t.replace("android {", 'val keystoreProperties = Properties()\nval keystorePropertiesFile = rootProject.file("key.properties")\nif (keystorePropertiesFile.exists()) { keystoreProperties.load(FileInputStream(keystorePropertiesFile)) }\n\nandroid {', 1)
        t = t.replace("    buildTypes {", '''    signingConfigs {
        create("release") {
            if (keystorePropertiesFile.exists()) {
                keyAlias = keystoreProperties["keyAlias"] as String
                keyPassword = keystoreProperties["keyPassword"] as String
                storeFile = file(keystoreProperties["storeFile"] as String)
                storePassword = keystoreProperties["storePassword"] as String
            }
        }
    }

    buildTypes {''', 1)
        t = t.replace('signingConfig = signingConfigs.getByName("debug")',
                      'signingConfig = if (keystorePropertiesFile.exists()) signingConfigs.getByName("release") else signingConfigs.getByName("debug")')
    g.write_text(t, encoding="utf-8")
    break
print("android patch: ok")
