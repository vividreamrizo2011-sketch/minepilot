'use strict'

const { BotInstance } = require('./botInstance')
const { normalizeBot } = require('./store')
const util = require('./util')

class BotManager {
  constructor ({ store, root, log = console.log }) {
    this.store = store
    this.root = root
    this.log = log
    this.instances = new Map()
    this.io = null

    for (const config of store.listBots()) {
      this.mount(config)
    }
  }

  attach (io) {
    this.io = io
  }

  mount (config) {
    const instance = new BotInstance({
      config,
      settings: this.store.getSettings(),
      root: this.root,
      store: this.store,
      manager: this
    })
    instance.on('update', bot => this.emit('bot:update', bot.getPublic()))
    instance.on('status', status => this.emit('bot:status', { botId: instance.config.id, status }))
    instance.on('log', entry => this.emit('bot:log', entry))
    instance.on('chat', message => this.emit('bot:chat', message))
    instance.on('inventory', inventory => this.emit('bot:inventory', { botId: instance.config.id, inventory }))
    instance.on('msa', data => this.emit('bot:msa', data))
    instance.on('viewer', viewer => this.emit('bot:viewer', { botId: instance.config.id, viewer }))
    this.instances.set(config.id, instance)
    return instance
  }

  emit (event, payload) {
    if (this.io) this.io.emit(event, payload)
  }

  getPublicBots () {
    return this.store.listBots().map(config => {
      const instance = this.instances.get(config.id)
      return instance ? instance.getPublic() : { ...config, status: { state: 'offline' } }
    })
  }

  getPublicState () {
    return {
      bots: this.getPublicBots(),
      settings: this.store.getSettings(),
      logs: Object.fromEntries([...this.instances.entries()].map(([id, instance]) => [id, instance.getLogs(150)])),
      meta: {
        name: 'MinePilot',
        version: require('../package.json').version,
        node: process.version,
        uptimeSec: Math.round(process.uptime())
      }
    }
  }

  instance (id) {
    const instance = this.instances.get(id)
    if (!instance) {
      const error = new Error('That bot no longer exists')
      error.status = 404
      throw error
    }
    return instance
  }

  broadcastList () {
    this.emit('bots:list', this.getPublicBots())
  }

  createBot (input) {
    const config = this.store.addBot(normalizeBot(input))
    this.mount(config)
    this.log(`[bots] Created ${config.name} (${config.id})`)
    this.broadcastList()
    return this.instance(config.id).getPublic()
  }

  updateBot (id, patch) {
    const existing = this.store.getBot(id)
    if (!existing) this.instance(id)
    const updated = this.store.updateBot(id, patch)
    if (!updated) this.instance(id)
    const instance = this.instance(id)
    instance.updateConfig(updated, this.store.getSettings())
    instance.emitUpdate()
    this.broadcastList()
    return instance.getPublic()
  }

  async removeBot (id) {
    const instance = this.instances.get(id)
    if (instance) {
      instance.destroy()
      this.instances.delete(id)
    }
    const removed = this.store.removeBot(id)
    if (!removed) {
      const error = new Error('That bot no longer exists')
      error.status = 404
      throw error
    }
    this.log(`[bots] Removed ${removed.name} (${removed.id})`)
    this.broadcastList()
    return { ok: true }
  }

  updateSettings (patch) {
    const settings = this.store.updateSettings(patch)
    for (const instance of this.instances.values()) instance.updateSettings(settings)
    this.emit('settings', settings)
    this.broadcastList()
    return settings
  }

  async connect (id) {
    return this.instance(id).connect({ manual: true })
  }

  async disconnect (id) {
    return this.instance(id).disconnect()
  }

  async restart (id) {
    return this.instance(id).restart()
  }

  async action (id, action, data) {
    return this.instance(id).runAction(action, data)
  }

  async chat (id, message) {
    return this.instance(id).sendChat(message)
  }

  async auth (id, type, password) {
    const instance = this.instance(id)
    const result = await instance.sendAuth(type, password, { automatic: false })
    if (type === 'login' || type === 'register') {
      instance._loginConfirmed = false
      instance._authAttempts = 0
    }
    return result
  }

  control (id, name, value) {
    this.instance(id).setControl(name, value)
    return { ok: true }
  }

  look (id, dx, dy, sensitivity) {
    this.instance(id).lookDelta(dx, dy, sensitivity)
    return { ok: true }
  }

  async setViewMode (id, mode) {
    const instance = this.instance(id)
    const result = await instance.setViewMode(mode)
    this.store.updateBot(id, { viewer: { mode } })
    instance.updateConfig(this.store.getBot(id), this.store.getSettings())
    this.broadcastList()
    return result
  }

  async setProxy (id, proxy) {
    return this.updateBot(id, { proxy })
  }

  async stopAll () {
    const tasks = []
    for (const instance of this.instances.values()) {
      tasks.push(Promise.resolve(instance.disconnect()).catch(() => {}))
    }
    await Promise.allSettled(tasks)
  }

  resumeOnStart () {
    if (!this.store.getSettings().resumeOnStart) return
    for (const instance of this.instances.values()) {
      if (!instance.config.host) continue
      setTimeout(() => {
        if (!instance.bot && !instance._destroyed) instance.connect({ manual: true }).catch(() => {})
      }, 600)
    }
  }

  lookupViewerTarget (botId) {
    const instance = this.instances.get(botId)
    if (!instance || !instance.viewer) return null
    return instance.viewer.port
  }

  summary () {
    return util.cleanText(`MinePilot running with ${this.instances.size} bot${this.instances.size === 1 ? '' : 's'}`)
  }
}

module.exports = { BotManager }
