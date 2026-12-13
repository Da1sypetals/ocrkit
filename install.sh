#!/usr/bin/env bash
# 构建 OcrKit.app，安装到 /Applications，然后启动。
# 运行形式固定为 ./install.sh，不接受参数。
set -euo pipefail

APP="OcrKit"
ROOT="$(cd "$(dirname "$0")" && pwd)"
BUNDLE="$ROOT/.nsh/out/$APP.app"
DEST="/Applications/$APP.app"
CHECKPOINTS_SRC="$ROOT/Checkpoints"
CHECKPOINTS_DEST="$HOME/Library/Application Support/OcrKit/Checkpoints"

cd "$ROOT"

echo "步骤 1/7：构建 macOS 应用包"
nsh package --target macos --icon "$ROOT/assets/icon.png"

if [ ! -d "$BUNDLE" ]; then
	echo "没有找到构建产物 $BUNDLE" >&2
	exit 1
fi

echo "步骤 2/7：停止正在运行的旧实例"
# 先把正在运行的实例停掉，否则覆盖安装会留下半个旧的进程。
pkill -f "$DEST" 2>/dev/null || true

echo "步骤 3/7：安装应用包到 $DEST"
# 只在明确的 .app 目录上做 rm -rf。
case "$DEST" in
	*/"$APP.app") ;;
	*)
		echo "拒绝安装到 $DEST" >&2
		exit 1
		;;
esac

rm -rf "$DEST"
cp -R "$BUNDLE" "$DEST"

echo "步骤 4/7：同步模型检查点到 $CHECKPOINTS_DEST"
mkdir -p "$CHECKPOINTS_DEST"
rsync -a "$CHECKPOINTS_SRC/" "$CHECKPOINTS_DEST/"

echo "步骤 5/7：刷新 LaunchServices 注册与图标缓存"
# 刷新 LaunchServices 与图标缓存，Finder 与 Dock 才会立刻用上新图标。
LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
touch "$DEST"
"$LSREGISTER" -u "$DEST" 2>/dev/null || true
"$LSREGISTER" -f "$DEST"
killall iconservicesagent 2>/dev/null || true

echo "步骤 6/7：使用固定签名身份签名"
# 用固定的签名身份。adhoc 签名每次构建都会变，系统按签名指纹记的授权随之失效，
# 每装一次就要重新勾选；固定证书之后授权认这张证书，重新构建不用再授权。
# 这张证书与它的钥匙串由 scripts/signing.sh 准备，密码由脚本自己保存。
SIGN_ID="$(bash "$ROOT/scripts/signing.sh")"
KEYCHAIN="$HOME/Library/Application Support/OcrKit/signing/ocrkit-signing.keychain-db"
codesign --force --deep --timestamp=none --keychain "$KEYCHAIN" --sign "$SIGN_ID" "$DEST"

echo "步骤 7/7：启动已安装的应用"
echo "已安装到 $DEST"
open "$DEST"
