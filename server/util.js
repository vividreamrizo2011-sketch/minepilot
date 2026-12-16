'use strict'

const net = require('net')
const crypto = require('crypto')

const NAME_RE = /^[A-Za-z0-9_]{3,16}$/

const ADJECTIVES = [
  'Calm', 'Swift', 'Lucky', 'Brave', 'Quiet', 'Mossy', 'Solar', 'Frosty', 'Amber',
  'Cosmic', 'Gentle', 'Wild', 'Pixel', 'Silver', 'Golden', 'Hidden', 'Breezy', 'Cozy'
]

const NOUNS = [
  'Pilot', 'Comet', 'Fox', 'Sparrow', 'Badger', 'Willow', 'Pebble', 'Otter', 'Falcon',
  'Maple', 'Cedar', 'Ember', 'Harbor', 'Meadow', 'Raven', 'Sable', 'Tundra', 'Wren'
]

function randomName () {
  for (let i = 0; i < 30; i++) {
    const adjective = randomPick(ADJECTIVES)
    const noun = randomPick(NOUNS)
    const number = Math.floor(Math.random() * 90 + 10)
    const name = `${adjective}${noun}${number}`
    if (NAME_RE.test(name)) return name
  }
  return 'Pilot' + Math.floor(1000 + Math.random() * 9000)
}

function randomPick (items) {
  return items[Math.floor(Math.random() * items.length)]
}

function randomSeed () {
  return crypto.randomBytes(8).toString('hex')
}

function parsePort (value) {
  if (value === undefined || value === null || value === '') return null
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Port must be a whole number between 1 and 65535')
  }
  return port
}

function parseServerAddress (input, portOverride) {
  let value = String(input ?? '').trim()
  if (!value) throw new Error('Server address is required')
  value = value.replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '').trim()
  if (!value) throw new Error('Server address is required')

  let host = value
  let port = null

  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end === -1) throw new Error('That IPv6 address is missing a closing bracket')
    host = value.slice(1, end)
    const rest = value.slice(end + 1)
    if (rest.startsWith(':')) port = parsePort(rest.slice(1))
    else if (rest) throw new Error('Unexpected characters after the IPv6 address')
  } else if (value.split(':').length === 2) {
    const [left, right] = value.split(':')
    host = left
    port = parsePort(right)
  } else if (net.isIPv6(value)) {
    host = value
  } else if (value.includes(':')) {
    throw new Error('Use host:port for the server address (IPv6 addresses need [brackets])')
  }

  host = host.trim()
  if (!host) throw new Error('Server address is required')
  if (host.length > 253) throw new Error('That server address is too long')
  if (/[\s/\\]/.test(host)) throw new Error('Server address contains invalid characters')

  const finalPort = port ?? parsePort(portOverride) ?? 25565
  return { host, port: finalPort }
}

function formatAddress (host, port) {
  const shown = host.includes(':') ? `[${host}]` : host
  return port === 25565 ? shown : `${shown}:${port}`
}

function validateOfflineName (name) {
  const value = String(name ?? '').trim()
  if (!NAME_RE.test(value)) {
    throw new Error('Bot name must be 3–16 characters using letters, numbers or underscores')
  }
  return value
}

function cleanText (value, maxLength = 1200) {
  let text = String(value ?? '')
    .replace(/\u00a7[0-9a-fk-or]/gi, '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
  if (text.length > maxLength) text = text.slice(0, maxLength) + '…'
  return text
}

function stripMotd (description) {
  if (description === null || description === undefined) return ''
  if (typeof description === 'string') return cleanText(description)
  if (Array.isArray(description)) return description.map(stripMotd).join('')
  if (typeof description === 'object') {
    let text = ''
    if (typeof description.text === 'string') text += description.text
    if (typeof description.translate === 'string' && !description.text) text += description.translate
    if (Array.isArray(description.extra)) text += description.extra.map(stripMotd).join('')
    if (description.with) text += stripMotd(description.with)
    return cleanText(text)
  }
  return ''
}

function maskCommand (text) {
  const raw = String(text ?? '').trim()
  if (!raw) return raw
  const match = raw.match(/^\/(login|register|reg|l|changepassword|cp)\b/i)
  if (!match) return raw
  return `/${match[1].toLowerCase()} ••••••••`
}

function isSensitiveCommand (text) {
  return /^\/(login|register|reg|l|changepassword|cp)\b/i.test(String(text ?? '').trim())
}

function makeTemplate (template, vars) {
  let out = String(template || '').trim()
  if (!out) return ''
  for (const [key, value] of Object.entries(vars)) {
    out = out.split(`{${key}}`).join(String(value ?? ''))
  }
  return out.replace(/[\r\n]+/g, ' ').trim()
}

function normalizeProxyPool (pool) {
  const values = Array.isArray(pool) ? pool : String(pool ?? '').split(/\r?\n/)
  const seen = new Set()
  const result = []
  for (const value of values) {
    const clean = String(value ?? '').trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    result.push(clean)
    if (result.length >= 100) break
  }
  return result
}

function isValidHttpUrl (value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function chatToString (message) {
  if (message === null || message === undefined) return ''
  try {
    if (typeof message.toString === 'function') return cleanText(message.toString())
    return cleanText(message)
  } catch {
    return ''
  }
}

function clamp (value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function round (value, places = 2) {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

function sleep (ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

module.exports = {
  NAME_RE,
  randomName,
  randomSeed,
  randomPick,
  parsePort,
  parseServerAddress,
  formatAddress,
  validateOfflineName,
  cleanText,
  stripMotd,
  maskCommand,
  isSensitiveCommand,
  makeTemplate,
  normalizeProxyPool,
  isValidHttpUrl,
  chatToString,
  clamp,
  round,
  sleep
}
