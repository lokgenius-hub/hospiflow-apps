# HospiFlow Apps

Standalone offline-first desktop apps for hospitality management.  
Built from the mycombo Next.js codebase, packaged as separate Electron installers per module.

**Download links:** https://gentechcs.in/download

---

## Products

| Product | Modules | File |
|---|---|---|
| Restaurant POS | pos, coins | HospiFlow-Restaurant-POS-Setup.exe |
| Hotel Manager | hotel, staff | HospiFlow-Hotel-Manager-Setup.exe |
| Staff & Inventory | staff | HospiFlow-Staff-Inventory-Setup.exe |
| Restaurant Starter | pos, coins, restaurant | HospiFlow-Restaurant-Starter-Setup.exe |
| Restaurant Pro | pos, coins, restaurant, staff | HospiFlow-Restaurant-Pro-Setup.exe |
| Hotel Plus | hotel, pos, coins, staff, events | HospiFlow-Hotel-Plus-Setup.exe |
| Full Suite | all modules | HospiFlow-Full-Suite-Setup.exe |

---

## How offline mode works

```
App opens → local HTTP server (port 7890) serves bundled Next.js files
POS takes order → saves to IndexedDB (Dexie)
Internet available → auto-syncs to Supabase
Internet down → queue locally, sync on reconnect
```

All modules that handle data use IndexedDB first.
Supabase sync happens silently in the background when online.

---

## Build a single product (on your Mac)

```bash
chmod +x build-product.sh
./build-product.sh restaurant-pos --win      # Windows .exe
./build-product.sh hotel-manager --mac       # macOS .dmg
./build-product.sh full-suite                # current platform
```

## Build all products

```bash
chmod +x build-all.sh
./build-all.sh --win     # all Windows .exe installers
./build-all.sh           # current platform
```

## Release on GitHub (auto-builds via Actions)

```bash
git tag v1.0.0
git push --tags
# GitHub Actions builds all .exe files and attaches to the release
```

---

## Project structure

```
hospiflow-apps/
  products.json          ← All products: id, name, features, exe filename
  build-product.sh       ← Build one product installer
  build-all.sh           ← Build all products
  electron/
    main.js              ← Electron wrapper (offline local server)
    package.json         ← electron-builder config
    admin-config.json    ← Per-product config (written by build script)
    resources/
      web/               ← GENERATED: Next.js build goes here
      icons/             ← icon.ico / icon.png
  .github/workflows/
    build-release.yml    ← GitHub Actions: tag push → build → release
```

---

## Customer setup (after download)

1. Customer downloads the relevant `.exe` from **gentechcs.in/download**
2. Double-click → Install (no Node.js or developer tools needed)
3. Open HospiFlow → go to **Site Config** → enter their Supabase URL + key
4. Start using immediately — works offline from minute one

---

## Prerequisites (developer machine only)

| Tool | Version |
|---|---|
| Node.js | 18+ |
| npm | 9+ |

The **mycombo** folder must be at `../mycombo` relative to this project.
