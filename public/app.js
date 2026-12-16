'use strict'

/* MinePilot dashboard client */

const $ = selector => document.querySelector(selector)
const $$ = selector => Array.from(document.querySelectorAll(selector))

const socket = io({ transports: ['websocket', 'polling'] })

const state = {
  bots: [],
  settings: {},
  logs: new Map(),
  activeId: localStorage.getItem('minepilot:active') || null,
  tab: 'all',
  autoscroll: true,
  controlMode: localStorage.getItem('minepilot:control') !== '0',
  inventoryAll: false,
  viewerKey: '',
  viewerTimer: null,
  locked: false,
  moving: { forward: false, back: false, left: false, right: false, jump: false, sneak: false, sprint: false },
  editor: null,
  versions: null,
  autoSig: null,
  selectedOnce: false,
  headerSkinKey: ''
}

const STATUS_LABEL = {
  offline: 'Offline',
  connecting: 'Connecting',
  online: 'Online',
  reconnecting: 'Reconnecting',
  stopping: 'Stopping',
  error: 'Error'
}

const STATUS_ICON = {
  online: 'stop',
  connecting: 'stop',
  reconnecting: 'stop',
  stopping: 'stop',
  offline: 'play',
  error: 'play'
}

/* ------------------------------------------------------------------ icons */

const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.64 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  restart: '<path d="M3 11a9 9 0 1 1 3 6.7"/><path d="M3 4v7h7"/>',
  play: '<path d="M7 4.5v15l12-7.5Z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none"/>',
  monitor: '<rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8 21h8M12 16.5V21"/>',
  activity: '<path d="M3 12h3.5l2.5-6 4 12 2.5-6H21"/>',
  gamepad: '<path d="M6.5 7.5h11a4 4 0 0 1 3.9 4.9l-.8 3.8a2.6 2.6 0 0 1-4.5 1.1L14.5 15h-5l-1.6 2.3a2.6 2.6 0 0 1-4.5-1.1l-.8-3.8a4 4 0 0 1 3.9-4.9Z"/><path d="M8 10v3M6.5 11.5h3M16 10.5h.01M18 12.5h.01"/>',
  bolt: '<path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12Z"/>',
  backpack: '<path d="M8 7V5a4 4 0 0 1 8 0v2"/><rect x="4.5" y="7" width="15" height="14" rx="3"/><path d="M8 13h8M8 17h5"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0 1 12 6.6 4.5 4.5 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z"/>',
  drumstick: '<path d="M15.5 3.5a4.5 4.5 0 0 1 2.8 7.9c-.7.6-1.6 1-2.6 1.1l-4.1 4.1a3.4 3.4 0 1 1-4.8-4.8l4.1-4.1c.1-1 .5-1.9 1.1-2.6a4.5 4.5 0 0 1 3.5-1.6Z"/><path d="M5.5 18.5 4 20"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  pickaxe: '<path d="M14 3c3.5.7 6 3.2 7 7l-3 1c-.8-2-2.2-3.4-4-4Z"/><path d="m13 9 8 8-4 4-8-8Z"/><path d="m9 13-5.5 5.5a1.8 1.8 0 0 0 2.5 2.5L11.5 15"/>',
  sword: '<path d="M14.5 3H21v6.5L11 19.5 8 16.5Z"/><path d="m5 15 4 4M3 21l3-3M8.5 12.5l3 3"/>',
  hand: '<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v6m0-3a1.5 1.5 0 0 1 3 0v5.5a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.4L4.5 14a1.7 1.7 0 0 1 2.9-1.7L8 14"/>',
  up: '<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>',
  down: '<path d="M12 5v14M5.5 12.5 12 19l6.5-6.5"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-2.6-6.3"/><path d="M21 3v6h-6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 6.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l2 2M14 9l2 2"/>',
  login: '<path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/><path d="M10 8l4 4-4 4M14 12H3"/>',
  send: '<path d="M21 3 10.5 13.5M21 3l-6.8 18-3.7-7.5L3 10.1Z"/>',
  external: '<path d="M14 3h7v7M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.5 3.2 7.6 7.5 9.5 4.3-1.9 7.5-5 7.5-9.5V6Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  alert: '<path d="M12 3 2.5 20h19Z"/><path d="M12 9v5M12 17h.01"/>',
  menu: '<path d="M3.5 7h17M3.5 12h17M3.5 17h17"/>',
  maximize: '<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/>',
  refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M21 3v6h-6"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  flask: '<path d="M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.4 2h11.2A1.5 1.5 0 0 0 19 19l-5-10V3"/><path d="M7.5 14h9"/>',
  cube: '<path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4Z"/><path d="m4.2 7.5 7.8 4.5 7.8-4.5M12 12v9"/>',
  apple: '<path d="M12 8c-4-2.5-7.5.2-7.5 4.8C4.5 17.5 8 21 12 21s7.5-3.5 7.5-8.2C19.5 8.2 16 5.5 12 8Z"/><path d="M12 8c.2-2.5 1.6-4.2 4-4.8"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>'
}

function icon (name, cls = '') {
  const body = ICONS[name] || ICONS.cube
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}

/* ----------------------------------------------------------------- utils */

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

function fmtClock (iso) {
  const date = iso ? new Date(iso) : new Date()
  return date.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function fmtUptime (seconds) {
  const total = Math.max(0, Number(seconds) || 0)
  if (total < 60) return `${total}s`
  const mins = Math.floor(total / 60)
  if (mins < 60) return `${mins}m ${total % 60}s`
  const hours = Math.floor(mins / 60)
  return `${hours}h ${mins % 60}m`
}

function fmtNumber (value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—'
  return Number(value).toFixed(digits).replace(/\.0$/, '')
}

function dimensionLabel (dimension) {
  if (!dimension) return '—'
  const clean = String(dimension).replace(/^minecraft:/, '')
  const map = { overworld: 'Overworld', the_nether: 'Nether', the_end: 'The End' }
  if (map[clean]) return map[clean]
  return clean.split('_').map(word => word ? word[0].toUpperCase() + word.slice(1) : '').join(' ')
}

async function api (path, options = {}) {
  const response = await fetch(path, {
    headers: options.body instanceof FormData ? {} : { 'content-type': 'application/json' },
    ...options,
    body: options.body instanceof FormData ? options.body : options.body !== undefined ? JSON.stringify(options.body) : undefined
  })
  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.error || `Request failed (${response.status})`)
  }
  return payload
}

function toast (message, kind = 'ok') {
  const stack = $('#toastStack')
  const node = document.createElement('div')
  node.className = `toast ${kind === 'ok' ? '' : kind}`
  const glyph = kind === 'error' ? 'alert' : kind === 'warn' ? 'alert' : 'check'
  node.innerHTML = `<span class="toast-icon">${icon(glyph)}</span><p>${esc(message)}</p><button class="toast-close" aria-label="Dismiss">×</button>`
  node.querySelector('.toast-close').addEventListener('click', () => dismiss())
  stack.appendChild(node)
  const dismiss = () => {
    node.classList.add('out')
    setTimeout(() => node.remove(), 220)
  }
  setTimeout(dismiss, kind === 'error' ? 7000 : 3800)
}

function activeBot () {
  return state.bots.find(bot => bot.id === state.activeId) || null
}

function setButton (button, iconName, label) {
  if (!button) return
  button.innerHTML = `${icon(iconName)}<span>${esc(label)}</span>`
}

function isTyping () {
  const el = document.activeElement
  if (!el) return false
  return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable
}

/* --------------------------------------------------------------- skin art */

const skinImages = new Map()

function loadSkinImage (url) {
  if (!url) return Promise.resolve(null)
  if (skinImages.has(url)) return skinImages.get(url)
  const promise = new Promise(resolve => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = url
  })
  skinImages.set(url, promise)
  return promise
}

function defaultPartColors () {
  return {
    skin: '#d3a17a',
    skinShade: '#b9855f',
    hair: '#3b2b20',
    hairLight: '#54402d',
    shirt: '#2f9184',
    shirtShade: '#237469',
    pants: '#3d5d95',
    pantsShade: '#314c7c',
    shoe: '#2a2f39',
    eye: '#2e5fa3',
    mouth: '#8f5a43'
  }
}

function drawDefaultCharacter (ctx, left, top, unit) {
  const c = defaultPartColors()
  const px = (x, y, w, h, color) => {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(left + x * unit), Math.round(top + y * unit), Math.ceil(w * unit), Math.ceil(h * unit))
  }
  // legs
  px(4, 20, 4, 12, c.pants)
  px(8, 20, 4, 12, c.pantsShade)
  px(4, 30, 4, 2, c.shoe)
  px(8, 30, 4, 2, c.shoe)
  // arms
  px(0, 8, 4, 5, c.shirt)
  px(12, 8, 4, 5, c.shirtShade)
  px(0, 13, 4, 7, c.skin)
  px(12, 13, 4, 7, c.skinShade)
  // body
  px(4, 8, 8, 12, c.shirt)
  px(10, 8, 2, 12, c.shirtShade)
  px(4, 18, 8, 2, '#28675f')
  // head
  px(4, 0, 8, 8, c.skin)
  px(10, 0, 2, 8, c.skinShade)
  px(4, 0, 8, 2, c.hair)
  px(4, 0, 1.6, 5, c.hair)
  px(2, 0, 1, 3, c.hairLight)
  px(11, 0, 1, 5, c.hair)
  // face
  px(5.6, 3.4, 1.3, 1.3, '#f4f7f9')
  px(9.1, 3.4, 1.3, 1.3, '#f4f7f9')
  px(6.1, 3.7, 0.8, 0.8, c.eye)
  px(9.5, 3.7, 0.8, 0.8, c.eye)
  px(6.8, 5.5, 2.4, 0.45, c.mouth)
  px(6, 6.5, 0.7, 0.7, '#c18e6b')
}

function drawDefaultHead (ctx, left, top, unit) {
  const c = defaultPartColors()
  ctx.fillStyle = c.skin
  ctx.fillRect(left, top, 8 * unit, 8 * unit)
  ctx.fillStyle = c.skinShade
  ctx.fillRect(left + 6 * unit, top, 2 * unit, 8 * unit)
  ctx.fillStyle = c.hair
  ctx.fillRect(left, top, 8 * unit, 2 * unit)
  ctx.fillRect(left, top, 1.6 * unit, 5 * unit)
  ctx.fillRect(left + 6.6 * unit, top, 1.4 * unit, 5 * unit)
  ctx.fillStyle = '#f4f7f9'
  ctx.fillRect(left + 1.6 * unit, top + 3.4 * unit, 1.4 * unit, 1.4 * unit)
  ctx.fillRect(left + 5 * unit, top + 3.4 * unit, 1.4 * unit, 1.4 * unit)
  ctx.fillStyle = c.eye
  ctx.fillRect(left + 2.1 * unit, top + 3.7 * unit, 0.8 * unit, 0.8 * unit)
  ctx.fillRect(left + 5.5 * unit, top + 3.7 * unit, 0.8 * unit, 0.8 * unit)
  ctx.fillStyle = c.mouth
  ctx.fillRect(left + 2.8 * unit, top + 5.5 * unit, 2.4 * unit, 0.5 * unit)
}

function drawImageRegion (ctx, image, sx, sy, sw, sh, dx, dy, dw, dh, mirror = false) {
  if (!image) return
  ctx.save()
  ctx.imageSmoothingEnabled = false
  if (mirror) {
    ctx.translate(dx + dw, dy)
    ctx.scale(-1, 1)
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, dw, dh)
  } else {
    ctx.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh)
  }
  ctx.restore()
}

function drawSkinCharacter (canvas, skin) {
  const ctx = canvas.getContext('2d')
  const W = canvas.width
  const H = canvas.height
  ctx.clearRect(0, 0, W, H)
  const unit = Math.max(3, Math.floor(Math.min(W / 18, H / 35)))
  const left = W / 2 - 8 * unit
  const top = (H - 32 * unit) / 2 + unit * 0.5

  // soft ground shadow
  const grad = ctx.createRadialGradient(W / 2, top + 32.6 * unit, 2, W / 2, top + 32.6 * unit, 8 * unit)
  grad.addColorStop(0, 'rgba(0,0,0,0.38)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.ellipse(W / 2, top + 32.4 * unit, 8.4 * unit, 1.6 * unit, 0, 0, Math.PI * 2)
  ctx.fill()

  const url = skin?.localUrl
  if (!url) {
    drawDefaultCharacter(ctx, left, top, unit)
    return
  }

  loadSkinImage(url).then(image => {
    if (!image) {
      drawDefaultCharacter(ctx, left, top, unit)
      return
    }
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.ellipse(W / 2, top + 32.4 * unit, 8.4 * unit, 1.6 * unit, 0, 0, Math.PI * 2)
    ctx.fill()

    const slim = skin.model === 'slim'
    const armWidth = slim ? 3 : 4
    const legacy = image.height < 64
    const bodyTop = top + 8 * unit
    const legsTop = top + 20 * unit

    // legs
    drawImageRegion(ctx, image, 4, 20, 4, 12, left + 4 * unit, legsTop, 4 * unit, 12 * unit)
    if (legacy) {
      drawImageRegion(ctx, image, 4, 20, 4, 12, left + 8 * unit, legsTop, 4 * unit, 12 * unit, true)
    } else {
      drawImageRegion(ctx, image, 20, 52, 4, 12, left + 8 * unit, legsTop, 4 * unit, 12 * unit)
    }
    if (!legacy && image.width >= 64) drawImageRegion(ctx, image, 4, 36, 4, 12, left + 4 * unit, legsTop, 4 * unit, 12 * unit)
    // arms
    drawImageRegion(ctx, image, 44, 20, armWidth, 12, left, bodyTop, 4 * unit, 12 * unit)
    if (legacy) {
      drawImageRegion(ctx, image, 44, 20, armWidth, 12, left + 12 * unit, bodyTop, 4 * unit, 12 * unit, true)
    } else {
      drawImageRegion(ctx, image, 36, 52, armWidth, 12, left + 12 * unit, bodyTop, 4 * unit, 12 * unit)
    }
    // body
    drawImageRegion(ctx, image, 20, 20, 8, 12, left + 4 * unit, bodyTop, 8 * unit, 12 * unit)
    // head + hat layer
    drawImageRegion(ctx, image, 8, 8, 8, 8, left + 4 * unit, top, 8 * unit, 8 * unit)
    if (!legacy) drawImageRegion(ctx, image, 40, 8, 8, 8, left + 4 * unit, top, 8 * unit, 8 * unit)

    // simple face fallback if the skin is fully transparent
    const alpha = ctx.getImageData(Math.round(left + 8 * unit), Math.round(top + 4 * unit), 1, 1).data[3]
    if (alpha === 0) drawDefaultHead(ctx, left + 4 * unit, top, unit)
  })
}

function drawSkinHead (canvas, skin) {
  const ctx = canvas.getContext('2d')
  const W = canvas.width
  const H = canvas.height
  ctx.clearRect(0, 0, W, H)
  const unit = Math.min(W / 8.6, H / 8.6)
  const left = (W - 8 * unit) / 2
  const top = (H - 8 * unit) / 2 - unit * 0.3

  const url = skin?.localUrl
  if (!url) {
    drawDefaultHead(ctx, left, top, unit)
  } else {
    loadSkinImage(url).then(image => {
      if (!image) return drawDefaultHead(ctx, left, top, unit)
      drawImageRegion(ctx, image, 8, 8, 8, 8, left, top, 8 * unit, 8 * unit)
      if (image.height >= 64) drawImageRegion(ctx, image, 40, 8, 8, 8, left, top, 8 * unit, 8 * unit)
    })
  }
  // shoulders
  ctx.fillStyle = '#2c857a'
  ctx.fillRect(0, H - Math.max(3, H * 0.12), W, Math.max(3, H * 0.12))
}

function paintAvatar (canvas, skin) {
  drawSkinHead(canvas, skin)
}

/* --------------------------------------------------------------- rendering */

function setStatusPill (stateName) {
  const pill = $('#statusPill')
  pill.dataset.state = stateName || 'offline'
  const dot = pill.querySelector('.dot')
  dot.className = `dot ${stateName === 'online' ? 'online' : ''}`
  $('#statusText').textContent = STATUS_LABEL[stateName] || 'Offline'
}

function botSubtitle (bot) {
  if (!bot) return 'Create a pilot to get started'
  const address = bot.host ? `${bot.host}${bot.port && bot.port !== 25565 ? ':' + bot.port : ''}` : 'No server configured'
  const route = bot.status?.routeLabel && bot.status.state !== 'offline' ? ` · ${bot.status.routeLabel}` : ''
  return `${address}${route}`
}

function renderAll (force = true) {
  const hasBots = state.bots.length > 0
  $('#emptyApp').classList.toggle('visible', !hasBots)
  if (!state.activeId || !activeBot()) {
    state.activeId = state.bots[0]?.id || null
    if (state.activeId) localStorage.setItem('minepilot:active', state.activeId)
  }
  renderBotList()
  renderHeader()
  renderViewport(true)
  renderStats()
  renderHud()
  renderControls()
  renderAutopilot(force)
  renderInventory()
  renderConsole()
  renderVersions()
}

function renderBotList () {  const host = $('#botList')
  host.innerHTML = ''
  if (!state.bots.length) {
    host.innerHTML = '<div class="log-empty">No pilots yet.<br>Add one to take off.</div>'
    return
  }
  for (const bot of state.bots) {
    const button = document.createElement('button')
    button.className = `bot-item${bot.id === state.activeId ? ' active' : ''}`
    button.dataset.botId = bot.id
    button.innerHTML = `
      <div class="bot-item-avatar"><canvas width="44" height="44"></canvas></div>
      <div class="bot-item-copy">
        <span class="bot-item-name">${esc(bot.name)}</span>
        <span class="bot-item-host">${esc(bot.host ? bot.host + (bot.port !== 25565 ? ':' + bot.port : '') : 'No server')}</span>
      </div>
      <span class="status-dot ${esc(bot.status?.state || 'offline')}" title="${esc(STATUS_LABEL[bot.status?.state] || 'Offline')}"></span>
    `
    // style avatar canvas
    const canvas = button.querySelector('canvas')
    paintAvatar(canvas, bot.skin)
    button.addEventListener('click', () => {
      if (state.activeId === bot.id) return
      selectBot(bot.id)
    })
    host.appendChild(button)
  }
}

function updateBotListStatus () {
  for (const bot of state.bots) {
    const item = document.querySelector(`.bot-item[data-bot-id="${bot.id}"]`)
    if (!item) continue
    const dot = item.querySelector('.status-dot')
    const stateName = bot.status?.state || 'offline'
    if (dot) {
      dot.className = `status-dot ${stateName}`
      dot.title = STATUS_LABEL[stateName] || 'Offline'
    }
    const host = item.querySelector('.bot-item-host')
    if (host) host.textContent = bot.host ? bot.host + (bot.port !== 25565 ? ':' + bot.port : '') : 'No server'
  }
}

function selectBot (id) {
  state.activeId = id
  localStorage.setItem('minepilot:active', id)
  renderAll(true)
  state.viewerKey = ''
  renderViewport(true)
  renderConsole()
  if (window.matchMedia('(max-width: 760px)').matches) {
    $('#sidebar')?.classList.remove('open')
    $('#scrim')?.classList.remove('visible')
  }
}

function renderHeader () {
  const bot = activeBot()
  const empty = !bot
  if (empty) {
    state.headerSkinKey = ''
    $('#botName').textContent = 'No bot selected'
    $('#botSubtitle').textContent = 'Create a pilot to get started'
    setStatusPill('offline')
    $('#connectBtn').disabled = true
    $('#restartBtn').disabled = true
    $('#editBotBtn').disabled = true
    return
  }
  $('#botName').textContent = bot.name
  $('#botSubtitle').textContent = botSubtitle(bot)
  setStatusPill(bot.status?.state)

  const avatar = $('#headerAvatar')
  const skinKey = `${bot.id}|${bot.skin?.localUrl || ''}|${bot.skin?.model || ''}|${bot.skin?.seed || ''}`
  if (state.headerSkinKey !== skinKey) {
    state.headerSkinKey = skinKey
    avatar.innerHTML = '<canvas width="48" height="48"></canvas>'
    paintAvatar(avatar.querySelector('canvas'), bot.skin)
  }

  const connect = $('#connectBtn')
  const st = bot.status?.state
  connect.disabled = false
  if (st === 'online') {
    setButton(connect, 'stop', 'Disconnect')
    connect.classList.remove('primary')
    connect.classList.add('ghost')
  } else if (['connecting', 'reconnecting', 'stopping'].includes(st)) {
    setButton(connect, 'stop', 'Cancel')
    connect.classList.remove('primary')
    connect.classList.add('ghost')
  } else {
    setButton(connect, 'play', 'Connect')
    connect.classList.add('primary')
    connect.classList.remove('ghost')
  }
  $('#restartBtn').disabled = !['online', 'connecting', 'reconnecting', 'error', 'offline'].includes(st)
  $('#editBotBtn').disabled = false

  const mode = bot.viewerConfig?.mode || 'first'
  $$('#viewModeToggle button').forEach(btn => btn.classList.toggle('active', btn.dataset.mode === mode))
}

function renderViewport (force = false) {
  const bot = activeBot()
  const viewport = $('#viewport')
  const frame = $('#viewerFrame')
  const empty = $('#viewerEmpty')
  const emptyTitle = empty.querySelector('h3')
  const emptyText = $('#viewerEmptyText')
  const connectButton = $('#viewerConnectBtn')
  const loading = $('#viewerLoading')
  const controlLayer = $('#controlLayer')
  const meta = $('#viewerMeta')

  const online = bot && bot.status?.state === 'online'
  const viewer = bot?.viewer || {}
  const ready = Boolean(online && viewer.ready && viewer.url)

  if (!bot) {
    empty.classList.remove('hidden')
    emptyTitle.textContent = 'No pilot selected'
    emptyText.textContent = 'Create a bot to see the world through its eyes.'
    connectButton.classList.add('hidden')
    meta.textContent = 'Waiting for a bot'
    viewport.classList.remove('viewer-ready', 'viewer-loading')
  } else if (!online) {
    empty.classList.remove('hidden')
    const st = bot.status?.state
    emptyTitle.textContent = st === 'connecting' || st === 'reconnecting' ? 'Dialing in…' : st === 'error' ? 'Connection failed' : 'No signal yet'
    let emptyMessage = st === 'error'
      ? (bot.status?.lastError || 'The last connection attempt failed. Check the server address and try again.')
      : st === 'connecting' || st === 'reconnecting'
        ? `Reaching ${botSubtitle(bot).split(' · ')[0]} — the view will appear after spawn.`
        : `Connect ${bot.name} to see the world through its eyes.`
    const lastError = bot.status?.lastError || ''
    if (st === 'error' && /not authenticated with minecraft|not logged into your account|restart your minecraft client|failed to verify username|invalid session/i.test(lastError)) {
      emptyMessage += bot.auth === 'microsoft'
        ? ' Press Connect and finish the Microsoft device-code sign-in, or check the email in Edit.'
        : ' This server needs a Microsoft account sign-in: open Edit → Sign-in and switch to Microsoft account.'
    } else if (st === 'error' && /failed the verification|probably you are a bot|suspicious activity detected|anti-?bot|captcha/i.test(lastError)) {
      emptyMessage += ' The server anti-bot filter is blocking automated connections. Wait a few minutes or try a different proxy/IP.'
    } else if (st === 'error' && /Failed to obtain profile data|does the account own minecraft/i.test(lastError)) {
      emptyMessage += ' Sign in with the Microsoft account that owns Minecraft: Java Edition, or switch Sign-in back to Offline if this server allows cracked clients.'
    }
    emptyText.textContent = emptyMessage
    connectButton.classList.toggle('hidden', st === 'connecting' || st === 'reconnecting')
    meta.textContent = 'Waiting for the bot to join a world'
    viewport.classList.remove('viewer-ready', 'viewer-loading')
  } else if (viewer.supported === false) {
    empty.classList.remove('hidden')
    emptyTitle.textContent = 'Live 3D view unavailable'
    emptyText.textContent = viewer.reason || 'This Minecraft version is not supported by the 3D viewer.'
    connectButton.classList.add('hidden')
    meta.textContent = 'Viewer unsupported for this version'
    viewport.classList.remove('viewer-ready', 'viewer-loading')
  } else if (!ready) {
    empty.classList.remove('hidden')
    emptyTitle.textContent = 'Preparing the camera'
    emptyText.textContent = viewer.reason || 'Building terrain around the bot. This takes a moment after spawn.'
    connectButton.classList.add('hidden')
    meta.textContent = 'Loading live view…'
    viewport.classList.remove('viewer-ready')
    viewport.classList.add('viewer-loading')
  } else {
    empty.classList.add('hidden')
    const mode = viewer.mode === 'third' ? 'third-person' : 'first-person'
    meta.textContent = `${mode} · ${bot.status?.version || 'Minecraft'} · ${bot.viewerConfig?.distance || 5} chunk view`
    viewport.classList.remove('viewer-loading')
    const key = `${bot.id}|${viewer.mode}|${viewer.updatedAt || ''}`
    if (force || state.viewerKey !== key) {
      state.viewerKey = key
      viewport.classList.remove('viewer-ready')
      loading.classList.remove('hidden')
      frame.src = `${viewer.url}?v=${encodeURIComponent(viewer.updatedAt || Date.now())}`
      clearTimeout(state.viewerTimer)
      const expected = key
      state.viewerTimer = setTimeout(() => {
        if (state.viewerKey !== expected) return
        viewport.classList.add('viewer-ready')
        loading.classList.add('hidden')
      }, 1600)
    }
  }

  const canControl = ready && state.controlMode
  controlLayer.classList.toggle('enabled', Boolean(canControl))
  $('#controlToggle').setAttribute('aria-pressed', String(state.controlMode))
  if (!state.controlMode) {
    $('#controlToggle .dot').classList.remove('online')
  } else {
    $('#controlToggle .dot').classList.toggle('online', Boolean(canControl))
  }
}

function renderStats () {
  const bot = activeBot()
  const status = bot?.status || {}
  const health = status.health
  const food = status.food
  $('#healthFill').style.width = `${Math.max(0, Math.min(100, ((health ?? 0) / 20) * 100))}%`
  $('#foodFill').style.width = `${Math.max(0, Math.min(100, ((food ?? 0) / 20) * 100))}%`
  $('#healthValue').textContent = health === null || health === undefined ? '—' : `${Math.round(health * 10) / 10}`
  $('#foodValue').textContent = food === null || food === undefined ? '—' : `${Math.round(food)}`
  $('#activityText').textContent = status.activity || (bot?.status?.state === 'offline' ? 'Offline' : 'Idle')
  $('#uptimeBadge').textContent = status.state === 'online' ? fmtUptime(status.uptimeSec) : STATUS_LABEL[status.state] || '0s'
  const pos = status.position
  $('#statPosition').textContent = pos ? `${fmtNumber(pos.x, 0)}, ${fmtNumber(pos.y, 0)}, ${fmtNumber(pos.z, 0)}` : '—'
  $('#statDimension').textContent = dimensionLabel(status.dimension)
  $('#statPing').textContent = status.ping === null || status.ping === undefined ? '—' : `${status.ping} ms`
  $('#statPlayers').textContent = status.playerCount === null || status.playerCount === undefined ? '—' : String(status.playerCount)
  $('#statEntities').textContent = status.entityCount === null || status.entityCount === undefined ? '—' : String(status.entityCount)
  $('#statGameMode').textContent = status.gameMode ? String(status.gameMode).replace(/^minecraft:/, '') : '—'
}

function renderHud () {
  const bot = activeBot()
  const status = bot?.status || {}
  const pos = status.position
  $('#hudCoords').textContent = pos ? `${fmtNumber(pos.x, 0)} ${fmtNumber(pos.y, 0)} ${fmtNumber(pos.z, 0)}` : '— — —'
  $('#hudDimension').textContent = dimensionLabel(status.dimension)
  $('#hudPing').textContent = status.ping === null || status.ping === undefined ? '— ms' : `${status.ping} ms`
  $('#hudVersion').textContent = status.version ? `MC ${status.version}` : '—'
  $('#hudHealth').style.width = `${Math.max(0, Math.min(100, ((status.health ?? 0) / 20) * 100))}%`
  $('#hudFood').style.width = `${Math.max(0, Math.min(100, ((status.food ?? 0) / 20) * 100))}%`
  const held = status.heldItem
  $('#hudItem').textContent = held ? `${held.displayName || held.name}${held.count > 1 ? ' ×' + held.count : ''}` : 'Empty hand'
}

function itemGlyph (item) {
  const name = item?.name || ''
  if (/(_sword|_axe|_pickaxe|_shovel|_hoe|shears|trident|fishing_rod)/.test(name)) return name.includes('sword') || name.includes('trident') ? 'sword' : 'pickaxe'
  if (/(helmet|chestplate|leggings|boots|_horse_armor|shield)/.test(name)) return 'shield'
  if (/(potion|_stew|honey_bottle|experience_bottle)/.test(name)) return 'flask'
  if (/(apple|bread|beef|pork|chicken|mutton|rabbit|cod|salmon|potato|carrot|berry|melon|cookie|cake|mushroom_stew|beetroot)/.test(name)) return 'apple'
  if (/(bow|crossbow|arrow|egg|snowball|pearl|ender_eye)/.test(name)) return 'send'
  return 'cube'
}

function itemTint (item) {
  const colors = ['#88c7a0', '#8fb2e8', '#d9b36c', '#d98f97', '#b79be0', '#7fd1cf', '#c0cfa2']
  let hash = 0
  for (const ch of String(item?.name || '')) hash = (hash * 31 + ch.charCodeAt(0)) % 997
  return colors[hash % colors.length]
}

function slotMarkup (item, { key = '', active = false, small = false, id = '' } = {}) {
  if (!item) {
    return `<div class="inv-slot${small ? ' small' : ''}${active ? ' active' : ''}" ${id ? `data-slot="${id}"` : ''}>${key ? `<span class="slot-key">${key}</span>` : ''}</div>`
  }
  return `<div class="inv-slot${small ? ' small' : ''}${active ? ' active' : ''}" data-slot="${id}" title="${esc((item.displayName || item.name) + (item.count > 1 ? ` ×${item.count}` : ''))}">
    ${key ? `<span class="slot-key">${key}</span>` : ''}
    <span class="slot-glyph" style="color:${itemTint(item)}">${icon(itemGlyph(item))}</span>
    ${item.count > 1 ? `<span class="slot-count">${item.count}</span>` : ''}
  </div>`
}

function renderControls () {
  const bot = activeBot()
  const status = bot?.status || {}
  const online = status.state === 'online'
  const inventory = bot?.inventory || { hotbar: [], heldSlot: 0 }
  const hotbar = $('#hotbar')
  hotbar.innerHTML = ''
  for (let i = 0; i < 9; i++) {
    const item = inventory.hotbar?.[i] || null
    const node = document.createElement('button')
    node.className = `hotbar-slot${inventory.heldSlot === i ? ' active' : ''}`
    node.innerHTML = `<span class="slot-key">${i + 1}</span>${item ? `<span class="slot-glyph" style="color:${itemTint(item)}">${icon(itemGlyph(item))}</span>${item.count > 1 ? `<span class="slot-count">${item.count}</span>` : ''}` : ''}`
    if (item) node.title = `${item.displayName || item.name}${item.count > 1 ? ' ×' + item.count : ''}`
    node.disabled = !online
    node.addEventListener('click', () => {
      if (!online) return
      api(`/api/bots/${bot.id}/action`, { method: 'POST', body: { action: 'selectSlot', slot: i } }).catch(error => toast(error.message, 'error'))
    })
    hotbar.appendChild(node)
  }
  $$('[data-action]').forEach(button => { button.disabled = !online })
  $$('.move-pad button').forEach(button => { button.disabled = !online })
  $('#authStrip').classList.toggle('offline', !online)
}

function renderInventory () {
  const bot = activeBot()
  const inventory = bot?.inventory || { slots: [], armor: [], offhand: null, heldSlot: 0 }
  const grid = $('#inventoryGrid')
  grid.classList.toggle('hotbar-only', !state.inventoryAll)
  const parts = []
  for (let i = 9; i <= 44; i++) {
    const item = inventory.slots?.[i] || null
    parts.push(slotMarkup(item, { id: i, small: true }))
  }
  grid.innerHTML = parts.join('')
  grid.classList.toggle('hotbar-only', !state.inventoryAll)

  const armor = $('#armorRow')
  const labels = ['Helmet', 'Chest', 'Legs', 'Boots']
  const armorParts = (inventory.armor || []).map((item, index) => {
    if (!item) return `<div class="inv-slot" title="${labels[index]} — empty"></div>`
    return `<div class="inv-slot" title="${esc(item.displayName || item.name)}">${icon(itemGlyph(item))}</div>`
  })
  armorParts.push(`<div class="inv-slot" title="Offhand${inventory.offhand ? ': ' + esc(inventory.offhand.displayName || inventory.offhand.name) : ' — empty'}">${inventory.offhand ? icon(itemGlyph(inventory.offhand)) : ''}</div>`)
  armorParts.push('<span class="armor-label">Armor · offhand</span>')
  armor.innerHTML = armorParts.join('')
  $('#inventoryToggle').setAttribute('aria-pressed', String(state.inventoryAll))
  $('#inventoryMeta').textContent = state.inventoryAll ? 'Backpack, armor and offhand' : 'Hotbar and backpack'
}

function autoRow (key, title, description, { checked = false, extra = '' } = {}) {
  return `<div class="auto-row">
    <div class="auto-copy"><strong>${esc(title)}</strong><small>${esc(description)}</small></div>
    ${extra}
    <label class="switch"><input type="checkbox" data-auto="${key}" ${checked ? 'checked' : ''}><span></span></label>
  </div>`
}

function renderAutopilot (force = false) {
  const bot = activeBot()
  if (!bot) {
    $('#autoList').innerHTML = '<div class="log-empty">Select a bot to configure automation.</div>'
    return
  }
  const ap = bot.autoPilot || {}
  const signature = `${bot.id}:${JSON.stringify(ap)}`
  if (!force && signature === state.autoSig) return
  const focusInside = document.activeElement && document.activeElement.closest('.autopilot-card')
  if (!force && focusInside && state.autoSig !== null) return
  state.autoSig = signature

  const rows = [
    autoRow('autoLogin', 'Auto login', ap.loginPasswordSet ? 'Password saved on this PC' : 'Needs a saved password', { checked: ap.autoLogin }),
    autoRow('registerEnabled', 'Auto register', 'Create the account when invited', { checked: ap.registerEnabled }),
    autoRow('autoReconnect', 'Auto reconnect', 'Back off and retry dropped links', {
      checked: ap.autoReconnect,
      extra: `<div class="auto-extra"><input type="number" min="2" max="300" step="1" data-auto-num="reconnectDelaySec" value="${esc(ap.reconnectDelaySec)}" title="Reconnect delay in seconds"></div>`
    }),
    autoRow('autoRespawn', 'Auto respawn', 'Click respawn after a death', { checked: ap.autoRespawn }),
    autoRow('antiAfk', 'Anti-AFK', 'Nudge the bot so idle kick timers reset', {
      checked: ap.antiAfk,
      extra: `<div class="auto-extra"><input type="number" min="10" max="600" step="1" data-auto-num="antiAfkIntervalSec" value="${esc(ap.antiAfkIntervalSec)}" title="Anti-AFK interval in seconds"></div>`
    }),
    autoRow('autoEat', 'Auto eat', 'Consume food before hunger bites', {
      checked: ap.autoEat,
      extra: `<div class="auto-extra"><input type="number" min="1" max="20" step="1" data-auto-num="eatThreshold" value="${esc(ap.eatThreshold)}" title="Eat below this food level"></div>`
    }),
    autoRow('autoDefend', 'Auto defend', 'Fight hostile mobs in range', { checked: ap.autoDefend }),
    autoRow('followPlayer', 'Follow player', `Stick near ${ap.followPlayer || 'a target'}`, { checked: Boolean(ap.followPlayer) }),
    autoRow('applySkin', 'Apply skin command', 'Run /skin after a confirmed login', { checked: ap.applySkin })
  ]
  $('#autoList').innerHTML = rows.join('')

  const master = $('#autopilotMaster')
  master.checked = Boolean(ap.autoLogin || ap.autoReconnect || ap.autoRespawn || ap.antiAfk || ap.autoEat || ap.autoDefend || ap.followPlayer)

  $('#autoPassword').value = ''
  $('#autoPassword').placeholder = ap.loginPasswordSet ? '•••••••• saved on this PC' : 'Stored on this PC only'
  $('#autoLoginCommand').value = ap.loginCommand || '/login {password}'
  $('#autoRegisterCommand').value = ap.registerCommand || '/register {password} {password}'
  $('#autoDefendRadius').value = ap.defendRadius ?? 7
  $('#autoFollowPlayer').value = ap.followPlayer || ''
  $('#autoFollowPlayer').maxLength = 32
}

function collectorAutopilot () {
  const bot = activeBot()
  const value = (key) => $(`[data-auto="${key}"]`)?.checked || false
  const num = (key, fallback) => {
    const input = $(`[data-auto-num="${key}"]`)
    const parsed = Number(input?.value)
    return Number.isFinite(parsed) ? parsed : fallback
  }
  const ap = {
    autoLogin: value('autoLogin'),
    registerEnabled: value('registerEnabled'),
    autoReconnect: value('autoReconnect'),
    autoRespawn: value('autoRespawn'),
    antiAfk: value('antiAfk'),
    autoEat: value('autoEat'),
    autoDefend: value('autoDefend'),
    applySkin: value('applySkin'),
    reconnectDelaySec: num('reconnectDelaySec', 5),
    antiAfkIntervalSec: num('antiAfkIntervalSec', 35),
    eatThreshold: num('eatThreshold', 18),
    loginCommand: $('#autoLoginCommand').value.trim() || '/login {password}',
    registerCommand: $('#autoRegisterCommand').value.trim() || '/register {password} {password}',
    defendRadius: Number($('#autoDefendRadius').value) || 7,
    followPlayer: value('followPlayer') ? ($('#autoFollowPlayer').value.trim() || 'nearest') : '',
    followDistance: bot?.autoPilot?.followDistance || 3
  }
  const password = $('#autoPassword').value
  if (password) ap.loginPassword = password
  return ap
}

function renderConsole () {
  const body = $('#consoleBody')
  const bot = activeBot()
  if (!bot) {
    body.innerHTML = '<div class="log-empty">Select a bot to read its console.</div>'
    return
  }
  const logs = state.logs.get(bot.id) || []
  const filtered = logs.filter(matchesTab).slice(-300)
  if (!filtered.length) {
    body.innerHTML = `<div class="log-empty">${state.tab === 'all' ? 'No messages yet. Say hello below.' : 'Nothing in this tab yet.'}</div>`
    return
  }
  body.innerHTML = filtered.map(logMarkup).join('')
  if (state.autoscroll) body.scrollTop = body.scrollHeight
}

function matchesTab (entry) {
  if (state.tab === 'all') return true
  if (state.tab === 'chat') return entry.kind === 'chat' || entry.kind === 'sent'
  return entry.kind === 'system' || entry.kind === 'error' || entry.kind === 'warn'
}

function logMarkup (entry) {
  const cls = entry.kind || 'system'
  const text = entry.username
    ? `<span class="log-name">${esc(entry.username)}</span> ${esc(entry.message || entry.text)}`
    : esc(entry.text || entry.message || '')
  return `<div class="log-line ${esc(cls)}"><span class="log-time">${fmtClock(entry.time)}</span><span class="log-text">${text}</span></div>`
}

function appendLog (entry) {
  const bot = activeBot()
  if (!bot || entry.botId !== bot.id) return
  if (!matchesTab(entry)) return
  const body = $('#consoleBody')
  const empty = body.querySelector('.log-empty')
  if (empty) empty.remove()
  const nearBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 80
  body.insertAdjacentHTML('beforeend', logMarkup(entry))
  while (body.children.length > 300) body.firstElementChild.remove()
  if (state.autoscroll && nearBottom) body.scrollTop = body.scrollHeight
}

function pushLog (entry, botId) {
  const id = entry.botId || botId
  if (!id) return
  const time = entry.time || new Date().toISOString()
  const normalized = { ...entry, botId: id, time }
  if (!state.logs.has(id)) state.logs.set(id, [])
  const list = state.logs.get(id)
  list.push(normalized)
  if (list.length > 500) list.splice(0, list.length - 500)
  appendLog(normalized)
}

function renderVersions () {
  const select = $('#versionSelect')
  if (!select || !state.versions) return
  const bot = state.editor?.bot
  const current = bot?.version || 'auto'
  const existing = Array.from(select.options).map(option => option.value)
  let added = false
  for (const version of state.versions) {
    if (existing.includes(version)) continue
    const option = document.createElement('option')
    option.value = version
    option.textContent = version
    select.appendChild(option)
    existing.push(version)
    added = true
  }
  if (current !== 'auto' && !existing.includes(current)) {
    const option = document.createElement('option')
    option.value = current
    option.textContent = current
    select.appendChild(option)
    added = true
  }
  if (added && bot) select.value = current
}

/* ---------------------------------------------------------- view controls */

function sendControl (name, value) {
  const bot = activeBot()
  if (!bot) return
  socket.emit('control', { botId: bot.id, name, value })
}

function setMove (name, value) {
  if (state.moving[name] === value) return
  state.moving[name] = value
  sendControl(name, value)
  const pad = document.querySelector(`[data-move="${name}"]`)
  if (pad) pad.classList.toggle('pressed', value)
}

function clearMovement () {
  for (const name of Object.keys(state.moving)) setMove(name, false)
}

function requestLock () {
  const layer = $('#controlLayer')
  if (!layer.classList.contains('enabled')) return
  if (document.pointerLockElement === layer) return
  const result = layer.requestPointerLock?.()
  if (result?.catch) result.catch(() => {})
}

function setLocked (locked) {
  state.locked = locked
  const layer = $('#controlLayer')
  layer.classList.toggle('locked', locked)
  if (!locked) {
    clearMovement()
    $('#controlHint').textContent = 'Click to take control · WASD to move · Mouse to look · Esc to release'
  } else {
    $('#controlHint').textContent = 'WASD move · Space jump · Shift sneak · Ctrl sprint · LMB mine · RMB use · Q drop · Esc release'
  }
}

function performAction (action, data = {}) {
  const bot = activeBot()
  if (!bot) return Promise.resolve()
  return api(`/api/bots/${bot.id}/action`, { method: 'POST', body: { action, ...data } })
    .then(result => {
      if (result?.message && result.ok === false) toast(result.message, 'warn')
      return result
    })
    .catch(error => toast(error.message, 'error'))
}

/* --------------------------------------------------------------- overlays */

function openModal (templateId, setup) {
  const template = document.getElementById(templateId)
  if (!template) return null
  const root = $('#modalRoot')
  root.innerHTML = '<div class="modal-backdrop"></div>'
  root.appendChild(template.content.cloneNode(true))
  root.classList.add('open')
  const modal = root.querySelector('.modal')
  root.querySelector('.modal-backdrop').addEventListener('click', closeModal)
  modal.querySelectorAll('[data-close]').forEach(button => {
    if (button.classList.contains('icon-btn')) button.innerHTML = icon('x')
    button.addEventListener('click', closeModal)
  })
  if (setup) setup(modal)
  return modal
}

function closeModal () {
  const root = $('#modalRoot')
  root.classList.remove('open')
  root.innerHTML = ''
  state.editor = null
}

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  if ($('#modalRoot').classList.contains('open') && !state.locked) {
    closeModal()
    return
  }
  if ($('#sidebar').classList.contains('open')) {
    $('#sidebar').classList.remove('open')
    $('#scrim').classList.remove('visible')
  }
})

/* --------------------------------------------------------------- bot editor */

function formatAddress (bot) {
  if (!bot?.host) return ''
  return bot.port && bot.port !== 25565 ? `${bot.host}:${bot.port}` : bot.host
}

function readBotPayload (modal, bot) {
  const form = modal.querySelector('#botForm')
  const data = new FormData(form)
  const name = String(data.get('name') || '').trim()
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('Bot name must be 3–16 characters using letters, numbers or underscores')
  const address = String(data.get('address') || '').trim()
  const version = String(data.get('version') || 'auto')
  const proxy = String(data.get('proxy') || '').trim()
  const auth = String(data.get('auth') || 'offline')
  const msaEmail = String(data.get('msaEmail') || '').trim()
  if (auth === 'microsoft' && !msaEmail) throw new Error('Add the Microsoft account email')

  const editor = state.editor
  const previous = bot?.skin || {}
  const skinType = editor.skinType
  let value = ''
  if (skinType === 'username') value = String(data.get('skinUsername') || '').trim()
  if (skinType === 'url') value = String(data.get('skinUrl') || '').trim()
  if (skinType === 'username' && !/^[A-Za-z0-9_]{3,16}$/.test(value)) throw new Error('Enter a valid Minecraft username for the skin')
  if (skinType === 'url' && !/^https?:\/\//i.test(value)) throw new Error('Skin URL must start with http:// or https://')
  if (skinType === 'upload' && !editor.localUrl && !editor.pendingFile) throw new Error('Choose a PNG skin file first')

  const changedRemote = (skinType === 'username' || skinType === 'url') && value !== (previous.value || '')
  let skin
  if (editor.pendingFile) {
    skin = {
      type: previous.type || 'default',
      value: previous.value || '',
      model: String(data.get('skinModel') || 'classic'),
      localUrl: previous.localUrl || '',
      sourceUrl: previous.sourceUrl || '',
      seed: previous.seed
    }
  } else {
    skin = {
      type: skinType,
      value,
      model: String(data.get('skinModel') || 'classic'),
      localUrl: changedRemote ? '' : (editor.localUrl || ''),
      sourceUrl: changedRemote ? '' : (editor.sourceUrl || ''),
      seed: editor.seed || previous.seed
    }
  }

  return {
    payload: {
      name,
      address,
      version,
      proxy,
      auth,
      msaEmail,
      skin,
      autoPilot: { applySkin: Boolean(data.get('applySkin')) }
    },
    skinType,
    pendingFile: editor.pendingFile,
    model: skin.model
  }
}

async function openBotEditor (bot) {
  const isNew = !bot
  const modal = openModal('botEditorTemplate', root => {
    const form = root.querySelector('#botForm')
    const fields = form.elements
    const avatar = bot?.skin || { type: 'default', model: 'classic', localUrl: '', seed: '' }
    state.editor = {
      bot: bot || null,
      skinType: bot?.skin?.type || 'default',
      localUrl: bot?.skin?.localUrl || '',
      sourceUrl: bot?.skin?.sourceUrl || '',
      seed: bot?.skin?.seed || '',
      pendingFile: null,
      previewUrl: ''
    }

    root.querySelector('#editorTitle').textContent = isNew ? 'New pilot' : `Edit ${bot.name}`
    root.querySelector('#saveBotBtn').innerHTML = `${icon('check')}<span>${isNew ? 'Create pilot' : 'Save changes'}</span>`
    root.querySelector('#deleteBotBtn').classList.toggle('hidden', isNew)
    fields.name.value = bot?.name || ''
    fields.auth.value = bot?.auth || 'offline'
    fields.msaEmail.value = bot?.msaEmail || ''
    fields.address.value = formatAddress(bot)
    fields.proxy.value = bot?.proxy || ''
    fields.skinUsername.value = bot?.skin?.type === 'username' ? bot.skin.value : ''
    fields.skinUrl.value = bot?.skin?.type === 'url' ? bot.skin.value : ''
    fields.skinModel.value = bot?.skin?.model || 'classic'
    fields.applySkin.checked = Boolean(bot?.autoPilot?.applySkin)

    const versionSelect = root.querySelector('#versionSelect')
    if (bot?.version) {
      if (!Array.from(versionSelect.options).some(option => option.value === bot.version)) {
        const option = document.createElement('option')
        option.value = bot.version
        option.textContent = bot.version
        versionSelect.appendChild(option)
      }
      versionSelect.value = bot.version
    } else {
      versionSelect.value = 'auto'
    }
    if (state.versions) {
      for (const version of state.versions) {
        if (Array.from(versionSelect.options).some(option => option.value === version)) continue
        const option = document.createElement('option')
        option.value = version
        option.textContent = version
        versionSelect.appendChild(option)
      }
      versionSelect.value = bot?.version || 'auto'
    }

    const syncAuth = () => {
      root.querySelectorAll('.msa-field').forEach(field => field.classList.toggle('hidden', fields.auth.value !== 'microsoft'))
      root.querySelector('#authHint').textContent = fields.auth.value === 'microsoft'
        ? 'Premium / online-mode servers. A device code appears in the dashboard when connecting.'
        : 'Cracked or /login servers only. Online-mode premium servers will kick this mode.'
    }
    fields.auth.addEventListener('change', syncAuth)
    syncAuth()
    root.querySelector('#resetMsaBtn').addEventListener('click', async event => {
      const button = event.currentTarget
      button.disabled = true
      try {
        await api('/api/msa/reset', { method: 'POST', body: {} })
        toast('Saved Microsoft sign-in cleared. Press Connect to get a new device code.')
      } catch (error) {
        toast(error.message, 'error')
      } finally {
        button.disabled = false
      }
    })

    const syncSkin = () => {
      const editor = state.editor
      root.querySelector('.skin-fields').dataset.type = editor.skinType
      root.querySelectorAll('#skinTypeTabs button').forEach(button => button.classList.toggle('active', button.dataset.skinType === editor.skinType))
      const canvas = root.querySelector('#skinPreview')
      const previewSkin = {
        type: editor.skinType,
        model: fields.skinModel.value,
        localUrl: editor.pendingFile ? editor.previewUrl : editor.localUrl
      }
      drawSkinCharacter(canvas, previewSkin)
      const label = root.querySelector('#skinPreviewLabel')
      if (editor.pendingFile) label.textContent = 'New upload — save to apply'
      else if (editor.skinType === 'default') label.textContent = 'Default pilot'
      else if (editor.skinType === 'username') label.textContent = fields.skinUsername.value || 'Username skin'
      else if (editor.skinType === 'url') label.textContent = 'URL skin'
      else label.textContent = editor.localUrl ? 'Uploaded skin' : 'No file chosen'
    }

    root.querySelectorAll('#skinTypeTabs button').forEach(button => {
      button.addEventListener('click', () => {
        state.editor.skinType = button.dataset.skinType
        syncSkin()
      })
    })
    fields.skinModel.addEventListener('change', syncSkin)
    fields.skinUsername.addEventListener('input', () => { if (state.editor.skinType === 'username') syncSkin() })
    root.querySelector('#skinFile').addEventListener('change', event => {
      const file = event.target.files?.[0]
      if (!file) return
      if (file.type !== 'image/png') {
        toast('Choose a PNG skin file', 'error')
        event.target.value = ''
        return
      }
      if (file.size > 2 * 1024 * 1024) {
        toast('Skin files must be smaller than 2 MB', 'error')
        event.target.value = ''
        return
      }
      state.editor.pendingFile = file
      state.editor.previewUrl = URL.createObjectURL(file)
      state.editor.skinType = 'upload'
      syncSkin()
    })

    root.querySelector('#pingServerBtn').addEventListener('click', async () => {
      const address = fields.address.value.trim()
      const target = root.querySelector('#pingResult')
      if (!address) {
        target.textContent = 'Enter a server address first.'
        target.style.color = 'var(--warn)'
        return
      }
      target.textContent = 'Pinging…'
      target.style.color = 'var(--faint)'
      try {
        const result = await api(`/api/ping?address=${encodeURIComponent(address)}`)
        target.textContent = `${result.version || 'Online'} · ${result.players.online}/${result.players.max} players · ${result.latency} ms${result.motd ? ' · ' + result.motd : ''}`
        target.style.color = 'var(--accent)'
      } catch (error) {
        target.textContent = error.message
        target.style.color = 'var(--danger)'
      }
    })

    root.querySelectorAll('.preset').forEach(button => {
      button.addEventListener('click', () => {
        const preset = button.dataset.preset
        if (preset === 'offline') {
          fields.auth.value = 'offline'
          fields.proxy.value = ''
          fields.version.value = 'auto'
        } else if (preset === 'proxy') {
          fields.proxy.value = 'random'
          fields.proxy.focus()
        } else if (preset === 'microsoft') {
          fields.auth.value = 'microsoft'
          fields.msaEmail.focus()
        }
        syncAuth()
      })
    })

    root.querySelector('#deleteBotBtn').addEventListener('click', async event => {
      const button = event.currentTarget
      if (button.dataset.armed !== '1') {
        button.dataset.armed = '1'
        button.innerHTML = `${icon('alert')}<span>Click again to delete</span>`
        setTimeout(() => {
          if (!button.isConnected) return
          button.dataset.armed = ''
          button.innerHTML = `${icon('trash')}<span>Delete bot</span>`
        }, 4000)
        return
      }
      button.disabled = true
      try {
        await api(`/api/bots/${bot.id}`, { method: 'DELETE' })
        closeModal()
        state.activeId = null
        toast('Bot deleted')
      } catch (error) {
        button.disabled = false
        toast(error.message, 'error')
      }
    })

    syncSkin()

    form.addEventListener('submit', async event => {
      event.preventDefault()
      const save = root.querySelector('#saveBotBtn')
      let data
      try {
        data = readBotPayload(root, bot)
      } catch (error) {
        toast(error.message, 'error')
        return
      }
      save.disabled = true
      const previousHtml = save.innerHTML
      save.innerHTML = `<span class="spinner"></span><span>Saving…</span>`
      try {
        let saved
        if (isNew) {
          const result = await api('/api/bots', { method: 'POST', body: data.payload })
          saved = result.bot
          if (data.pendingFile) {
            const formData = new FormData()
            formData.append('skin', data.pendingFile)
            formData.append('model', data.model)
            await api(`/api/bots/${saved.id}/skin/upload`, { method: 'POST', body: formData })
          }
        } else {
          const result = await api(`/api/bots/${bot.id}`, { method: 'PUT', body: data.payload })
          saved = result.bot
          if (data.pendingFile) {
            const formData = new FormData()
            formData.append('skin', data.pendingFile)
            formData.append('model', data.model)
            await api(`/api/bots/${bot.id}/skin/upload`, { method: 'POST', body: formData })
          }
        }
        closeModal()
        if (saved?.id) {
          state.activeId = saved.id
          localStorage.setItem('minepilot:active', saved.id)
        }
        state.viewerKey = ''
        toast(isNew ? 'Pilot created — ready when you are.' : 'Pilot updated')
        await refreshState()
      } catch (error) {
        save.disabled = false
        save.innerHTML = previousHtml
        toast(error.message, 'error')
      }
    })
  })

  if (modal && !state.versions) {
    api('/api/versions').then(result => {
      state.versions = result.versions || []
      renderVersions()
    }).catch(() => {})
  }
}

/* ------------------------------------------------------------------ settings */

function openSettings () {
  openModal('settingsTemplate', root => {
    const form = root.querySelector('#settingsForm')
    form.proxyPool.value = (state.settings.proxyPool || []).join('\n')
    form.randomProxyWhenBlank.checked = Boolean(state.settings.randomProxyWhenBlank)
    form.resumeOnStart.checked = Boolean(state.settings.resumeOnStart)
    form.addEventListener('submit', async event => {
      event.preventDefault()
      const submit = form.querySelector('button[type="submit"]')
      submit.disabled = true
      try {
        const result = await api('/api/settings', {
          method: 'PUT',
          body: {
            proxyPool: form.proxyPool.value,
            randomProxyWhenBlank: form.randomProxyWhenBlank.checked,
            resumeOnStart: form.resumeOnStart.checked
          }
        })
        state.settings = result.settings
        closeModal()
        toast('Connection settings saved')
      } catch (error) {
        toast(error.message, 'error')
      } finally {
        submit.disabled = false
      }
    })
  })
}

/* ----------------------------------------------------------------------- MSA */

let msaOpenFor = null

function openMsa (data) {
  msaOpenFor = data.botId
  const bot = state.bots.find(item => item.id === data.botId)
  const modal = openModal('msaTemplate', root => {
    root.querySelector('#msaTitle').textContent = bot ? `Sign in as ${bot.name}` : 'Link your Microsoft account'
    root.querySelector('#msaCode').textContent = data.userCode || '••••'
    const link = root.querySelector('#msaLink')
    link.href = data.verificationUriComplete || data.verificationUri || 'https://www.microsoft.com/link'
    link.innerHTML = `${icon('external')}<span>Open Microsoft sign-in</span>`
    const copy = root.querySelector('#msaCopy')
    copy.innerHTML = `${icon('copy')}<span>Copy code</span>`
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(data.userCode || '')
        copy.innerHTML = `${icon('check')}<span>Copied</span>`
      } catch {
        toast('Could not copy — select the code manually.', 'warn')
      }
    })
  })
  if (modal) {
    const text = bot ? `${bot.name} is waiting for Microsoft sign-in.` : 'A bot is waiting for Microsoft sign-in.'
    toast(text + ' Check the dashboard for the code.', 'warn')
  }
}

async function refreshState () {
  try {
    const data = await api('/api/state')
    applyState(data)
  } catch {}
}

function applyState (data) {
  if (Array.isArray(data.bots)) state.bots = data.bots
  if (data.settings) state.settings = data.settings
  if (data.meta) state.meta = data.meta
  if (data.logs && typeof data.logs === 'object') {
    state.logs = new Map(Object.entries(data.logs))
  }
  const versionEl = $('#appVersion')
  if (versionEl && data.meta?.version) versionEl.textContent = `v${data.meta.version}`
  renderAll(true)
  renderConsole()
}

/* --------------------------------------------------------------- socket I/O */

function paintServerStatus (online) {
  const status = $('#serverStatus')
  if (!status) return
  const version = state.meta?.version ? `v${state.meta.version}` : ''
  status.innerHTML = `<span class="dot ${online ? 'online' : ''}"></span><span>${online ? 'Dashboard online' : 'Reconnecting…'}</span><span class="side-version" id="appVersion">${version}</span>`
}

socket.on('connect', () => {
  paintServerStatus(true)
})

socket.on('disconnect', () => {
  paintServerStatus(false)
})

socket.on('state', data => {
  applyState(data)
})

socket.on('settings', settings => {
  state.settings = settings
})

socket.on('bots:list', bots => {
  state.bots = bots
  if (!state.bots.some(bot => bot.id === state.activeId)) {
    state.activeId = state.bots[0]?.id || null
    state.autoSig = null
    state.viewerKey = ''
  }
  renderAll(false)
  renderViewport()
})

socket.on('bot:update', bot => {
  const index = state.bots.findIndex(item => item.id === bot.id)
  if (index === -1) state.bots.push(bot)
  else state.bots[index] = { ...state.bots[index], ...bot }
  if (!state.activeId) state.activeId = bot.id
  renderBotList()
  if (bot.id === state.activeId) {
    renderHeader()
    renderStats()
    renderHud()
    renderControls()
    renderAutopilot()
    renderInventory()
    renderViewport()
  }
})

socket.on('bot:status', ({ botId, status }) => {
  if (msaOpenFor === botId && ['error', 'offline', 'online'].includes(status.state) && $('#msaCode')) {
    closeModal()
    msaOpenFor = null
  }
  const bot = state.bots.find(item => item.id === botId)
  if (!bot) return
  bot.status = status
  updateBotListStatus()
  if (botId === state.activeId) {
    renderHeader()
    renderStats()
    renderHud()
    renderViewport()
  }
})

socket.on('bot:viewer', ({ botId, viewer }) => {
  const bot = state.bots.find(item => item.id === botId)
  if (!bot) return
  bot.viewer = viewer
  if (botId === state.activeId) renderViewport(true)
})

socket.on('bot:inventory', ({ botId, inventory }) => {
  const bot = state.bots.find(item => item.id === botId)
  if (!bot) return
  bot.inventory = inventory
  if (botId === state.activeId) {
    renderControls()
    renderInventory()
    renderHud()
  }
})

socket.on('bot:log', entry => {
  pushLog(entry, entry.botId)
})

socket.on('bot:chat', message => {
  pushLog({
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    botId: message.botId,
    time: message.time,
    kind: 'chat',
    username: message.username,
    message: message.message
  }, message.botId)
})

socket.on('bot:msa', data => {
  openMsa(data)
})

socket.on('toast', payload => {
  if (payload?.message) toast(payload.message, payload.kind === 'error' ? 'error' : 'warn')
})

/* ------------------------------------------------------------------- wiring */

function initIcons () {
  $$('[data-icon]').forEach(element => {
    element.insertAdjacentHTML('afterbegin', icon(element.dataset.icon))
  })
  $('#sidebarClose').innerHTML = icon('x')
  $('#menuBtn').innerHTML = icon('menu')
  $('#addBotBtn').innerHTML = icon('plus')
  $('#refreshViewBtn').innerHTML = icon('refresh')
  $('#fullscreenBtn').innerHTML = icon('maximize')
  $('#clearConsoleBtn').innerHTML = icon('trash')
  $('#sendBtn').innerHTML = icon('send')
}

function wireStaticEvents () {
  $('#addBotBtn').addEventListener('click', () => openBotEditor(null))
  $('#emptyAddBtn').addEventListener('click', () => openBotEditor(null))
  $('#editBotBtn').addEventListener('click', () => {
    const bot = activeBot()
    if (bot) openBotEditor(bot)
  })
  $('#settingsBtn').addEventListener('click', openSettings)

  $('#connectBtn').addEventListener('click', async () => {
    const bot = activeBot()
    if (!bot) return
    const st = bot.status?.state
    const canDisconnect = st === 'online' || st === 'connecting' || st === 'reconnecting' || st === 'stopping'
    if (!canDisconnect && !bot.host) {
      toast('Add a server address first', 'warn')
      openBotEditor(bot)
      return
    }
    const button = $('#connectBtn')
    button.disabled = true
    try {
      if (canDisconnect) {
        await api(`/api/bots/${bot.id}/disconnect`, { method: 'POST' })
      } else {
        await api(`/api/bots/${bot.id}/connect`, { method: 'POST' })
      }
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      button.disabled = false
    }
  })

  $('#restartBtn').addEventListener('click', async () => {
    const bot = activeBot()
    if (!bot) return
    try {
      await api(`/api/bots/${bot.id}/restart`, { method: 'POST' })
      toast('Restarting the pilot')
    } catch (error) {
      toast(error.message, 'error')
    }
  })

  $('#viewerConnectBtn').addEventListener('click', () => {
    const bot = activeBot()
    if (!bot) return
    $('#connectBtn').click()
  })

  $$('#viewModeToggle button').forEach(button => {
    button.addEventListener('click', async () => {
      const bot = activeBot()
      if (!bot) return
      try {
        await api(`/api/bots/${bot.id}/view`, { method: 'POST', body: { mode: button.dataset.mode } })
        state.viewerKey = ''
      } catch (error) {
        toast(error.message, 'error')
      }
    })
  })

  $('#controlToggle').addEventListener('click', () => {
    state.controlMode = !state.controlMode
    localStorage.setItem('minepilot:control', state.controlMode ? '1' : '0')
    renderViewport()
  })

  $('#refreshViewBtn').addEventListener('click', () => {
    const bot = activeBot()
    if (!bot?.viewer?.ready) return
    state.viewerKey = ''
    renderViewport(true)
  })

  $('#fullscreenBtn').addEventListener('click', () => {
    const card = $('#viewportCard')
    if (!document.fullscreenElement) card.requestFullscreen?.().catch(() => {})
    else document.exitFullscreen?.()
  })

  document.addEventListener('fullscreenchange', () => {
    const full = Boolean(document.fullscreenElement)
    $('#fullscreenBtn').innerHTML = icon(full ? 'chevron' : 'maximize')
  })

  $('#autoscrollBtn').addEventListener('click', () => {
    state.autoscroll = !state.autoscroll
    $('#autoscrollBtn').setAttribute('aria-pressed', String(state.autoscroll))
    if (state.autoscroll) {
      const body = $('#consoleBody')
      body.scrollTop = body.scrollHeight
    }
  })

  $('#clearConsoleBtn').addEventListener('click', () => {
    const bot = activeBot()
    if (!bot) return
    state.logs.set(bot.id, [])
    renderConsole()
  })

  $$('#consoleTabs button').forEach(button => {
    button.addEventListener('click', () => {
      state.tab = button.dataset.tab
      $$('#consoleTabs button').forEach(item => item.classList.toggle('active', item === button))
      renderConsole()
    })
  })

  $('#chatForm').addEventListener('submit', async event => {
    event.preventDefault()
    const input = $('#chatInput')
    const message = input.value.trim()
    const bot = activeBot()
    if (!bot || !message) return
    const wasAtBottom = $('#consoleBody').scrollHeight - $('#consoleBody').scrollTop - $('#consoleBody').clientHeight < 80
    try {
      await api(`/api/bots/${bot.id}/chat`, { method: 'POST', body: { message } })
      input.value = ''
      if (wasAtBottom) {
        const body = $('#consoleBody')
        body.scrollTop = body.scrollHeight
      }
    } catch (error) {
      toast(error.message, 'error')
    }
  })

  $('#loginBtn').addEventListener('click', async () => {
    const bot = activeBot()
    const password = $('#authPassword').value
    if (!bot) return
    if (!password) return toast('Enter the server password', 'warn')
    try {
      await api(`/api/bots/${bot.id}/auth`, { method: 'POST', body: { type: 'login', password } })
      $('#authPassword').value = ''
      toast('Login command sent')
    } catch (error) {
      toast(error.message, 'error')
    }
  })

  $('#registerBtn').addEventListener('click', async () => {
    const bot = activeBot()
    const password = $('#authPassword').value
    if (!bot) return
    if (!password) return toast('Enter a password to register with', 'warn')
    try {
      await api(`/api/bots/${bot.id}/auth`, { method: 'POST', body: { type: 'register', password } })
      $('#authPassword').value = ''
      toast('Register command sent')
    } catch (error) {
      toast(error.message, 'error')
    }
  })

  $('#authPassword').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault()
      $('#loginBtn').click()
    }
  })

  $$('[data-action]').forEach(button => {
    const action = button.dataset.action
    if (action === 'attack') {
      let timer = null
      const start = event => {
        if (event.button !== undefined && event.button !== 0) return
        if (button.disabled) return
        performAction('attack')
        clearInterval(timer)
        timer = setInterval(() => {
          if (button.disabled || !activeBot()) return clearInterval(timer)
          performAction('attack')
        }, 520)
      }
      const stop = () => clearInterval(timer)
      button.addEventListener('pointerdown', start)
      button.addEventListener('pointerup', stop)
      button.addEventListener('pointerleave', stop)
      button.addEventListener('pointercancel', stop)
    } else {
      button.addEventListener('click', () => performAction(action))
    }
  })

  $$('.move-pad button').forEach(button => {
    const name = button.dataset.move
    const press = value => event => {
      event.preventDefault()
      if (button.disabled) return
      if (value) button.setPointerCapture?.(event.pointerId)
      setMove(name, value)
    }
    button.addEventListener('pointerdown', press(true))
    button.addEventListener('pointerup', press(false))
    button.addEventListener('pointercancel', press(false))
    button.addEventListener('lostpointercapture', press(false))
  })

  $('#autopilotMaster').addEventListener('change', event => {
    const value = event.currentTarget.checked
    $$('#autoList [data-auto]').forEach(input => { input.checked = value })
  })

  $('#saveAutoBtn').addEventListener('click', async () => {
    const bot = activeBot()
    if (!bot) return
    const button = $('#saveAutoBtn')
    button.disabled = true
    try {
      const result = await api(`/api/bots/${bot.id}`, { method: 'PUT', body: { autoPilot: collectorAutopilot() } })
      const index = state.bots.findIndex(item => item.id === bot.id)
      if (index !== -1) state.bots[index] = { ...state.bots[index], ...result.bot }
      state.autoSig = null
      renderAutopilot(true)
      toast('Automation saved')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      button.disabled = false
    }
  })

  $('#inventoryToggle').addEventListener('click', () => {
    state.inventoryAll = !state.inventoryAll
    renderInventory()
  })

  $('#menuBtn').addEventListener('click', () => {
    $('#sidebar').classList.add('open')
    $('#scrim').classList.add('visible')
  })
  const closeSidebar = () => {
    $('#sidebar').classList.remove('open')
    $('#scrim').classList.remove('visible')
  }
  $('#sidebarClose').addEventListener('click', closeSidebar)
  $('#scrim').addEventListener('click', closeSidebar)
  $$('.bot-item').length // no-op; selection handled per item

  // Pointer-lock controls
  const layer = $('#controlLayer')
  layer.addEventListener('click', requestLock)
  layer.addEventListener('contextmenu', event => event.preventDefault())
  document.addEventListener('pointerlockchange', () => setLocked(document.pointerLockElement === layer))
  document.addEventListener('mousemove', event => {
    if (!state.locked) return
    socket.emit('look', { botId: state.activeId, dx: event.movementX, dy: event.movementY, sensitivity: 0.0022 })
  })
  layer.addEventListener('mousedown', event => {
    if (!state.locked) return
    event.preventDefault()
    if (event.button === 0) performAction('attack')
    if (event.button === 2) performAction('use')
  })

  const keyMap = {
    KeyW: 'forward',
    KeyA: 'left',
    KeyS: 'back',
    KeyD: 'right',
    Space: 'jump',
    ShiftLeft: 'sneak',
    ShiftRight: 'sneak',
    ControlLeft: 'sprint'
  }
  document.addEventListener('keydown', event => {
    if (!state.locked) return
    if (keyMap[event.code]) {
      event.preventDefault()
      if (!event.repeat) setMove(keyMap[event.code], true)
      return
    }
    if (/^Digit[1-9]$/.test(event.code)) {
      event.preventDefault()
      performAction('selectSlot', { slot: Number(event.code.slice(5)) - 1 })
      return
    }
    if (event.code === 'KeyQ') {
      event.preventDefault()
      performAction('drop')
    }
  })
  document.addEventListener('keyup', event => {
    if (!state.locked) return
    if (keyMap[event.code]) {
      event.preventDefault()
      setMove(keyMap[event.code], false)
    }
  })
  window.addEventListener('blur', () => {
    clearMovement()
    if (state.locked) document.exitPointerLock?.()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearMovement()
  })

  // Touch sticks
  const stick = $('#touchStick')
  const knob = stick.querySelector('span')
  let stickPointer = null
  const stickRadius = 38
  const updateStick = event => {
    const rect = stick.getBoundingClientRect()
    const dx = event.clientX - (rect.left + rect.width / 2)
    const dy = event.clientY - (rect.top + rect.height / 2)
    const distance = Math.min(stickRadius, Math.hypot(dx, dy))
    const angle = Math.atan2(dy, dx)
    const x = Math.cos(angle) * distance
    const y = Math.sin(angle) * distance
    knob.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`
    const nx = x / stickRadius
    const ny = y / stickRadius
    setMove('right', nx > 0.35)
    setMove('left', nx < -0.35)
    setMove('back', ny > 0.35)
    setMove('forward', ny < -0.35)
  }
  stick.addEventListener('pointerdown', event => {
    if (!activeBot()?.viewer?.ready) return
    stickPointer = event.pointerId
    stick.setPointerCapture(event.pointerId)
    updateStick(event)
  })
  stick.addEventListener('pointermove', event => {
    if (event.pointerId !== stickPointer) return
    updateStick(event)
  })
  const endStick = () => {
    stickPointer = null
    knob.style.transform = 'translate(-50%, -50%)'
    setMove('forward', false)
    setMove('back', false)
    setMove('left', false)
    setMove('right', false)
  }
  stick.addEventListener('pointerup', endStick)
  stick.addEventListener('pointercancel', endStick)

  const look = $('#touchLook')
  let lookPointer = null
  let lastLook = null
  look.addEventListener('pointerdown', event => {
    if (!activeBot()?.viewer?.ready) return
    lookPointer = event.pointerId
    lastLook = { x: event.clientX, y: event.clientY }
    look.setPointerCapture(event.pointerId)
  })
  look.addEventListener('pointermove', event => {
    if (event.pointerId !== lookPointer || !lastLook) return
    const dx = event.clientX - lastLook.x
    const dy = event.clientY - lastLook.y
    lastLook = { x: event.clientX, y: event.clientY }
    socket.emit('look', { botId: state.activeId, dx: dx * 1.4, dy: dy * 1.4, sensitivity: 0.003 })
  })
  const endLook = () => { lookPointer = null; lastLook = null }
  look.addEventListener('pointerup', endLook)
  look.addEventListener('pointercancel', endLook)

  $$('[data-touch-action]').forEach(button => {
    const action = button.dataset.touchAction
    if (action === 'attack' || action === 'use') {
      button.addEventListener('click', () => performAction(action))
      return
    }
    const press = value => event => {
      event.preventDefault()
      sendControl(action, value)
      button.classList.toggle('pressed', value)
    }
    button.addEventListener('pointerdown', press(true))
    button.addEventListener('pointerup', press(false))
    button.addEventListener('pointercancel', press(false))
    button.addEventListener('pointerleave', press(false))
  })

  window.addEventListener('beforeunload', () => {
    clearMovement()
  })
}

async function boot () {
  initIcons()
  wireStaticEvents()
  state.autoscroll = true
  $('#autoscrollBtn').setAttribute('aria-pressed', 'true')
  $('#controlToggle').setAttribute('aria-pressed', String(state.controlMode))
  try {
    const versions = await api('/api/versions')
    state.versions = versions.versions || []
  } catch {}
  refreshState()
}

boot()
