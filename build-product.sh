#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# BUILD ONE HOSPIFLOW PRODUCT INSTALLER
#
# Usage:
#   ./build-product.sh <product-id> [--win | --mac | --linux]
#
# Examples:
#   ./build-product.sh restaurant-pos --win
#   ./build-product.sh hotel-plus --mac
#   ./build-product.sh full-suite
#
# Product IDs (see products.json):
#   restaurant-pos  hotel-manager  staff-inventory
#   restaurant-starter  restaurant-pro  hotel-plus  full-suite
# ─────────────────────────────────────────────────────────────────────────────

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MYSHARDA_DIR="$(cd "$SCRIPT_DIR/../mycombo" && pwd)"
ELECTRON_DIR="$SCRIPT_DIR/electron"
PRODUCTS_JSON="$SCRIPT_DIR/products.json"

PRODUCT_ID="${1:-}"
PLATFORM="${2:---}"   # --win | --mac | --linux | -- (current)

if [ -z "$PRODUCT_ID" ]; then
  echo "ERROR: Please provide a product ID"
  echo "Usage: ./build-product.sh <product-id> [--win|--mac|--linux]"
  echo ""
  echo "Available products:"
  node -e "JSON.parse(require('fs').readFileSync('$PRODUCTS_JSON','utf8')).forEach(p => console.log('  ' + p.id + '  —  ' + p.name))"
  exit 1
fi

# ── Read product config from products.json ────────────────────
PRODUCT=$(node -e "
  const products = JSON.parse(require('fs').readFileSync('$PRODUCTS_JSON','utf8'))
  const p = products.find(p => p.id === '$PRODUCT_ID')
  if (!p) { console.error('ERROR: Product \"$PRODUCT_ID\" not found in products.json'); process.exit(1) }
  console.log(JSON.stringify(p))
")

FEATURES=$(echo "$PRODUCT" | node -e "process.stdin.resume();let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).features))")
PRODUCT_NAME=$(echo "$PRODUCT" | node -e "process.stdin.resume();let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).name))")
EXE_NAME=$(echo "$PRODUCT" | node -e "process.stdin.resume();let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).exe))")

echo "======================================================"
echo "  HospiFlow Apps — Building: $PRODUCT_NAME"
echo "  Features: $FEATURES"
echo "======================================================"
echo ""

WEB_OUT="$ELECTRON_DIR/resources/web"

# ── Step 1: Stamp version.json into mycombo/public/ ─────────
echo "▶ Step 1/4  Stamping version.json..."
VERSION=$(node -e "const p=require('$MYSHARDA_DIR/package.json');console.log(p.version||'1.0.0')" 2>/dev/null || echo "1.0.0")
BUILD_DATE=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
mkdir -p "$MYSHARDA_DIR/public"
echo "{\"version\":\"$VERSION\",\"buildDate\":\"$BUILD_DATE\",\"product\":\"$PRODUCT_ID\"}" > "$MYSHARDA_DIR/public/version.json"
echo "✓ version.json → v$VERSION  product=$PRODUCT_ID"
echo ""

# ── Step 2: Build Next.js with product feature flags ──────────
echo "▶ Step 2/4  Building Next.js with features: $FEATURES"
cd "$MYSHARDA_DIR"

# Write a temporary .env.local for this build
# Preserve existing .env.local values, only override FEATURES + product name
EXISTING_ENV=""
if [ -f ".env.local" ]; then
  # Copy all lines EXCEPT NEXT_PUBLIC_FEATURES and NEXT_PUBLIC_HOTEL_NAME
  EXISTING_ENV=$(grep -v '^NEXT_PUBLIC_FEATURES=' .env.local | grep -v '^NEXT_PUBLIC_HOTEL_NAME=' || true)
fi

cat > .env.hospiflow-build << EOF
$EXISTING_ENV
NEXT_PUBLIC_FEATURES=$FEATURES
NEXT_PUBLIC_HOTEL_NAME=HospiFlow ${PRODUCT_NAME}
EOF

# Use the build env file temporarily
cp .env.local .env.local.backup 2>/dev/null || true
cp .env.hospiflow-build .env.local

npm run build

# Restore original .env.local
cp .env.local.backup .env.local 2>/dev/null || rm -f .env.local
rm -f .env.hospiflow-build

echo "✓ Build complete — output: $MYSHARDA_DIR/out"
echo ""

# ── Step 3: Copy build into electron/resources/web ───────────
echo "▶ Step 3/4  Copying built files..."
rm -rf "$WEB_OUT"
mkdir -p "$WEB_OUT"
cp -r "$MYSHARDA_DIR/out/." "$WEB_OUT/"
echo "✓ Copied $(find "$WEB_OUT" -type f | wc -l | tr -d ' ') files"
echo ""

# ── Step 4: Write product config + package electron app ───────
echo "▶ Step 4/4  Packaging installer..."
cd "$ELECTRON_DIR"

# Read Supabase credentials from mycombo .env.local (they are shared across all products)
SUPABASE_URL=$(grep '^NEXT_PUBLIC_SUPABASE_URL=' "$MYSHARDA_DIR/.env.local" 2>/dev/null | cut -d'=' -f2- | tr -d '"' || echo "")
SUPABASE_ANON_KEY=$(grep '^NEXT_PUBLIC_SUPABASE_ANON_KEY=' "$MYSHARDA_DIR/.env.local" 2>/dev/null | cut -d'=' -f2- | tr -d '"' || echo "")

# Write admin-config.json for this product (tenantId is blank — set per-customer after install)
cat > admin-config.json << CFGEOF
{
  "siteName":       "HospiFlow $PRODUCT_NAME",
  "productId":      "$PRODUCT_ID",
  "features":       "$FEATURES",
  "downloadUrl":    "https://gentechcs.in/download",
  "themeColor":     "#0066CC",
  "supabaseUrl":    "$SUPABASE_URL",
  "supabaseAnonKey": "$SUPABASE_ANON_KEY",
  "tenantId":       ""
}
CFGEOF

npm install --quiet

# Override the productName in package.json for this build
node -e "
  const fs = require('fs')
  const pkg = JSON.parse(fs.readFileSync('package.json','utf8'))
  pkg.build.productName = 'HospiFlow $PRODUCT_NAME'
  pkg.build.win.artifactName = '$EXE_NAME'.replace(/-Setup\.exe$','') + '-Setup-\${version}.\${ext}'
  fs.writeFileSync('package.json.build', JSON.stringify(pkg, null, 2))
"
cp package.json package.json.orig
cp package.json.build package.json

if [ "$PLATFORM" = "--win" ]; then
  npm run dist:win
elif [ "$PLATFORM" = "--mac" ]; then
  npm run dist:mac
elif [ "$PLATFORM" = "--linux" ]; then
  npm run dist:linux
else
  npm run dist
fi

# Restore original package.json
cp package.json.orig package.json
rm -f package.json.build package.json.orig

echo ""
echo "======================================================"
echo "✅ DONE!  Installer: electron/dist/"
echo "   Upload to GitHub Releases as:  $EXE_NAME"
echo "======================================================"
ls -lh "$ELECTRON_DIR/dist/" 2>/dev/null || true
