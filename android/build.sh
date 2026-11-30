#!/bin/bash
# 一念 · Android APK 手工构建（不用 Gradle/AGP，只依赖 JDK + build-tools + platform）
# 注意：必须放在纯 ASCII 路径下构建——aapt2 打不开含中文的目录。
set -e

ROOT="C:/Users/Public/yinian-android"
JDK="$ROOT/jdk/jdk-17.0.21.1+2"
BT="$ROOT/sdk/build-tools/android-14"
ANDROID_JAR="$ROOT/sdk/platforms/android-34/android.jar"
APP="$ROOT/app"
OUT="$ROOT/out"

export JAVA_HOME="$JDK"
export PATH="/c/Users/Public/yinian-android/jdk/jdk-17.0.21.1+2/bin:$PATH"
JAVAC="$JDK/bin/javac.exe"
KEYTOOL="$JDK/bin/keytool.exe"

echo "==> 清理工作目录"
rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/gen" "$OUT/dex"

echo "==> 1/7 编译资源 (aapt2 compile)"
"$BT/aapt2.exe" compile --dir "$APP/res" -o "$OUT/res.zip"

echo "==> 2/7 链接资源 + 生成 R.java (aapt2 link)"
"$BT/aapt2.exe" link \
  -o "$OUT/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APP/AndroidManifest.xml" \
  --java "$OUT/gen" \
  --min-sdk-version 23 \
  --target-sdk-version 34 \
  --version-code 1 \
  --version-name 1.0.0 \
  "$OUT/res.zip"

echo "==> 3/7 编译 Java (javac)"
find "$APP/src" -name "*.java" > "$OUT/sources.txt"
find "$OUT/gen" -name "*.java" >> "$OUT/sources.txt"
"$JAVAC" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$ANDROID_JAR" \
  -d "$OUT/classes" @"$OUT/sources.txt"

echo "==> 4/7 转 dex (d8)"
find "$OUT/classes" -name "*.class" > "$OUT/classes.txt"
"$BT/d8.bat" --lib "$ANDROID_JAR" --min-api 23 --output "$OUT/dex" @"$OUT/classes.txt"

echo "==> 5/7 把 classes.dex 打进 APK"
py -c "import zipfile;z=zipfile.ZipFile(r'$OUT/base.apk','a');z.write(r'$OUT/dex/classes.dex','classes.dex');z.close()"

echo "==> 6/7 对齐 (zipalign)"
"$BT/zipalign.exe" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

echo "==> 7/7 签名 (apksigner)"
# 签名密码从环境变量读取，不写进仓库（仓库是公开的）
if [ -z "$KEYSTORE_PASS" ]; then
  echo "ERROR: 请先设置签名密码： export KEYSTORE_PASS=<你的密码>" >&2
  exit 1
fi

if [ ! -f "$ROOT/yinian.keystore" ]; then
  "$KEYTOOL" -genkeypair \
    -keystore "$ROOT/yinian.keystore" \
    -storepass "$KEYSTORE_PASS" -keypass "$KEYSTORE_PASS" \
    -alias "${KEYSTORE_ALIAS:-yinian}" \
    -dname "CN=Yinian, OU=WHU, O=Yinian, L=Wuhan, ST=Hubei, C=CN" \
    -keyalg RSA -keysize 2048 -validity 10950
fi

"$BT/apksigner.bat" sign \
  --ks "$ROOT/yinian.keystore" \
  --ks-pass "pass:$KEYSTORE_PASS" --key-pass "pass:$KEYSTORE_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$ROOT/yinian.apk" "$OUT/aligned.apk"

echo "==> 校验签名"
"$BT/apksigner.bat" verify --print-certs "$ROOT/yinian.apk" | head -6

echo "==> 完成"
ls -la "$ROOT/yinian.apk"
