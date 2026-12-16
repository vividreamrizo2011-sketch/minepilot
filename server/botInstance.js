'use strict'

const { EventEmitter } = require('events')
const fs = require('fs')
const path = require('path')
const mineflayer = require('mineflayer')
const { Authflow, Titles } = require('prismarine-auth')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')
const { createViewer, supportsVersion } = require('./viewer')
const { resolveRoute, buildProxyConnect } = require('./net')
const util = require('./util')

const CONTROLS = ['forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint']
const HARMFUL_FOODS = new Set(['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'suspicious_stew'])
const SUCCESS_PATTERNS = [
  /successfully logged in/i,
  /login successful/i,
  /you (?:are|have been) (?:now )?logged in/i,
  /you(?:'re| are) now logged in/i,
  /now logged in/i,
  /logged in successfully/i,
  /welcome back/i,
  /authentication successful/i,
  /authenticated successfully/i
]
const REGISTER_PROMPTS = [
  /please register/i,
  /you (?:are|have) not (?:been )?registered/i,
  /not registered yet/i,
  /use \/register/i,
  /type \/register/i,
  /need to register/i,
  /must register/i,
  /register first/i,
  /\/register <(?:password|pass)/i
]
const LOGIN_PROMPTS = [
  /please log ?in/i,
  /you (?:are|have) not (?:been )?logged in/i,
  /not logged in yet/i,
  /use \/login/i,
  /type \/login/i,
  /need to log ?in/i,
  /must log ?in/i,
  /login first/i,
  /\/login <(?:password|pass)/i
]

function itemJson (item) {
  if (!item) return null
  return {
    slot: item.slot,
    name: item.name,
    displayName: item.displayName || item.name,
    count: item.count,
    type: item.type,
    maxDurability: item.maxDurability || null,
    durabilityUsed: item.durabilityUsed || 0
  }
}

function cancelTimer (timer) {
  if (timer) clearTimeout(timer)
  return null
}

class BotInstance extends EventEmitter {
  constructor ({ config, settings, root, store, manager }) {
    super()
    this.config = config
    this.settings = settings
    this.root = root
    this.store = store
    this.manager = manager

    this.bot = null
    this.viewer = null
    this.viewerInfo = {
      supported: null,
      ready: false,
      mode: config.viewer.mode,
      url: null,
      reason: null,
      updatedAt: null
    }
    this.state = 'offline'
    this.runtime = {
      username: null,
      routeLabel: null,
      version: null,
      lastError: null,
      onlineSince: null,
      reconnectAt: null,
      reconnectAttempts: 0
    }
    this.stats = this.blankStats()
    this.authState = 'idle'
    this.activity = 'Offline'
    this.logs = []
    this.inventory = {
      hotbar: Array.from({ length: 9 }, () => null),
      slots: Array.from({ length: 46 }, () => null),
      armor: Array.from({ length: 4 }, () => null),
      offhand: null,
      heldSlot: 0
    }

    this._destroyed = false
    this.stopRequested = false
    this._connecting = false
    this._generation = 0
    this._firstSpawn = false
    this._spawned = false
    this._viewerGeneration = 0
    this._inventoryFingerprint = ''
    this._lastManualAt = 0
    this._autoGoalKey = null
    this._autoGoalType = null
    this._lastAttackAt = 0
    this._lastErrorLogged = 0
    this._lastErrorMessage = ''
    this._msaShown = false
    this._authKick = false
    this._connectSeq = 0

    this._authTimer = null
    this._authAttempts = 0
    this._authNeedRegister = false
    this._loginConfirmed = false
    this._skinApplied = false
    this._secrets = new Set()
    if (config.autoPilot.loginPassword) this._secrets.add(config.autoPilot.loginPassword)
    this._reconnectTimer = null
    this._autoTimer = null
    this._afkReleaseTimer = null
    this._statusTimer = setInterval(() => this.tickStatus(), 1000)
    this._statusTimer.unref?.()
  }

  blankStats () {
    return {
      health: null,
      food: null,
      foodSaturation: null,
      position: null,
      yaw: null,
      pitch: null,
      dimension: null,
      gameMode: null,
      ping: null,
      playerCount: null,
      xp: null,
      heldItem: null,
      heldSlot: 0,
      timeOfDay: null,
      weather: null,
      entityCount: 0,
      uptimeSec: 0,
      actionBar: ''
    }
  }

  getPublic () {
    const autoPilot = { ...this.config.autoPilot, loginPasswordSet: Boolean(this.config.autoPilot.loginPassword) }
    delete autoPilot.loginPassword
    return {
      id: this.config.id,
      name: this.config.name,
      auth: this.config.auth,
      msaEmail: this.config.msaEmail,
      host: this.config.host,
      port: this.config.port,
      version: this.config.version,
      proxy: this.config.proxy,
      skin: this.config.skin,
      viewerConfig: this.config.viewer,
      autoPilot,
      status: this.getStatus(),
      viewer: this.viewerInfo,
      inventory: this.inventory,
      createdAt: this.config.createdAt,
      updatedAt: this.config.updatedAt
    }
  }

  getStatus () {
    const onlineSince = this.runtime.onlineSince
    const uptimeSec = onlineSince && this.bot ? Math.max(0, Math.round((Date.now() - onlineSince) / 1000)) : 0
    return {
      state: this.state,
      username: this.runtime.username,
      routeLabel: this.runtime.routeLabel,
      version: this.runtime.version || this.config.version,
      lastError: this.runtime.lastError,
      onlineSince: onlineSince ? new Date(onlineSince).toISOString() : null,
      reconnectAt: this.runtime.reconnectAt,
      reconnectAttempts: this.runtime.reconnectAttempts,
      authState: this.authState,
      activity: this.activity,
      uptimeSec,
      ...this.stats
    }
  }

  getInventory () {
    return this.inventory
  }

  getLogs (limit = 100) {
    return this.logs.slice(-limit)
  }

  getViewer () {
    return this.viewer
  }

  emitUpdate () {
    if (!this._destroyed) this.emit('update', this)
  }

  log (kind, text, meta = {}) {
    const entry = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      botId: this.config.id,
      time: new Date().toISOString(),
      kind,
      text: this.redactSecrets(util.cleanText(text)),
      ...meta
    }
    if (!entry.text) return entry
    this.logs.push(entry)
    if (this.logs.length > 300) this.logs.splice(0, this.logs.length - 300)
    this.emit('log', entry)
    return entry
  }

  addSecret (value) {
    const secret = String(value ?? '')
    if (!secret) return
    this._secrets.add(secret)
    if (this._secrets.size > 24) {
      const first = this._secrets.values().next().value
      this._secrets.delete(first)
    }
  }

  redactSecrets (text) {
    let output = String(text ?? '')
    if (!output) return output
    const authContext = /(login|register|passw|auth|<--\[HERE\])/i.test(output)
    for (const secret of this._secrets) {
      if (!secret || !output.includes(secret)) continue
      if (secret.length >= 6 || authContext) {
        output = output.split(secret).join('••••••••')
      }
    }
    return output
  }

  setState (state) {
    if (this.state === state) return
    this.state = state
    if (state === 'online') {
      this.runtime.onlineSince = Date.now()
      this.runtime.reconnectAt = null
    }
    if (state === 'connecting') {
      this.runtime.onlineSince = null
    }
    if (state === 'offline') {
      this.runtime.onlineSince = null
      this.activity = 'Offline'
    }
    this.emit('state', this.getStatus())
    this.emitUpdate()
  }

  setActivity (text) {
    if (this.activity !== text) {
      this.activity = text
      this.emit('status', this.getStatus())
    }
  }

  markManual () {
    this._lastManualAt = Date.now()
    if (this._autoGoalType && this.bot?.pathfinder) {
      try {
        this.bot.pathfinder.setGoal(null)
      } catch {}
      this._autoGoalType = null
      this._autoGoalKey = null
    }
    if (this._spawned) this.setActivity('Manual control')
  }

  isRecentlyManual (windowMs = 2500) {
    return Date.now() - this._lastManualAt < windowMs
  }

  async connect ({ manual = true } = {}) {
    if (this._destroyed) return { ok: false, message: 'This bot has been removed' }
    if (this.bot || this._connecting) return { ok: false, message: 'The bot is already connected or connecting' }
    const seq = ++this._connectSeq

    this._reconnectTimer = cancelTimer(this._reconnectTimer)
    this.stopRequested = false
    this.runtime.reconnectAt = null
    if (manual) this.runtime.reconnectAttempts = 0
    this.runtime.lastError = null
    this._loginConfirmed = false
    this._skinApplied = false
    this._msaShown = false
    this._authKick = false
    this._authAttempts = 0
    this._authNeedRegister = false
    this.authState = this.config.autoPilot.autoLogin ? 'waiting' : 'idle'

    let destination
    try {
      destination = util.parseServerAddress(this.config.host, this.config.port)
    } catch (error) {
      return this.failConnect(error, false)
    }

    let route
    try {
      route = resolveRoute(this.config.proxy, this.settings)
    } catch (error) {
      return this.failConnect(error, false)
    }

    let username
    if (this.config.auth === 'microsoft') {
      if (!this.config.msaEmail) return this.failConnect(new Error('Add your Microsoft account email first'), false)
      username = this.config.msaEmail
    } else {
      try {
        username = util.validateOfflineName(this.config.name)
      } catch (error) {
        return this.failConnect(error, false)
      }
    }

    this.runtime.routeLabel = route.label
    this.runtime.version = this.config.version === 'auto' ? 'auto' : this.config.version
    this.runtime.username = this.config.auth === 'offline' ? username : null
    this.setState('connecting')
    this.log('system', `Connecting to ${util.formatAddress(destination.host, destination.port)} via ${route.label}…`)
    this.emit('status', this.getStatus())

    const options = {
      host: destination.host,
      port: destination.port,
      username,
      auth: this.config.auth === 'microsoft' ? 'microsoft' : 'offline',
      version: this.config.version === 'auto' ? false : this.config.version,
      respawn: false,
      hideErrors: true,
      logErrors: false,
      brand: 'vanilla',
      checkTimeoutInterval: 90000
    }

    if (this.config.auth === 'microsoft') {
      const profileDir = path.join(this.store.dataDir, 'msa-cache')
      fs.mkdirSync(profileDir, { recursive: true })
      options.profilesFolder = profileDir
      let announced = false
      options.onMsaCode = data => {
        if (this._destroyed || seq !== this._connectSeq) return
        if (!announced) {
          announced = true
          this.log('system', 'Microsoft sign-in required — open the device-code prompt in the dashboard.')
        }
        this._msaShown = true
        this.emit('msa', {
          botId: this.config.id,
          userCode: data.userCode || data.user_code || '',
          verificationUri: data.verificationUri || data.verification_uri || 'https://www.microsoft.com/link',
          verificationUriComplete: data.verificationUriComplete || data.verification_uri_complete || '',
          expiresIn: data.expiresIn || data.expires_in || null,
          message: data.message || ''
        })
      }

      this._connecting = true
      try {
        const profile = await this.preflightMicrosoft(profileDir, options.onMsaCode)
        if (this._destroyed) return { ok: false, message: 'This bot has been removed' }
        if (seq !== this._connectSeq) return { ok: false, message: 'Connection cancelled' }
        this.runtime.username = profile.name
        this.log('system', `Signed in to Microsoft as ${profile.name}.`)
        this.emit('status', this.getStatus())
      } catch (error) {
        if (this._destroyed) return { ok: false, message: 'This bot has been removed' }
        if (seq !== this._connectSeq) return { ok: false, message: 'Connection cancelled' }
        return this.failConnect(error, false)
      } finally {
        this._connecting = false
      }
    }

    if (route.kind !== 'direct') {
      options.connect = buildProxyConnect(route, destination.host, destination.port)
    }

    let bot
    try {
      bot = mineflayer.createBot(options)
      this.bot = bot
      this._firstSpawn = false
      this._spawned = false
      this.attachBotEvents(bot)
      const loadPathfinder = () => {
        if (!bot || this.bot !== bot) return
        try {
          if (!bot.pathfinder) bot.loadPlugin(pathfinder)
        } catch (error) {
          this.log('error', `Could not load pathfinding: ${error.message}`)
        }
      }
      if (bot.registry) loadPathfinder()
      else bot.once('inject_allowed', loadPathfinder)
      this.emitUpdate()
      return { ok: true }
    } catch (error) {
      this.bot = null
      return this.failConnect(error, true)
    }
  }

  async preflightMicrosoft (profileDir, onMsaCode) {
    const email = this.config.msaEmail
    const authflow = new Authflow(email, profileDir, {
      flow: 'live',
      authTitle: Titles.MinecraftNintendoSwitch,
      deviceType: 'Nintendo',
      onMsaCode
    }, onMsaCode)

    let token
    try {
      const result = await authflow.getMinecraftJavaToken({ fetchProfile: false, fetchCertificates: false })
      token = result?.token
    } catch (error) {
      throw new Error(`Microsoft sign-in failed: ${util.cleanText(error?.message || String(error), 600)}`)
    }
    if (!token) throw new Error('Microsoft sign-in finished without a Minecraft token. Try again.')

    try {
      const profile = await authflow.mca.fetchProfile(token)
      if (!profile?.id || !profile?.name) throw new Error('empty profile')
      return profile
    } catch (error) {
      const detail = util.cleanText(error?.message || String(error), 500)
      if (/^404\b/.test(detail)) {
        throw new Error('This Microsoft account has no Minecraft: Java Edition profile, so it probably does not own Java Edition. Use the Microsoft account that owns Minecraft, or switch Sign-in back to Offline if this server allows cracked clients.')
      }
      if (/^401\b|^403\b/.test(detail)) {
        throw new Error(`Minecraft rejected this Microsoft session (${detail}). Clear the saved Microsoft sign-in and try again with the account that owns Minecraft: Java Edition.`)
      }
      throw new Error(`Minecraft profile lookup failed (${detail}). Check that this Microsoft account owns Minecraft: Java Edition.`)
    }
  }

  authSignInHint () {
    return this.config.auth === 'microsoft'
      ? 'Check the Microsoft email in Edit, press Connect again and finish the device-code prompt. If the server runs an anti-bot filter, it may still reject automated clients.'
      : 'This server expects a real Minecraft account. Open Edit → Sign-in, choose Microsoft account, enter your Microsoft email, save, then press Connect and finish the device-code prompt.'
  }

  blockedHint (message) {
    if (util.isAntiBotMessage(message)) {
      return 'The server anti-bot filter rejected this connection, so auto reconnect is paused. Wait a few minutes, try a different proxy/IP, or sign in with a Microsoft account. Public servers often block automated clients.'
    }
    return this.authSignInHint()
  }

  failConnect (error, retry = false) {
    const message = error?.message || String(error)
    const blocked = util.isAuthRequiredMessage(message) || util.isAntiBotMessage(message)
    this.runtime.lastError = message
    this.log('error', message)
    if (blocked) {
      this._authKick = true
      this.log('system', this.blockedHint(message))
    }
    this.setState('error')
    this.emit('status', this.getStatus())
    if (retry && !blocked && this.config.autoPilot.autoReconnect && !this._destroyed && !this.stopRequested) {
      this.scheduleReconnect()
    }
    return { ok: false, message }
  }

  attachBotEvents (bot) {
    const isCurrent = () => this.bot === bot && !this._destroyed

    bot.once('connect', () => {
      if (!isCurrent()) return
      this.log('system', 'Connected to the server. Logging in…')
      this.emit('status', this.getStatus())
    })

    bot.once('login', () => {
      if (!isCurrent()) return
      this.log('system', 'Session accepted. Loading the world…')
      this.emit('status', this.getStatus())
    })

    bot.once('spawn', () => {
      if (!isCurrent()) return
      this.onSpawn(bot)
    })

    bot.on('error', error => {
      if (!isCurrent()) return
      const message = util.cleanText(error?.message || String(error))
      this.runtime.lastError = message
      if (!this._spawned && /Failed to obtain profile data|does the account own minecraft|Microsoft sign-in failed/i.test(message)) {
        this.log('error', message)
        this.log('system', 'Use the Microsoft account that owns Minecraft: Java Edition, or switch Sign-in back to Offline if the server allows cracked clients.')
        const failed = this.bot
        this.bot = null
        this._connectSeq++
        try { failed?.quit('Sign-in failed') } catch {}
        this.setState('error')
        this.emit('status', this.getStatus())
        return
      }
      if (util.isAuthRequiredMessage(message) || util.isAntiBotMessage(message)) this._authKick = true
      const now = Date.now()
      if (message !== this._lastErrorMessage || now - this._lastErrorLogged > 5000) {
        this._lastErrorMessage = message
        this._lastErrorLogged = now
        this.log('error', message)
      }
      this.emit('status', this.getStatus())
    })

    bot.on('kicked', reason => {
      if (!isCurrent()) return
      const message = util.chatToString(reason) || 'Kicked from the server'
      this.runtime.lastError = message
      this._authKick = util.isAuthRequiredMessage(message) || util.isAntiBotMessage(message)
      this.log('error', `Kicked from the server: ${message}`)
      if (this._authKick) this.log('system', this.blockedHint(message))
      this.emitUpdate()
    })

    bot.on('end', reason => {
      if (!isCurrent()) return
      this.handleEnd(bot, reason)
    })

    bot.on('message', (message, position) => {
      if (!isCurrent()) return
      const text = util.chatToString(message)
      if (!text) return
      this.detectAuthMessage(text)
      if (position !== 'game_info' && position !== 'chat') this.log('chat', text)
    })

    bot.on('actionBar', message => {
      if (!isCurrent()) return
      const text = util.cleanText(message?.toString?.() || message || '', 300)
      this.stats.actionBar = text
    })

    bot.on('chat', (username, message) => {
      if (!isCurrent()) return
      const cleanName = util.cleanText(username, 32)
      const cleanMessage = this.redactSecrets(util.cleanText(message, 500))
      if (!cleanName || cleanName === bot.username) return
      this.emit('chat', { botId: this.config.id, username: cleanName, message: cleanMessage, time: new Date().toISOString() })
    })

    bot.on('death', () => {
      if (!isCurrent()) return
      this.log('system', 'The bot died.')
      this.setState(this.state)
      this.emitUpdate()
      if (this.config.autoPilot.autoRespawn) {
        setTimeout(() => {
          if (this.bot === bot && !bot.isAlive) {
            try {
              bot.respawn()
            } catch (error) {
              this.log('error', `Could not respawn: ${error.message}`)
            }
          }
        }, 800)
      } else {
        this.log('system', 'Auto respawn is off. Use the Respawn button when you are ready.')
      }
    })

    bot.on('respawn', () => {
      if (!isCurrent()) return
      this.log('system', 'Respawned.')
    })

    bot.on('health', () => {
      if (!isCurrent()) return
      this.stats.health = bot.health ?? null
      this.stats.food = bot.food ?? null
      this.stats.foodSaturation = bot.foodSaturation ?? null
      this.emit('status', this.getStatus())
    })

    bot.on('heldItemChanged', () => {
      if (!isCurrent()) return
      this.publishInventory(true)
    })

    bot.on('playerCollect', () => {
      if (!isCurrent()) return
      setTimeout(() => this.publishInventory(true), 250)
    })
  }

  onSpawn (bot) {
    if (this.bot !== bot) return
    const first = !this._firstSpawn
    this._firstSpawn = true
    this._spawned = true
    this.setState('online')
    this.runtime.version = bot.version
    this.runtime.username = bot.username
    this.runtime.reconnectAttempts = 0
    this.runtime.reconnectAt = null
    this.activity = 'Exploring the spawn point'
    this.stats = this.collectStats()
    this.log('system', `Spawned as ${bot.username} at ${this.stats.position ? `${this.stats.position.x}, ${this.stats.position.y}, ${this.stats.position.z}` : 'an unknown position'}.`)
    this.publishInventory(true)
    this.emitUpdate()
    if (!this.viewer) this.startViewer()
    this.startAutoTimer()
    this._nextAfkAt = 0
    if (first) {
      this.startAutoLogin()
      if (this.config.autoPilot.applySkin && (!this.config.autoPilot.autoLogin || !this.config.autoPilot.loginPassword)) {
        setTimeout(() => this.applySkinCommand(), 3000)
      }
    }
  }

  startAutoTimer () {
    clearInterval(this._autoTimer)
    this._autoTimer = setInterval(() => this.tickAutopilot(), 1000)
    this._autoTimer.unref?.()
  }

  handleEnd (bot, reason) {
    if (this.bot !== bot) return
    const authBlocked = this._authKick
    this._authKick = false
    this.bot = null
    this._spawned = false
    this._firstSpawn = false
    const reasonText = util.chatToString(reason)
    this.cleanupLiveConnection()
    this._authTimer = cancelTimer(this._authTimer)
    this.authState = 'idle'
    this.stats = { ...this.stats, uptimeSec: 0 }
    this.runtime.onlineSince = null
    this.activity = 'Offline'

    if (this.stopRequested) {
      this.log('system', 'Disconnected.')
      this.stopRequested = false
      this.setState('offline')
      this.emit('status', this.getStatus())
      return
    }

    if (reasonText) this.log('system', `Connection closed${reasonText && reasonText !== 'socketClosed' ? `: ${reasonText}` : '.'}`)
    else this.log('system', 'Connection closed.')
    this.emit('status', this.getStatus())

    if (this.config.autoPilot.autoReconnect && !authBlocked) {
      this.scheduleReconnect()
    } else {
      if (authBlocked && this.config.autoPilot.autoReconnect) {
        this.runtime.reconnectAt = null
        this.log('system', 'Auto reconnect paused — fix the sign-in or anti-bot issue above, then press Connect.')
      }
      this.setState(this.runtime.lastError ? 'error' : 'offline')
    }
  }

  scheduleReconnect () {
    if (this._destroyed || this.bot || this.stopRequested) return
    if (!this.config.autoPilot.autoReconnect) {
      this.setState(this.runtime.lastError ? 'error' : 'offline')
      return
    }
    this._reconnectTimer = cancelTimer(this._reconnectTimer)
    const attempt = this.runtime.reconnectAttempts++
    const base = Math.max(2, Number(this.config.autoPilot.reconnectDelaySec) || 5) * 1000
    const delay = Math.min(60000, Math.round(base * Math.pow(1.55, Math.min(attempt, 5))))
    this.runtime.reconnectAt = Date.now() + delay
    this.setState('reconnecting')
    this.log('system', `Reconnecting in ${Math.ceil(delay / 1000)}s (attempt ${this.runtime.reconnectAttempts}).`)
    this.emitUpdate()
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null
      if (this._destroyed || this.bot) return
      this.runtime.reconnectAt = null
      this.connect({ manual: false })
    }, delay)
    this._reconnectTimer.unref?.()
  }

  cleanupLiveConnection () {
    this.stopViewer()
    clearInterval(this._autoTimer)
    this._autoTimer = null
    this._afkReleaseTimer = cancelTimer(this._afkReleaseTimer)
    this.clearControls()
    if (this.bot?.pathfinder) {
      try {
        this.bot.pathfinder.stop()
      } catch {}
    }
    this._autoGoalType = null
    this._autoGoalKey = null
    this._spawned = false
  }

  async disconnect () {
    this._connectSeq++
    this.stopRequested = true
    this._reconnectTimer = cancelTimer(this._reconnectTimer)
    this._authTimer = cancelTimer(this._authTimer)
    this.runtime.reconnectAt = null
    this.cleanupLiveConnection()
    this.authState = 'idle'
    const bot = this.bot
    if (!bot) {
      this.setState('offline')
      this.activity = 'Offline'
      this.emitUpdate()
      this.stopRequested = false
      return { ok: true }
    }
    this.setState('stopping')
    this.log('system', 'Disconnecting…')
    try {
      bot.quit('Disconnected from MinePilot')
    } catch (error) {
      this.log('error', `Could not close the connection cleanly: ${error.message}`)
      this.bot = null
      this.setState('offline')
      this.stopRequested = false
    }
    return { ok: true }
  }

  async restart () {
    this.stopRequested = true
    this._reconnectTimer = cancelTimer(this._reconnectTimer)
    this._authTimer = cancelTimer(this._authTimer)
    this.cleanupLiveConnection()
    const bot = this.bot
    this.bot = null
    if (bot) {
      try {
        bot.quit('Restarting from MinePilot')
      } catch {}
    }
    this.setState('stopping')
    this.log('system', 'Restarting…')
    setTimeout(() => {
      if (this._destroyed) return
      this.stopRequested = false
      this.runtime.reconnectAttempts = 0
      this.connect({ manual: true })
    }, 350)
    return { ok: true }
  }

  destroy () {
    this._destroyed = true
    this._connectSeq++
    this.stopRequested = true
    this._reconnectTimer = cancelTimer(this._reconnectTimer)
    this._authTimer = cancelTimer(this._authTimer)
    clearInterval(this._statusTimer)
    this.cleanupLiveConnection()
    const bot = this.bot
    this.bot = null
    if (bot) {
      try {
        bot.quit('MinePilot bot was removed')
      } catch {}
    }
    this.removeAllListeners()
  }

  updateConfig (config, settings) {
    const previous = this.config
    this.config = config
    this.settings = settings
    this.viewerInfo.mode = config.viewer.mode
    if (config.autoPilot.loginPassword) this.addSecret(config.autoPilot.loginPassword)
    if (!config.autoPilot.autoReconnect && this.state === 'reconnecting') {
      this._reconnectTimer = cancelTimer(this._reconnectTimer)
      this.runtime.reconnectAt = null
      this.setState('offline')
      this.log('system', 'Auto reconnect was turned off.')
    }
    if (!config.autoPilot.autoDefend && !config.autoPilot.followPlayer && this._autoGoalType && this.bot?.pathfinder) {
      try {
        this.bot.pathfinder.setGoal(null)
      } catch {}
      this._autoGoalType = null
      this._autoGoalKey = null
      this.setActivity('Idle')
    }
    if (previous.viewer.mode !== config.viewer.mode && this.bot?.entity) {
      this.startViewer()
    }
    this.emitUpdate()
  }

  updateSettings (settings) {
    this.settings = settings
  }

  startAutoLogin () {
    this._authTimer = cancelTimer(this._authTimer)
    this._loginConfirmed = false
    this._skinApplied = false
    this._authAttempts = 0
    this._authNeedRegister = false
    const ap = this.config.autoPilot
    if (!ap.autoLogin || !ap.loginPassword) {
      this.authState = ap.autoLogin ? 'disabled' : 'idle'
      this.emit('status', this.getStatus())
      return
    }
    this.authState = 'waiting'
    this._authTimer = setTimeout(() => this.attemptAutoLogin(), Math.max(400, ap.loginDelayMs))
    this._authTimer.unref?.()
    this.emit('status', this.getStatus())
  }

  attemptAutoLogin () {
    this._authTimer = cancelTimer(this._authTimer)
    if (!this.bot || !this._spawned) return
    if (this._loginConfirmed) return
    if (this.stopRequested || this._destroyed) return
    const ap = this.config.autoPilot
    if (!ap.autoLogin || !ap.loginPassword) {
      this.authState = 'idle'
      return
    }
    if (this._authAttempts >= ap.authAttempts) {
      this.authState = 'failed'
      this.log('warn', 'Auto login finished without a confirmation from the server. If you still need to log in, send /login from the console.')
      this.emit('status', this.getStatus())
      return
    }
    this._authAttempts++
    this.authState = 'pending'
    const type = this._authNeedRegister && ap.registerEnabled ? 'register' : 'login'
    if (type === 'register') this._authNeedRegister = false
    this.sendAuth(type, ap.loginPassword, { automatic: true }).catch(error => {
      this.log('warn', `Auto ${type} failed: ${error.message}`)
    })
    this._authTimer = setTimeout(() => this.attemptAutoLogin(), 4000)
    this._authTimer.unref?.()
    this.emit('status', this.getStatus())
  }

  detectAuthMessage (message) {
    const text = util.cleanText(message)
    if (!text) return
    const success = !/not (?:logged|log)/i.test(text) && SUCCESS_PATTERNS.some(pattern => pattern.test(text))
    if (success) {
      this._loginConfirmed = true
      this._authTimer = cancelTimer(this._authTimer)
      const wasWaiting = this.authState !== 'confirmed'
      this.authState = 'confirmed'
      if (wasWaiting) this.log('system', 'Server login confirmed.')
      this.applySkinCommand()
      this.emit('status', this.getStatus())
      return
    }
    if (REGISTER_PROMPTS.some(pattern => pattern.test(text))) {
      this._authNeedRegister = true
      if (!this._loginConfirmed && this.config.autoPilot.autoLogin && this.config.autoPilot.registerEnabled && !this._authTimer) {
        this._authTimer = setTimeout(() => this.attemptAutoLogin(), 800)
        this._authTimer.unref?.()
      }
    } else if (LOGIN_PROMPTS.some(pattern => pattern.test(text))) {
      if (!this._loginConfirmed) this._authNeedRegister = false
    }
  }

  applySkinCommand () {
    const ap = this.config.autoPilot
    if (!ap.applySkin || this._skinApplied || !this.bot) return
    this._skinApplied = true
    const target = this.config.skin.type === 'username' ? this.config.skin.value : (this.config.skin.type === 'url' ? this.config.skin.value : this.config.name)
    const command = util.makeTemplate(ap.skinCommand, { skin: target, username: this.config.name })
    if (!command) return
    setTimeout(() => {
      if (!this.bot) return
      this.sendChat(command).catch(() => {})
    }, 1200)
  }

  startViewer () {
    const bot = this.bot
    if (!bot || !bot.entity) {
      this.viewerInfo = { ...this.viewerInfo, ready: false }
      this.emitUpdate()
      return
    }
    const generation = ++this._viewerGeneration
    const oldViewer = this.viewer
    this.viewer = null
    this.viewerInfo = { ...this.viewerInfo, ready: false, mode: this.config.viewer.mode, updatedAt: new Date().toISOString() }
    this.emitUpdate()
    if (oldViewer) {
      oldViewer.close().catch(() => {})
    }

    if (!supportsVersion(bot.version)) {
      const reason = `The 3D viewer does not have terrain assets for Minecraft ${bot.version}. Use a supported version or watch the stats and console instead.`
      this.viewerInfo = {
        supported: false,
        ready: false,
        mode: this.config.viewer.mode,
        url: null,
        reason,
        updatedAt: new Date().toISOString()
      }
      this.log('warn', `Live 3D view is unavailable for Minecraft ${bot.version}.`)
      this.emitUpdate()
      return
    }

    createViewer(bot, {
      prefix: `/viewer/${this.config.id}`,
      firstPerson: this.config.viewer.mode === 'first',
      viewDistance: this.config.viewer.distance
    }).then(viewer => {
      if (this._destroyed || this.bot !== bot || generation !== this._viewerGeneration) {
        viewer.close().catch(() => {})
        return
      }
      this.viewer = viewer
      this.viewerInfo = {
        supported: true,
        ready: true,
        mode: this.config.viewer.mode,
        url: `/viewer/${this.config.id}/`,
        reason: null,
        updatedAt: new Date().toISOString()
      }
      this.emit('viewer', this.viewerInfo)
      this.emitUpdate()
    }).catch(error => {
      if (generation !== this._viewerGeneration) return
      this.viewerInfo = {
        supported: false,
        ready: false,
        mode: this.config.viewer.mode,
        url: null,
        reason: util.cleanText(error.message, 300),
        updatedAt: new Date().toISOString()
      }
      this.log('error', `Could not start the live view: ${error.message}`)
      this.emitUpdate()
    })
  }

  stopViewer () {
    this._viewerGeneration++
    const viewer = this.viewer
    this.viewer = null
    if (viewer) viewer.close().catch(() => {})
    this.viewerInfo = {
      ...this.viewerInfo,
      ready: false,
      url: null,
      updatedAt: new Date().toISOString()
    }
    this.emitUpdate()
  }

  async setViewMode (mode) {
    if (!['first', 'third'].includes(mode)) throw new Error('View mode must be first or third')
    if (this.config.viewer.mode === mode) return { ok: true }
    this.config.viewer.mode = mode
    this.viewerInfo.mode = mode
    this.emitUpdate()
    if (this.bot?.entity) this.startViewer()
    return { ok: true }
  }

  setControl (name, value) {
    if (!CONTROLS.includes(name)) throw new Error('Unknown control')
    if (!this.bot || this.state !== 'online') return
    if (value) this.markManual()
    this.bot.setControlState(name, Boolean(value))
  }

  clearControls () {
    if (!this.bot) return
    for (const name of CONTROLS) {
      try {
        this.bot.setControlState(name, false)
      } catch {}
    }
  }

  lookDelta (dx, dy, sensitivity = 0.0022) {
    if (!this.bot || this.state !== 'online') return
    const sens = util.clamp(Number(sensitivity) || 0.0022, 0.0005, 0.015)
    const x = util.clamp(Number(dx) || 0, -600, 600)
    const y = util.clamp(Number(dy) || 0, -600, 600)
    this.markManual()
    const yaw = this.bot.entity.yaw - x * sens
    const pitch = util.clamp(this.bot.entity.pitch - y * sens, -1.54, 1.54)
    this.bot.look(yaw, pitch, true).catch(() => {})
  }

  async sendChat (text) {
    if (!this.bot || this.state !== 'online') throw new Error('The bot is not online')
    const message = String(text ?? '').replace(/[\r\n]+/g, ' ').trim()
    if (!message) throw new Error('Message is empty')
    if (message.length > 1000) throw new Error('Message is too long')
    const authMatch = message.match(/^\/(?:login|register|reg|l)\s+(.+)$/i)
    if (authMatch) {
      for (const token of authMatch[1].split(/\s+/)) {
        if (token && !/^[{}<>]+$/.test(token)) this.addSecret(token)
      }
    }
    this.bot.chat(message)
    this.log('sent', util.maskCommand(message))
    return { ok: true }
  }

  async sendAuth (type, password, { automatic = false } = {}) {
    if (!this.bot || this.state !== 'online') throw new Error('The bot is not online yet')
    const pass = String(password ?? '')
    if (!pass) throw new Error('Enter the server password')
    this.addSecret(pass)
    const ap = this.config.autoPilot
    const template = type === 'register' ? ap.registerCommand : ap.loginCommand
    let command = util.makeTemplate(template, {
      password: pass,
      password2: pass,
      password_confirm: pass,
      username: this.config.name
    })
    if (!command) throw new Error('That auth command template is empty')
    if (!command.startsWith('/')) command = '/' + command
    if (!automatic) {
      this.markManual()
      this.authState = 'waiting'
      this._authTimer = cancelTimer(this._authTimer)
    }
    this.bot.chat(command)
    this.log('sent', util.maskCommand(command))
    if (!automatic) {
      this.authState = 'waiting'
      this._authTimer = cancelTimer(this._authTimer)
    }
    this.emit('status', this.getStatus())
    return { ok: true }
  }

  async runAction (action, data = {}) {
    if (!this.bot || this.state !== 'online') throw new Error('The bot is not online')
    const bot = this.bot
    switch (action) {
      case 'attack': {
        this.markManual()
        const entity = bot.entityAtCursor(3.5)
        if (entity && entity !== bot.entity) {
          bot.attack(entity)
          return { ok: true, action: 'attack', target: entity.name || entity.username || 'entity' }
        }
        const block = bot.blockAtCursor(5)
        if (block) {
          if (!block.diggable) return { ok: false, message: 'That block cannot be mined' }
          try {
            const tool = bot.pathfinder?.bestHarvestTool?.(block)
            if (tool) await bot.equip(tool, 'hand')
          } catch {}
          bot.dig(block).catch(error => {
            if (!/not digging|block update/i.test(error.message)) this.log('system', `Mining stopped: ${error.message}`)
          })
          return { ok: true, action: 'dig' }
        }
        bot.swingArm()
        return { ok: true, action: 'swing' }
      }
      case 'use': {
        this.markManual()
        const entity = bot.entityAtCursor(3.2)
        if (entity && entity !== bot.entity) {
          bot.useOn(entity)
          return { ok: true, action: 'use-entity' }
        }
        const block = bot.blockAtCursor(5)
        if (block) {
          await bot.activateBlock(block, block.face).catch(() => {})
          return { ok: true, action: 'use-block' }
        }
        if (bot.heldItem) {
          bot.activateItem()
          return { ok: true, action: 'use-item' }
        }
        bot.swingArm()
        return { ok: true, action: 'swing' }
      }
      case 'jump': {
        this.markManual()
        bot.setControlState('jump', true)
        this._afkReleaseTimer = cancelTimer(this._afkReleaseTimer)
        this._afkReleaseTimer = setTimeout(() => {
          try { bot.setControlState('jump', false) } catch {}
        }, 260)
        this._afkReleaseTimer.unref?.()
        return { ok: true }
      }
      case 'drop': {
        if (!bot.heldItem) throw new Error('There is no held item to drop')
        const item = bot.heldItem
        await bot.tossStack(item)
        return { ok: true, item: item.name }
      }
      case 'respawn': {
        if (bot.isAlive) throw new Error('The bot is still alive')
        bot.respawn()
        return { ok: true }
      }
      case 'stop': {
        this.clearControls()
        if (bot.pathfinder) bot.pathfinder.setGoal(null)
        this._autoGoalType = null
        this._autoGoalKey = null
        this.setActivity('Idle')
        return { ok: true }
      }
      case 'selectSlot': {
        const slot = Number(data.slot)
        if (!Number.isInteger(slot) || slot < 0 || slot > 8) throw new Error('Hotbar slot must be between 1 and 9')
        bot.setQuickBarSlot(slot)
        this.publishInventory(true)
        return { ok: true, heldSlot: slot }
      }
      case 'lookAt': {
        if (!data.position) throw new Error('A look target is required')
        this.markManual()
        const { x, y, z } = data.position
        await bot.lookAt(bot.entity.position.offset(Number(x) - bot.entity.position.x, Number(y) - bot.entity.position.y, Number(z) - bot.entity.position.z), true)
        return { ok: true }
      }
      default:
        throw new Error('Unknown action')
    }
  }

  tickStatus () {
    if (this._destroyed) return
    if (!this.bot || !this._spawned) return
    try {
      this.stats = this.collectStats()
      this.publishInventory(false)
      this.emit('status', this.getStatus())
    } catch (error) {
      this.log('system', `Status update failed: ${error.message}`)
    }
  }

  collectStats () {
    const bot = this.bot
    if (!bot) return this.stats
    const position = bot.entity?.position
    const held = itemJson(bot.heldItem)
    const game = bot.game || {}
    const dimension = game.dimension || game.dimensionName || game.worldName || null
    const xp = bot.experience
      ? {
          level: bot.experience.level ?? 0,
          points: bot.experience.points ?? 0,
          progress: bot.experience.progress ?? 0
        }
      : null
    const timeOfDay = bot.time?.timeOfDay ?? bot.time?.time ?? null
    return {
      health: bot.health ?? null,
      food: bot.food ?? null,
      foodSaturation: bot.foodSaturation ?? null,
      position: position ? { x: util.round(position.x), y: util.round(position.y), z: util.round(position.z) } : null,
      yaw: bot.entity?.yaw ?? null,
      pitch: bot.entity?.pitch ?? null,
      dimension,
      gameMode: game.gameMode || null,
      ping: bot.player?.ping ?? null,
      playerCount: bot.players ? Object.keys(bot.players).length : null,
      xp,
      heldItem: held,
      heldSlot: bot.quickBarSlot ?? 0,
      timeOfDay,
      weather: bot.isRaining ? 'rain' : (bot.thunderState ? 'thunder' : 'clear'),
      entityCount: bot.entities ? Object.keys(bot.entities).length : 0,
      uptimeSec: this.runtime.onlineSince ? Math.round((Date.now() - this.runtime.onlineSince) / 1000) : 0,
      actionBar: this.stats.actionBar || ''
    }
  }

  publishInventory (force = false) {
    const bot = this.bot
    if (!bot || !bot.inventory) return
    const rawSlots = bot.inventory.slots || []
    const slots = Array.from({ length: 46 }, (_, index) => itemJson(rawSlots[index]))
    const hotbar = Array.from({ length: 9 }, (_, index) => itemJson(rawSlots[36 + index]))
    const armor = Array.from({ length: 4 }, (_, index) => itemJson(rawSlots[5 + index]))
    const offhand = itemJson(rawSlots[45])
    const heldSlot = bot.quickBarSlot ?? 0
    const fingerprint = JSON.stringify({ slots, heldSlot })
    this.inventory = { hotbar, slots, armor, offhand, heldSlot }
    this.stats.heldItem = hotbar[heldSlot] || null
    this.stats.heldSlot = heldSlot
    if (force || fingerprint !== this._inventoryFingerprint) {
      this._inventoryFingerprint = fingerprint
      this.emit('inventory', this.inventory)
    }
  }

  tickAutopilot () {
    const bot = this.bot
    if (!bot || !this._spawned || this.state !== 'online') return
    const ap = this.config.autoPilot
    const now = Date.now()
    if (ap.autoEat) this.tickEat(bot)
    if (ap.antiAfk) this.tickAntiAfk(bot, now)
    if (ap.autoDefend || ap.followPlayer) this.tickFollowAndDefend(bot, now)
    if (!ap.autoDefend && !ap.followPlayer && this._autoGoalType) {
      try { bot.pathfinder?.setGoal(null) } catch {}
      this._autoGoalType = null
      this._autoGoalKey = null
      if (this.activity !== 'Manual control') this.setActivity('Idle')
    }
  }

  tickEat (bot) {
    if (this._eating || bot.usingHeldItem) return
    const threshold = Number(this.config.autoPilot.eatThreshold) || 18
    if (bot.food === null || bot.food === undefined || bot.food >= threshold) return
    if (bot.game?.gameMode === 'creative') return
    const foods = bot.inventory.items()
      .map(item => ({ item, info: bot.registry.foodsByName?.[item.name] }))
      .filter(entry => entry.info && !HARMFUL_FOODS.has(entry.item.name))
    if (!foods.length) return
    foods.sort((a, b) => (b.info.effectiveQuality || b.info.foodPoints || 0) - (a.info.effectiveQuality || a.info.foodPoints || 0))
    const { item, info } = foods[0]
    this._eating = true
    this.log('system', `Food is low — eating ${info.displayName || item.name}.`)
    ;(async () => {
      try {
        await bot.equip(item, 'hand')
        await bot.consume()
      } catch (error) {
        if (!/full|consume|not/i.test(error.message)) this.log('system', `Could not eat: ${error.message}`)
      } finally {
        this._eating = false
      }
    })()
  }

  tickAntiAfk (bot, now) {
    if (!this._nextAfkAt) {
      this._nextAfkAt = now + (Number(this.config.autoPilot.antiAfkIntervalSec) || 35) * 1000
      return
    }
    if (now < this._nextAfkAt) return
    const base = (Number(this.config.autoPilot.antiAfkIntervalSec) || 35) * 1000
    this._nextAfkAt = now + Math.round(base * (0.75 + Math.random() * 0.5))
    if (this.isRecentlyManual(4000) || !bot.isAlive) return
    if (this._autoGoalType) return
    const choice = Math.floor(Math.random() * 3)
    if (choice === 0) {
      try {
        bot.setControlState('jump', true)
        this._afkReleaseTimer = setTimeout(() => {
          try { bot.setControlState('jump', false) } catch {}
        }, 240)
        this._afkReleaseTimer.unref?.()
      } catch {}
    } else {
      const yaw = bot.entity.yaw + (Math.random() - 0.5) * 0.8
      const pitch = util.clamp(bot.entity.pitch + (Math.random() - 0.5) * 0.25, -1.2, 1.2)
      bot.look(yaw, pitch, true).catch(() => {})
    }
    if (choice === 2) {
      try {
        bot.setControlState('sneak', true)
        this._afkReleaseTimer = setTimeout(() => {
          try { bot.setControlState('sneak', false) } catch {}
        }, 650)
        this._afkReleaseTimer.unref?.()
      } catch {}
    }
  }

  tickFollowAndDefend (bot, now) {
    if (this.isRecentlyManual(2500) || !bot.isAlive) return
    if (!bot.pathfinder) return
    const ap = this.config.autoPilot
    let target = null
    let mode = null

    if (ap.autoDefend) {
      const radius = Number(ap.defendRadius) || 7
      const hostiles = Object.values(bot.entities)
        .filter(entity => entity && entity !== bot.entity && entity.isValid !== false && entity.type === 'hostile' && entity.position && bot.entity.position.distanceTo(entity.position) <= radius)
        .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))
      if (hostiles.length) {
        target = hostiles[0]
        mode = 'defend'
      }
    }

    if (!target && ap.followPlayer) {
      let playerName = ap.followPlayer.trim()
      if (playerName.toLowerCase() === 'nearest') {
        const players = Object.values(bot.players || {})
          .map(player => player.entity)
          .filter(entity => entity && entity !== bot.entity && entity.username && entity.username !== bot.username)
          .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))
        target = players[0] || null
      } else {
        const match = Object.keys(bot.players || {}).find(name => name.toLowerCase() === playerName.toLowerCase())
        target = match ? bot.players[match]?.entity : null
      }
      if (target) mode = 'follow'
    }

    if (!target) {
      if (this._autoGoalType) {
        try { bot.pathfinder.setGoal(null) } catch {}
        this._autoGoalType = null
        this._autoGoalKey = null
        this.setActivity('Idle')
      }
      return
    }

    const distance = bot.entity.position.distanceTo(target.position)
    const key = `${mode}:${target.id || target.username || target.name}`
    const desiredRange = mode === 'defend' ? 2.4 : Math.max(2, Number(ap.followDistance) || 3)
    if (mode === 'defend' && distance <= 3.4) {
      try { bot.pathfinder.setGoal(null) } catch {}
      this._autoGoalType = null
      this._autoGoalKey = null
      if (now - this._lastAttackAt > 650) {
        this._lastAttackAt = now
        try {
          bot.lookAt(target.position.offset(0, (target.height || 1.6) * 0.8, 0), true)
          bot.attack(target)
        } catch {}
      }
      this.setActivity(`Defending against ${target.displayName || target.name || 'a hostile mob'}`)
      return
    }

    if (this._autoGoalKey !== key || this._autoGoalType !== mode) {
      this._autoGoalKey = key
      this._autoGoalType = mode
      try {
        bot.pathfinder.setGoal(new goals.GoalFollow(target, desiredRange), true)
      } catch (error) {
        this.log('system', `Pathfinding could not start: ${error.message}`)
      }
    }
    if (mode === 'defend') {
      this.setActivity(`Defending against ${target.displayName || target.name || 'a hostile mob'}`)
    } else {
      this.setActivity(`Following ${target.username || ap.followPlayer}`)
    }
  }
}

module.exports = { BotInstance, CONTROLS }
