#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# BUILD ALL HOSPIFLOW PRODUCT INSTALLERS
#
# Runs build-product.sh for every product in products.json
#
# Usage:
#   ./build-all.sh            # all products, current platform
#   ./build-all.sh --win      # all products, Windows .exe
# ─────────────────────────────────────────────────────────────────────────────

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PLATFORM="${1:---}"

chmod +x "$SCRIPT_DIR/build-product.sh"

PRODUCTS=$(node -e "JSON.parse(require('fs').readFileSync('$SCRIPT_DIR/products.json','utf8')).forEach(p => console.log(p.id))")

TOTAL=$(echo "$PRODUCTS" | wc -l | tr -d ' ')
CURRENT=0

echo "======================================================"
echo "  HospiFlow Apps — Building ALL $TOTAL products"
echo "======================================================"
echo ""

for id in $PRODUCTS; do
  CURRENT=$((CURRENT + 1))
  echo ""
  echo "──────────────────────────────────────────────────────"
  echo "  [$CURRENT/$TOTAL] Building: $id"
  echo "──────────────────────────────────────────────────────"
  "$SCRIPT_DIR/build-product.sh" "$id" "$PLATFORM"
done

echo ""
echo "======================================================"
echo "✅ ALL $TOTAL products built!  Check electron/dist/"
echo "======================================================"
ls -lh "$SCRIPT_DIR/electron/dist/" 2>/dev/null || true
