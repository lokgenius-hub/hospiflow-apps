/**
 * HOSPIFLOW APPS — Electron Main Process
 *
 * Offline-first desktop app wrapper for HospiFlow modules.
 * Bundles Next.js static build, serves locally on port 7890.
 * POS / KOT / Staff / Inventory work without internet.
 * Auto-syncs to Supabase when internet returns.
 *
 * Config: admin-config.json (injected per-product by build-product.sh)
 * License: Supabase RPC check_license(tenant_id) — checked on startup
 */

const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron')
const fs    = require('fs')
const path  = require('path')
const http  = require('http')
const https = require('https')
const url   = require('url')

// ── Per-product config ────────────────────────────────────────
const CONFIG_PATH = app.isPackaged
  ? path.join(process.resourcesPath, 'admin-config.json')
  : path.join(__dirname, 'admin-config.json')

let CONFIG = {
  siteName:    'HospiFlow',
  productId:   'full-suite',
  features:    '',
  downloadUrl: 'https://github.com/gentechcs/hospiflow-apps/releases/latest',
  themeColor:  '#0066CC',
}
try {
  CONFIG = { ...CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) }
} catch { /* use defaults */ }

const SITE_NAME = CONFIG.siteName
const IS_DEV    = process.argv.includes('--dev') || !app.isPackaged

// ── Local file server ─────────────────────────────────────────
const PORT     = 7890
const WEB_ROOT = app.isPackaged
  ? path.join(process.resourcesPath, 'web')
  : path.join(__dirname, 'resources', 'web')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript',
  '.css':  'text/css',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2':'font/woff2',
  '.ttf':  'font/ttf',
}

function startServer() {
  const server = http.createServer((req, res) => {
    const parsed  = url.parse(req.url).pathname
    const decoded = decodeURIComponent(parsed)
    const candidates = [
      path.join(WEB_ROOT, decoded),
      path.join(WEB_ROOT, decoded + '.html'),
      path.join(WEB_ROOT, decoded, 'index.html'),
      path.join(WEB_ROOT, '404.html'),
    ]
    for (const fp of candidates) {
      if (fp.startsWith(WEB_ROOT) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        const ext = path.extname(fp).toLowerCase()
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
        fs.createReadStream(fp).pipe(res)
        return
      }
    }
    res.writeHead(404); res.end('Not found')
  })
  server.listen(PORT, '127.0.0.1')
  return server
}

// ── Background update check ───────────────────────────────────
let updateChecked = false

function checkForUpdate() {
  if (updateChecked || !CONFIG.downloadUrl) return
  updateChecked = true

  const localVersionPath = path.join(WEB_ROOT, 'version.json')
  let localVersion = null
  try { localVersion = JSON.parse(fs.readFileSync(localVersionPath, 'utf8')).version } catch { return }

  // Fetch from gentechcs.in/downloads/version.json or GitHub releases API
  const remoteUrl = 'https://raw.githubusercontent.com/gentechcs/hospiflow-apps/main/version.json'
  const client = https
  const req = client.get(remoteUrl, { timeout: 8000 }, res => {
    let body = ''
    res.on('data', d => { body += d })
    res.on('end', () => {
      try {
        const remote = JSON.parse(body)
        if (remote.version && remote.version !== localVersion) {
          dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'Update Available',
            message: SITE_NAME + ' — New Version Available',
            detail: `Installed: v${localVersion}\nAvailable: v${remote.version}\n\nVisit gentechcs.in/download to get the latest version.`,
            buttons: ['Download Update', 'Later'],
            defaultId: 0,
          }).then(({ response }) => {
            if (response === 0) shell.openExternal(CONFIG.downloadUrl)
          })
        }
      } catch { /* ignore */ }
    })
  })
  req.on('error', () => { /* silent */ })
  req.on('timeout', () => req.destroy())
}

// ── License / Tenant check ────────────────────────────────────
// Stored in: {userData}/hospiflow-tenant.json
// Written by: GTCS tech during customer setup (or first-run dialog)
function getTenantConfigPath() {
  return path.join(app.getPath('userData'), 'hospiflow-tenant.json')
}

function readTenantId() {
  // 1. Check admin-config.json (pre-set for this specific customer build)
  if (CONFIG.tenantId && CONFIG.tenantId.trim()) return CONFIG.tenantId.trim()
  // 2. Check userData file (written during first-run setup)
  try {
    const saved = JSON.parse(fs.readFileSync(getTenantConfigPath(), 'utf8'))
    if (saved.tenantId && saved.tenantId.trim()) return saved.tenantId.trim()
  } catch { /* not set yet */ }
  return null
}

function saveTenantId(tenantId) {
  try {
    fs.writeFileSync(getTenantConfigPath(), JSON.stringify({ tenantId }, null, 2))
    CONFIG.tenantId = tenantId
  } catch (e) { /* ignore */ }
}

async function promptForTenantId() {
  const result = await dialog.showInputBox
    ? dialog.showInputBox(mainWindow, { title: 'Activate HospiFlow', label: 'Enter your Tenant ID (provided by GTCS):' })
    : { response: 1 } // fallback — InputBox not on all Electron versions
  // showInputBox not available in all builds, so show an info dialog instead
  await dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'Activation Required — ' + SITE_NAME,
    message: 'This app is not yet activated.',
    detail:
      'To activate:\n\n'
      + '1. WhatsApp GTCS: +91 98765 43210\n'
      + '2. Or email: support@gentechcs.in\n'
      + '3. Mention your product: ' + (CONFIG.productId || SITE_NAME) + '\n\n'
      + 'Once payment is confirmed, we will provide your Tenant ID and login credentials.\n\n'
      + 'The app will continue in DEMO mode (no data is saved).',
    buttons: ['Open WhatsApp', 'Continue Demo'],
    defaultId: 0,
  }).then(({ response }) => {
    if (response === 0) shell.openExternal('https://wa.me/919876543210?text=Hi%21+I+need+to+activate+HospiFlow+' + encodeURIComponent(CONFIG.productId || ''))
  })
}

function checkLicense() {
  const tenantId = readTenantId()
  if (!tenantId) {
    // Not activated yet — show activation prompt after window opens
    setTimeout(promptForTenantId, 2000)
    return
  }

  const supabaseUrl  = (CONFIG.supabaseUrl || '').trim()
  const anonKey      = (CONFIG.supabaseAnonKey || '').trim()
  if (!supabaseUrl || !anonKey) return // credentials not baked in (dev mode)

  // Call Supabase RPC: check_license(p_tenant_id)
  const rpcUrl = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/check_license`
  const body   = JSON.stringify({ p_tenant_id: tenantId })

  const urlParsed = new URL(rpcUrl)
  const reqOpts = {
    hostname: urlParsed.hostname,
    path:     urlParsed.pathname + urlParsed.search,
    method:   'POST',
    headers:  {
      'Content-Type':  'application/json',
      'Content-Length': Buffer.byteLength(body),
      'apikey':         anonKey,
      'Authorization':  'Bearer ' + anonKey,
    },
    timeout: 8000,
  }

  const req = https.request(reqOpts, res => {
    let data = ''
    res.on('data', d => { data += d })
    res.on('end', () => {
      try {
        const lic = JSON.parse(data)
        if (!lic || typeof lic !== 'object') return

        if (!lic.valid) {
          // Expired or blocked — show dialog, keep window open but warn
          dialog.showMessageBox(mainWindow, {
            type:    'warning',
            title:   'License Issue — ' + SITE_NAME,
            message: 'Your license is not active.',
            detail:
              (lic.message || 'Contact GTCS to renew.') + '\n\n'
              + 'Plan: ' + (lic.plan || '—') + '\n'
              + 'Expired: ' + (lic.expires_at ? new Date(lic.expires_at).toLocaleDateString('en-IN') : '—') + '\n\n'
              + 'The app will run in READ-ONLY mode until renewed.',
            buttons: ['Renew via WhatsApp', 'Continue Read-Only'],
            defaultId: 0,
          }).then(({ response }) => {
            if (response === 0) shell.openExternal(
              'https://wa.me/919876543210?text=Hi%21+I+need+to+renew+my+HospiFlow+license.+Tenant+ID:+' + encodeURIComponent(tenantId)
            )
          })
        } else if (lic.days_left !== undefined && lic.days_left <= 7) {
          // Expiring soon — gentle reminder
          const expLabel = lic.trial ? 'Trial ends' : 'License expires'
          dialog.showMessageBox(mainWindow, {
            type:    'info',
            title:   'Renewal Reminder — ' + SITE_NAME,
            message: expLabel + ' in ' + lic.days_left + ' day(s)',
            detail:
              'Renew your license to avoid interruption.\n\n'
              + (lic.trial ? 'Trial ends: ' : 'Expires: ')
              + (lic.expires_at ? new Date(lic.expires_at).toLocaleDateString('en-IN') : '') + '\n\n'
              + 'WhatsApp GTCS to pay and continue.',
            buttons: ['Renew Now', 'Remind Later'],
            defaultId: 0,
          }).then(({ response }) => {
            if (response === 0) shell.openExternal(
              'https://wa.me/919876543210?text=Hi%21+I+want+to+renew+HospiFlow.+Tenant:+' + encodeURIComponent(tenantId)
            )
          })
        }
        // else: valid with > 7 days left — silent
      } catch { /* ignore parse errors */ }
    })
  })
  req.on('error',   () => { /* no internet — allow offline use */ })
  req.on('timeout', () => req.destroy())
  req.write(body)
  req.end()
}

/* ─── App window ────────────────────────────────────────────── */
let mainWindow = null
let server     = null

function createWindow() {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  const iconPath = path.join(__dirname, 'resources', 'icons', iconFile)
  const opts = {
    width: 1400, height: 900, minWidth: 1100, minHeight: 680,
    show: false,
    title: SITE_NAME,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  }
  if (fs.existsSync(iconPath)) opts.icon = iconPath

  mainWindow = new BrowserWindow(opts)

  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
    if (IS_DEV) mainWindow.webContents.openDevTools()
    // Check license first (3s delay to let UI paint), then check for updates
    setTimeout(checkLicense,    3000)
    setTimeout(checkForUpdate, 10000)
  })

  mainWindow.webContents.setWindowOpenHandler(({ url: u }) => {
    if (!u.startsWith(`http://127.0.0.1:${PORT}`)) {
      shell.openExternal(u)
      return { action: 'deny' }
    }
    return { action: 'allow' }
  })

  mainWindow.on('closed', () => { mainWindow = null })
  mainWindow.loadURL(`http://127.0.0.1:${PORT}/admin`)
}

/* ─── Navigation helper ─────────────────────────────────────── */
const go = p => () => { if (mainWindow) mainWindow.loadURL(`http://127.0.0.1:${PORT}${p}`) }

/* ─── Build nav menu based on features ──────────────────────── */
function buildMenu() {
  const f = (CONFIG.features || '').split(',')
  const has = (...flags) => flags.some(flag => f.includes(flag) || f.length === 0)
  const isMac = process.platform === 'darwin'

  const navItems = [
    { label: 'Dashboard',       accelerator: 'CmdOrCtrl+1', click: go('/admin') },
    has('pos') && { label: 'POS Terminal',    accelerator: 'CmdOrCtrl+2', click: go('/admin/pos') },
    has('pos') && { label: 'KOT Kitchen',     accelerator: 'CmdOrCtrl+3', click: go('/admin/kot') },
    has('pos') && { label: 'Sales Report',    accelerator: 'CmdOrCtrl+4', click: go('/admin/sales') },
    { type: 'separator' },
    has('restaurant') && { label: 'Online Orders',   accelerator: 'CmdOrCtrl+5', click: go('/admin/orders') },
    has('pos', 'restaurant') && { label: 'Menu',     accelerator: 'CmdOrCtrl+6', click: go('/admin/menu') },
    has('pos') && { label: 'Tables',                                              click: go('/admin/tables') },
    { type: 'separator' },
    has('hotel', 'events', 'travel') && { label: 'Bookings',   accelerator: 'CmdOrCtrl+7', click: go('/admin/bookings') },
    has('restaurant', 'hotel') && { label: 'Enquiries', accelerator: 'CmdOrCtrl+8', click: go('/admin/enquiries') },
    has('hotel', 'events', 'travel') && { label: 'Calendar',                           click: go('/admin/calendar') },
    { type: 'separator' },
    has('hotel')  && { label: 'Rooms',                                         click: go('/admin/rooms') },
    has('events') && { label: 'Events & Venues',                                click: go('/admin/events') },
    has('travel') && { label: 'Travel Packages',                                click: go('/admin/travel') },
    { type: 'separator' },
    has('staff')  && { label: 'Staff',                                          click: go('/admin/staff') },
    has('staff')  && { label: 'Expenses',                                       click: go('/admin/expenses') },
    has('staff')  && { label: 'Inventory',                                      click: go('/admin/inventory') },
    { type: 'separator' },
    has('coins')  && { label: 'Loyalty Coins',                                  click: go('/admin/coins') },
    has('blog')   && { label: 'Blog',                                           click: go('/admin/blog') },
    { label: 'Site Config',                                                      click: go('/admin/config') },
  ].filter(Boolean)

  const template = [
    ...(isMac ? [{ label: app.name, submenu: [
      { role: 'about' }, { type: 'separator' }, { role: 'hide' },
      { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
    ]}] : []),
    { label: 'File', submenu: [
      { label: 'Reload',               accelerator: 'CmdOrCtrl+R',       click: () => mainWindow?.webContents.reload() },
      { label: 'Force Refresh',        accelerator: 'Shift+CmdOrCtrl+R', click: () => mainWindow?.webContents.reloadIgnoringCache() },
      { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit' },
    ]},
    { label: 'Go To', submenu: navItems },
    { label: 'View', submenu: [
      { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' },
      { type: 'separator' }, { role: 'togglefullscreen' },
      ...(IS_DEV ? [{ type: 'separator' }, { role: 'toggleDevTools' }] : []),
    ]},
    { label: 'Help', submenu: [
      { label: 'About', click: () => dialog.showMessageBox(mainWindow, {
        type: 'info', title: SITE_NAME,
        message: SITE_NAME + '  v' + app.getVersion(),
        detail: 'Product: ' + CONFIG.productId
          + '\nModules: ' + (CONFIG.features || 'all')
          + '\n\nOffline-first — works without internet.'
          + '\nSyncs to Supabase when online.',
        buttons: ['OK'],
      })},
      { type: 'separator' },
      { label: 'Check for Updates', click: () => { updateChecked = false; checkForUpdate() } },
      { label: 'Download Page', click: () => shell.openExternal('https://gentechcs.in/download') },
    ]},
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/* ─── App lifecycle ─────────────────────────────────────────── */
app.whenReady().then(() => {
  server = startServer()
  buildMenu()
  setTimeout(createWindow, 150)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('quit', () => { if (server) server.close() })

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus() }
  })
}

ipcMain.handle('show-save-dialog', async (_, opts) => dialog.showSaveDialog(mainWindow, opts))

// Tenant ID management — called from Next.js Site Config page via window.electronAPI
ipcMain.handle('get-tenant-id',  ()           => readTenantId())
ipcMain.handle('set-tenant-id',  (_, tenantId) => { saveTenantId(tenantId); return true })
ipcMain.handle('check-license',  ()           => {
  const tenantId = readTenantId()
  if (tenantId) { updateChecked = false; checkLicense() }
  return tenantId
})
