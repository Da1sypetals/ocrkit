#!/bin/bash
# 准备一个专门给 OcrKit 用的签名身份，并把它的名字打印出来。
#
# 为什么不用登录钥匙串里那张 Apple Development 证书：codesign 访问它的私钥会
# 要一次钥匙串密码，等于每次安装都要人点一下。这里另建一个独立钥匙串，密码由
# 本脚本生成并保存，install.sh 每次自己解锁，全程不问人。
#
# 为什么需要固定证书：系统按签名指纹记录权限授权。adhoc 签名每次构建都变，
# 授权随之失效；固定证书之后授权认这张证书，重新构建不用再授权。
set -euo pipefail

KEYCHAIN="$HOME/Library/Application Support/OcrKit/signing/ocrkit-signing.keychain-db"
PASSWORD_FILE="$HOME/Library/Application Support/OcrKit/signing/password"
IDENTITY="OcrKit Signing"

mkdir -p "$(dirname "$KEYCHAIN")"

if [ ! -f "$PASSWORD_FILE" ]; then
	# 32 位随机的钥匙串密码，只给本脚本用。
	openssl rand -hex 16 >"$PASSWORD_FILE"
	chmod 600 "$PASSWORD_FILE"
fi
PASSWORD="$(cat "$PASSWORD_FILE")"

if [ ! -f "$KEYCHAIN" ]; then
	security create-keychain -p "$PASSWORD" "$KEYCHAIN"
	security set-keychain-settings "$KEYCHAIN"
	security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"

	WORK="$(mktemp -d "$(dirname "$KEYCHAIN")/work.XXXXXX")"
	trap 'rm -rf "$WORK"' EXIT

	# macOS 自带 LibreSSL，不认识 -addext，扩展写在配置文件里。
	cat >"$WORK/openssl.cnf" <<CONF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $IDENTITY
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CONF

	openssl req -x509 -newkey rsa:2048 -sha256 -days 3650 -nodes \
		-keyout "$WORK/key.pem" -out "$WORK/cert.pem" \
		-config "$WORK/openssl.cnf"

	openssl pkcs12 -export -legacy \
		-inkey "$WORK/key.pem" -in "$WORK/cert.pem" \
		-out "$WORK/identity.p12" -passout "pass:$PASSWORD" 2>/dev/null ||
		openssl pkcs12 -export \
			-inkey "$WORK/key.pem" -in "$WORK/cert.pem" \
			-out "$WORK/identity.p12" -passout "pass:$PASSWORD"

	# import 成功时会在标准输出打印 imported，输出留给最后的身份名，重定向丢弃。
	security import "$WORK/identity.p12" -k "$KEYCHAIN" -P "$PASSWORD" \
		-T /usr/bin/codesign -T /usr/bin/security >/dev/null
	# 让 codesign 访问私钥时不再询问。
	security set-key-partition-list -S apple-tool:,apple:,codesign: -s \
		-k "$PASSWORD" "$KEYCHAIN" >/dev/null

	# 把新钥匙串放进搜索列表，codesign 才看得到这张证书。
	# 已有条目逐条读取并保留含空格的完整路径，整体替换搜索列表。
	EXISTING=()
	while IFS= read -r line; do
		EXISTING+=("${line//\"/}")
	done < <(security list-keychains -d user)
	security list-keychains -d user -s "$KEYCHAIN" "${EXISTING[@]}"
fi

security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"
echo "$IDENTITY"
