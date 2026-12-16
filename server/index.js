'use strict'

const fs = require('fs')
const path = require('path')
const http = require('http')
const crypto = require('crypto')
const express = require('express')
const multer = require('multer')
const { Server } = require('socket.io')
const minecraftProtocol = require('minecraft-protocol')

const { Store, normalizeBot } = require('./store')
const { BotManager } = require('./botManager')
const { createViewerProxy } = require('./viewerProxy')
const { resolveSkinInput, resolveUploadedSkin } = require('./skins')
const util = require('./util')
const pkg = require('../package.json')

const ROOT = path.join(__dirname, '..')
const PORT = Number(process.env.PORT) || 3000
const HOST = process.env.HOST || '127.0.0.1'

// Optional HTTP Basic auth, meant for public hosting (Render, tunnels, LAN).
// Leave DASHBOARD_PASSWORD unset for the default local-only setup.
const AUTH_USER = process.env.DASHBOARD_USER || 'minepilot'
const AUTH_PASSWORD = process.env.DASHBOARD_PASSWORD || ''
const AUTH_ENABLED = AUTH_PASSWORD.length > 0

function safeEqual (a, b) {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

function isAuthorized (req) {
  if (!AUTH_ENABLED) return true
  const pathname = String(req.url || '').split('?')[0]
  if (pathname === '/api/health') return true
  const header = req.headers?.authorization || ''
  if (!header.startsWith('Basic ')) return false
  let decoded = ''
  try {
    decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8')
  } catch {
    return false
  }
  const separator = decoded.indexOf(':')
  if (separator < 0) return false
  const userOk = safeEqual(decoded.slice(0, separator), AUTH_USER)
  const passOk = safeEqual(decoded.slice(separator + 1), AUTH_PASSWORD)
  return userOk && passOk
}

const store = new Store(ROOT, { dataDir: process.env.DATA_DIR || '' })
const manager = new BotManager({ store, root: ROOT })
const proxy = createViewerProxy({ getPort: botId => manager.lookupViewerTarget(botId) })

const app = express()
const server = http.createServer(app)
const io = new Server(server, {
  serveClient: true,
  pingInterval: 20000,
  pingTimeout: 25000,
  maxHttpBufferSize: 1e6,
  allowRequest: (req, callback) => callback(null, isAuthorized(req))
})

manager.attach(io)

app.disable('x-powered-by')
app.use((req, res, next) => {
  if (isAuthorized(req)) return next()
  res.setHeader('WWW-Authenticate', 'Basic realm="MinePilot", charset="UTF-8"')
  res.setHeader('Cache-Control', 'no-store')
  res.status(401).json({ ok: false, error: 'Authentication required' })
})
app.use((req, res, next) => {
  res.setHeader('x-content-type-options', 'nosniff')
  res.setHeader('referrer-policy', 'same-origin')
  next()
})
app.use(express.json({ limit: '256kb' }))
app.use(express.urlencoded({ extended: false }))
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }))
app.use('/skins', express.static(store.skinDir, { maxAge: '7d', immutable: true }))

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 }
})

function wrap (handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(error => {
      const status = error.status || (error.name === 'MulterError' ? 400 : 400)
      if (status >= 500) console.warn('[api]', error)
      res.status(status).json({ ok: false, error: error.message || 'Something went wrong' })
    })
  }
}

function bodyBot (body) {
  const input = { ...body }
  delete input.loginPasswordSet
  return input
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, name: 'minepilot', version: pkg.version, uptime: Math.round(process.uptime()) })
})

app.get('/api/state', (req, res) => {
  res.json({ ok: true, ...manager.getPublicState() })
})

app.get('/api/versions', (req, res) => {
  const supported = minecraftProtocol.supportedVersions || []
  const recent = supported.slice(-80).reverse()
  res.json({ ok: true, default: minecraftProtocol.defaultVersion, versions: recent })
})

app.get('/api/ping', wrap(async (req, res) => {
  const parsed = util.parseServerAddress(req.query.address || '')
  const started = Date.now()
  const result = await Promise.race([
    minecraftProtocol.ping({ host: parsed.host, port: parsed.port, closeTimeout: 8000 }),
    new Promise((resolve, reject) => setTimeout(() => reject(new Error('The server did not answer in time')), 9000))
  ])
  res.json({
    ok: true,
    address: util.formatAddress(parsed.host, parsed.port),
    latency: Date.now() - started,
    version: result.version?.name || null,
    protocol: result.version?.protocol || null,
    players: result.players || { online: 0, max: 0 },
    motd: util.stripMotd(result.description),
    favicon: result.favicon || null
  })
}))

app.post('/api/bots', wrap(async (req, res) => {
  const input = bodyBot(req.body || {})
  if (!String(input.name ?? '').trim()) throw new Error('Give the bot a name')
  if (input.auth !== 'microsoft') util.validateOfflineName(input.name)
  if (input.address || input.host) {
    const parsed = util.parseServerAddress(input.address || input.host, input.port)
    input.host = parsed.host
    input.port = parsed.port
  }
  const bot = manager.createBot(input)
  res.status(201).json({ ok: true, bot })
}))

app.put('/api/bots/:id', wrap(async (req, res) => {
  const input = bodyBot(req.body || {})
  const existing = store.getBot(req.params.id)
  if (!existing) {
    const error = new Error('That bot no longer exists')
    error.status = 404
    throw error
  }
  if (input.address || input.host) {
    const parsed = util.parseServerAddress(input.address || input.host, input.port ?? existing.port)
    input.host = parsed.host
    input.port = parsed.port
  }
  if (input.name && (input.auth || existing.auth) !== 'microsoft') util.validateOfflineName(input.name)
  if (input.skin && input.skin.type && !['default', 'upload'].includes(input.skin.type)) {
    input.skin = await resolveSkinInput(input.skin, { skinDir: store.skinDir, previous: existing.skin })
  }
  const bot = manager.updateBot(req.params.id, input)
  res.json({ ok: true, bot })
}))

app.delete('/api/bots/:id', wrap(async (req, res) => {
  await manager.removeBot(req.params.id)
  res.json({ ok: true })
}))

app.post('/api/msa/reset', wrap(async (req, res) => {
  await fs.promises.rm(path.join(store.dataDir, 'msa-cache'), { recursive: true, force: true })
  res.json({ ok: true })
}))

app.post('/api/bots/:id/connect', wrap(async (req, res) => {
  res.json(await manager.connect(req.params.id))
}))

app.post('/api/bots/:id/disconnect', wrap(async (req, res) => {
  res.json(await manager.disconnect(req.params.id))
}))

app.post('/api/bots/:id/restart', wrap(async (req, res) => {
  res.json(await manager.restart(req.params.id))
}))

app.post('/api/bots/:id/action', wrap(async (req, res) => {
  const { action, ...data } = req.body || {}
  if (!action) throw new Error('An action is required')
  res.json(await manager.action(req.params.id, action, data))
}))

app.post('/api/bots/:id/chat', wrap(async (req, res) => {
  res.json(await manager.chat(req.params.id, req.body?.message))
}))

app.post('/api/bots/:id/auth', wrap(async (req, res) => {
  const { type, password } = req.body || {}
  if (!['login', 'register'].includes(type)) throw new Error('Choose login or register')
  res.json(await manager.auth(req.params.id, type, password))
}))

app.post('/api/bots/:id/control', wrap(async (req, res) => {
  const { name, value } = req.body || {}
  res.json(manager.control(req.params.id, name, value))
}))

app.post('/api/bots/:id/view', wrap(async (req, res) => {
  res.json(await manager.setViewMode(req.params.id, req.body?.mode))
}))

app.post('/api/bots/:id/skin', wrap(async (req, res) => {
  const existing = store.getBot(req.params.id)
  if (!existing) throw Object.assign(new Error('That bot no longer exists'), { status: 404 })
  const skin = await resolveSkinInput(req.body || {}, { skinDir: store.skinDir, previous: existing.skin })
  const bot = manager.updateBot(req.params.id, { skin })
  res.json({ ok: true, skin, bot })
}))

app.post('/api/bots/:id/skin/upload', upload.single('skin'), wrap(async (req, res) => {
  const skin = await resolveUploadedSkin(req.file, req.body?.model, store.skinDir)
  const bot = manager.updateBot(req.params.id, { skin })
  res.json({ ok: true, skin, bot })
}))

app.put('/api/settings', wrap(async (req, res) => {
  res.json({ ok: true, settings: manager.updateSettings(req.body || {}) })
}))

app.get('/api/servers', (req, res) => {
  res.json({ ok: true, servers: [] })
})

app.use('/viewer', (req, res) => proxy.handleHttp(req, res))

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ ok: false, error: 'Not found' })
    return
  }
  res.status(404).sendFile(path.join(ROOT, 'public', 'index.html'))
})

function rejectUpgrade (socket) {
  try {
    socket.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="MinePilot"\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  } catch {}
  socket.destroy()
}

server.on('upgrade', (req, socket, head) => {
  if (req.url && req.url.startsWith('/viewer/')) {
    if (!isAuthorized(req)) {
      rejectUpgrade(socket)
      return
    }
    proxy.handleUpgrade(req, socket, head)
  }
})

io.on('connection', socket => {
  socket.emit('state', manager.getPublicState())
  socket.emit('settings', store.getSettings())

  socket.on('control', payload => {
    try {
      const { botId, name, value } = payload || {}
      if (!botId || !name) return
      manager.control(botId, name, value)
    } catch (error) {
      socket.emit('toast', { kind: 'error', message: error.message })
    }
  })

  socket.on('look', payload => {
    try {
      const { botId, dx, dy, sensitivity } = payload || {}
      if (!botId) return
      manager.look(botId, dx, dy, sensitivity)
    } catch {}
  })

  socket.on('stop', payload => {
    try {
      if (payload?.botId) manager.action(payload.botId, 'stop', {})
    } catch {}
  })
})

server.listen(PORT, HOST, () => {
  console.log('')
  console.log(`  MinePilot ${pkg.version}`)
  console.log(`  Dashboard: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`)
  console.log(`  Data:      ${store.dataDir}`)
  console.log(`  Access:    ${AUTH_ENABLED ? `password protected (user "${AUTH_USER}")` : 'open (local only)'}`)
  console.log('')
  manager.resumeOnStart()
})

let closing = false
async function shutdown (signal) {
  if (closing) return
  closing = true
  console.log(`\n[app] ${signal} received, shutting down…`)
  try {
    await manager.stopAll()
  } catch {}
  io.close()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 4000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

process.on('unhandledRejection', reason => {
  console.warn('[app] Unhandled rejection:', reason?.message || reason)
})
