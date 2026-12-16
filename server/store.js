'use strict'

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { randomName, randomSeed, normalizeProxyPool, clamp, parseServerAddress } = require('./util')

const SCHEMA_VERSION = 1

function defaultAutoPilot () {
  return {
    autoLogin: false,
    loginPassword: '',
    registerEnabled: false,
    loginCommand: '/login {password}',
    registerCommand: '/register {password} {password}',
    loginDelayMs: 1400,
    authAttempts: 5,
    autoReconnect: true,
    reconnectDelaySec: 5,
    autoRespawn: true,
    antiAfk: true,
    antiAfkIntervalSec: 35,
    autoEat: true,
    eatThreshold: 18,
    autoDefend: false,
    defendRadius: 7,
    followPlayer: '',
    followDistance: 3,
    applySkin: false,
    skinCommand: '/skin {skin}'
  }
}

function defaultSkin () {
  return {
    type: 'default',
    value: '',
    model: 'classic',
    localUrl: '',
    sourceUrl: '',
    seed: randomSeed(),
    updatedAt: null
  }
}

function normalizeAutoPilot (input = {}, previous = defaultAutoPilot()) {
  const ap = { ...defaultAutoPilot(), ...previous, ...(input || {}) }
  const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback)
  const num = (value, fallback, min, max) => {
    const n = Number(value)
    if (!Number.isFinite(n)) return fallback
    return clamp(n, min, max)
  }
  return {
    autoLogin: bool(ap.autoLogin, false),
    loginPassword: typeof ap.loginPassword === 'string' ? ap.loginPassword.slice(0, 256) : '',
    registerEnabled: bool(ap.registerEnabled, false),
    loginCommand: String(ap.loginCommand || '/login {password}').slice(0, 200),
    registerCommand: String(ap.registerCommand || '/register {password} {password}').slice(0, 200),
    loginDelayMs: Math.round(num(ap.loginDelayMs, 1400, 200, 30000)),
    authAttempts: Math.round(num(ap.authAttempts, 5, 1, 20)),
    autoReconnect: bool(ap.autoReconnect, true),
    reconnectDelaySec: Math.round(num(ap.reconnectDelaySec, 5, 2, 300)),
    autoRespawn: bool(ap.autoRespawn, true),
    antiAfk: bool(ap.antiAfk, true),
    antiAfkIntervalSec: Math.round(num(ap.antiAfkIntervalSec, 35, 10, 600)),
    autoEat: bool(ap.autoEat, true),
    eatThreshold: Math.round(num(ap.eatThreshold, 18, 1, 20)),
    autoDefend: bool(ap.autoDefend, false),
    defendRadius: Math.round(num(ap.defendRadius, 7, 3, 24)),
    followPlayer: String(ap.followPlayer || '').trim().slice(0, 32),
    followDistance: Math.round(num(ap.followDistance, 3, 2, 16)),
    applySkin: bool(ap.applySkin, false),
    skinCommand: String(ap.skinCommand || '/skin {skin}').slice(0, 200)
  }
}

function normalizeSkin (input = {}, previous = defaultSkin()) {
  const skin = { ...defaultSkin(), ...previous, ...(input || {}) }
  const allowedTypes = new Set(['default', 'username', 'url', 'upload'])
  const type = allowedTypes.has(skin.type) ? skin.type : 'default'
  return {
    type,
    value: typeof skin.value === 'string' ? skin.value.trim().slice(0, 2048) : '',
    model: skin.model === 'slim' ? 'slim' : 'classic',
    localUrl: typeof skin.localUrl === 'string' ? skin.localUrl.slice(0, 512) : '',
    sourceUrl: typeof skin.sourceUrl === 'string' ? skin.sourceUrl.slice(0, 2048) : '',
    seed: String(skin.seed || randomSeed()).replace(/[^a-z0-9]/gi, '').slice(0, 32) || randomSeed(),
    updatedAt: skin.updatedAt || null
  }
}

function normalizeBot (input = {}, previous = null) {
  const base = previous || {}
  const now = new Date().toISOString()
  const id = String(base.id || input.id || crypto.randomUUID())
  const auth = input.auth
    ? (input.auth === 'microsoft' ? 'microsoft' : 'offline')
    : (base.auth === 'microsoft' ? 'microsoft' : 'offline')
  const name = String(input.name ?? base.name ?? randomName()).trim().slice(0, 32)

  let host = String(input.host ?? base.host ?? '').trim()
  let port = Number(input.port ?? base.port ?? 25565)
  if (input.address && !input.host) {
    try {
      const parsed = parseServerAddress(input.address)
      host = parsed.host
      port = parsed.port
    } catch {
      // Leave values as provided so the UI can show a useful validation error.
    }
  }

  return {
    id,
    name: name || randomName(),
    auth,
    msaEmail: String(input.msaEmail ?? base.msaEmail ?? '').trim().slice(0, 254),
    host: host.slice(0, 253),
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 25565,
    version: String(input.version ?? base.version ?? 'auto').slice(0, 32) || 'auto',
    proxy: String(input.proxy ?? base.proxy ?? '').trim().slice(0, 512),
    skin: normalizeSkin(input.skin, base.skin || defaultSkin()),
    viewer: {
      mode: (input.viewer?.mode ?? base.viewer?.mode) === 'third' ? 'third' : 'first',
      distance: Math.round(clamp(Number(input.viewer?.distance ?? base.viewer?.distance ?? 5), 3, 8))
    },
    autoPilot: normalizeAutoPilot(input.autoPilot, base.autoPilot || defaultAutoPilot()),
    createdAt: base.createdAt || now,
    updatedAt: now
  }
}

function defaultSettings () {
  return {
    proxyPool: [],
    randomProxyWhenBlank: false,
    resumeOnStart: false
  }
}

function normalizeSettings (input = {}) {
  return {
    proxyPool: normalizeProxyPool(input.proxyPool),
    randomProxyWhenBlank: Boolean(input.randomProxyWhenBlank),
    resumeOnStart: Boolean(input.resumeOnStart)
  }
}

class Store {
  constructor (root, { dataDir } = {}) {
    this.root = root
    this.dataDir = dataDir ? path.resolve(root, dataDir) : path.join(root, 'data')
    this.skinDir = path.join(this.dataDir, 'skins')
    this.file = path.join(this.dataDir, 'db.json')
    this.ensureDirectories()
    this.data = this.load()
  }

  ensureDirectories () {
    fs.mkdirSync(this.skinDir, { recursive: true })
  }

  load () {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      const bots = Array.isArray(raw.bots)
        ? raw.bots.map(bot => normalizeBot(bot)).filter(bot => bot.id)
        : []
      return {
        schemaVersion: SCHEMA_VERSION,
        bots,
        settings: normalizeSettings(raw.settings || {})
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.warn('[store] Could not read data/db.json:', error.message)
      }
      return {
        schemaVersion: SCHEMA_VERSION,
        bots: [],
        settings: defaultSettings()
      }
    }
  }

  save () {
    const temp = this.file + '.tmp'
    const payload = JSON.stringify(this.data, null, 2)
    fs.writeFileSync(temp, payload, 'utf8')
    fs.renameSync(temp, this.file)
  }

  listBots () {
    return this.data.bots.slice()
  }

  getBot (id) {
    return this.data.bots.find(bot => bot.id === id) || null
  }

  addBot (input) {
    const bot = normalizeBot(input)
    this.data.bots.push(bot)
    this.save()
    return bot
  }

  updateBot (id, patch) {
    const index = this.data.bots.findIndex(bot => bot.id === id)
    if (index === -1) return null
    const previous = this.data.bots[index]
    const merged = {
      ...previous,
      ...patch,
      autoPilot: patch.autoPilot
        ? { ...previous.autoPilot, ...patch.autoPilot }
        : previous.autoPilot,
      skin: patch.skin
        ? { ...previous.skin, ...patch.skin }
        : previous.skin,
      viewer: patch.viewer
        ? { ...previous.viewer, ...patch.viewer }
        : previous.viewer
    }
    const bot = normalizeBot(merged, previous)
    this.data.bots[index] = bot
    this.save()
    return bot
  }

  removeBot (id) {
    const index = this.data.bots.findIndex(bot => bot.id === id)
    if (index === -1) return null
    const [removed] = this.data.bots.splice(index, 1)
    this.save()
    return removed
  }

  getSettings () {
    return this.data.settings
  }

  updateSettings (patch) {
    this.data.settings = normalizeSettings({ ...this.data.settings, ...patch })
    this.save()
    return this.data.settings
  }
}

module.exports = {
  Store,
  SCHEMA_VERSION,
  defaultAutoPilot,
  defaultSkin,
  defaultSettings,
  normalizeBot,
  normalizeAutoPilot,
  normalizeSkin,
  normalizeSettings
}
