#!/bin/sh
# Rebuilds test/fixtures/java-tron.json and gotron-sdk.json with the code of those projects.
# Needs JDK 17+ and Go 1.25+ on the PATH. Not needed to use or test the library.
set -eu
cd "$(dirname "$0")"
COMMIT=$(sed -n "s/.*JAVA_TRON_COMMIT = '\(.*\)'.*/\1/p" ../scripts/java-tron.mjs)
rm -rf work && mkdir work

curl -fsS "https://raw.githubusercontent.com/tronprotocol/java-tron/$COMMIT/chainbase/src/main/java/org/tron/common/utils/WalletUtil.java" -o work/WalletUtil.java
{
  sed '/INSERT THE METHOD HERE/,$d' JavaTronCheck.java
  sed -n '/public static boolean checkPermissionOperations/,/^  }/p' work/WalletUtil.java
  sed '1,/INSERT THE METHOD HERE/d' JavaTronCheck.java
} > work/JavaTronCheck.java
java work/JavaTronCheck.java "$COMMIT" > ../test/fixtures/java-tron.json

mkdir work/go && cp gotron.go work/go/main.go
cd work/go && go mod init oracle && go get github.com/fbsobreira/gotron-sdk/pkg/client@v0.27.1 && go run . > ../../../test/fixtures/gotron-sdk.json
