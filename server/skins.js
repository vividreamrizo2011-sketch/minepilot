'use strict'

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { isValidHttpUrl, randomSeed } = require('./util')

const USER_AGENT = 'MinePilot/1.0 (+local Minecraft bot dashboard)'
const skinCache = new Map()
const CACHE_TTL_MS = 10 * 60 * 1000

function pngInfo (buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null
  const signature = buffer.subarray(0, 8).toString('hex')
  if (signature !== '89504e470d0a1a0a') return null
  if (buffer.subarray(12, 16).toString('ascii') !== 'IHDR') return null
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  if (!width || !height || width > 512 || height > 512) return null
  if (width < 64 || height < 32 || width % 64 !== 0 || height % 32 !== 0) return null
  return { width, height }
}

async function fetchWithTimeout (url, options = {}, timeout = 12000) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'user-agent': USER_AGENT,
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(timeout)
  })
  return response
}

async function downloadSkinBuffer (url) {
  if (!isValidHttpUrl(url)) throw new Error('Skin URL must start with http:// or https://')
  let response
  try {
    response = await fetchWithTimeout(url)
  } catch (error) {
    throw new Error(`Could not download that skin (${error.name === 'TimeoutError' ? 'timed out' : error.message})`)
  }
  if (!response.ok) throw new Error(`Skin download failed with HTTP ${response.status}`)
  const length = Number(response.headers.get('content-length') || 0)
  if (length > 4 * 1024 * 1024) throw new Error('Skin file is larger than 4 MB')
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length > 4 * 1024 * 1024) throw new Error('Skin file is larger than 4 MB')
  const info = pngInfo(buffer)
  if (!info) throw new Error('That file is not a valid Minecraft skin PNG (64×64 or 64×32 expected)')
  return { buffer, info }
}

function saveSkinFile (skinDir, buffer, hint = 'skin') {
  const info = pngInfo(buffer)
  if (!info) throw new Error('Invalid skin image. Use a 64×64 or 64×32 PNG skin.')
  const safeHint = String(hint).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'skin'
  const hash = crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 16)
  const filename = `${safeHint}-${hash}.png`
  const target = path.join(skinDir, filename)
  if (!fs.existsSync(target)) fs.writeFileSync(target, buffer)
  return `/skins/${filename}`
}

async function fetchPlayerDb (username) {
  const response = await fetchWithTimeout(`https://playerdb.co/api/player/minecraft/${encodeURIComponent(username)}`, {
    headers: { accept: 'application/json' }
  })
  if (!response.ok) throw new Error(`Player lookup returned HTTP ${response.status}`)
  const json = await response.json()
  const player = json?.data?.player
  if (!json?.success || !player) throw new Error('Player not found')
  return {
    uuid: player.raw_id || player.id || '',
    name: player.username || username,
    skinUrl: player.skin_texture || player.skinTexture || '',
    model: player?.meta?.model === 'slim' ? 'slim' : null
  }
}

async function fetchMojangProfile (username) {
  const lookup = await fetchWithTimeout(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`, {
    headers: { accept: 'application/json' }
  })
  if (!lookup.ok) throw new Error(`Mojang lookup returned HTTP ${lookup.status}`)
  const profile = await lookup.json()
  if (!profile?.id) throw new Error('Player not found')

  const session = await fetchWithTimeout(`https://sessionserver.mojang.com/session/minecraft/profile/${profile.id}`, {
    headers: { accept: 'application/json' }
  })
  if (!session.ok) throw new Error(`Mojang session lookup returned HTTP ${session.status}`)
  const sessionData = await session.json()
  const property = (sessionData.properties || []).find(item => item.name === 'textures')
  if (!property?.value) throw new Error('That player has no skin texture')
  const decoded = JSON.parse(Buffer.from(property.value, 'base64').toString('utf8'))
  const skinUrl = decoded?.textures?.SKIN?.url
  if (!skinUrl) throw new Error('That player has no skin texture')
  return {
    uuid: profile.id,
    name: profile.name || username,
    skinUrl,
    model: decoded?.textures?.SKIN?.metadata?.model === 'slim' ? 'slim' : 'classic'
  }
}

async function resolveUsername (username, preferredModel, skinDir) {
  const clean = String(username || '').trim()
  if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) {
    throw new Error('Enter a valid Minecraft username (3–16 letters, numbers or underscores)')
  }
  const cacheKey = `username:${clean.toLowerCase()}:${preferredModel}`
  const cached = skinCache.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.skin

  let profile = null
  let lookupError = null
  try {
    profile = await fetchPlayerDb(clean)
  } catch (error) {
    lookupError = error
  }
  if (!profile?.skinUrl) {
    try {
      profile = await fetchMojangProfile(clean)
    } catch (error) {
      throw new Error(`Could not find a skin for “${clean}”. ${lookupError?.message || error.message}`)
    }
  }

  const { buffer, info } = await downloadSkinBuffer(profile.skinUrl)
  const localUrl = saveSkinFile(skinDir, buffer, profile.name || clean)
  const skin = {
    type: 'username',
    value: clean,
    model: profile.model || (preferredModel === 'slim' ? 'slim' : 'classic'),
    localUrl,
    sourceUrl: profile.skinUrl,
    seed: randomSeed(),
    updatedAt: new Date().toISOString(),
    size: info
  }
  skinCache.set(cacheKey, { at: Date.now(), skin })
  return skin
}

async function resolveUrlSkin (url, model, skinDir) {
  const clean = String(url || '').trim()
  const cacheKey = `url:${clean}:${model}`
  const cached = skinCache.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.skin
  const { buffer, info } = await downloadSkinBuffer(clean)
  const localUrl = saveSkinFile(skinDir, buffer, 'url-skin')
  const skin = {
    type: 'url',
    value: clean,
    model: model === 'slim' ? 'slim' : 'classic',
    localUrl,
    sourceUrl: clean,
    seed: randomSeed(),
    updatedAt: new Date().toISOString(),
    size: info
  }
  skinCache.set(cacheKey, { at: Date.now(), skin })
  return skin
}

function localSkinExists (skinDir, localUrl) {
  if (typeof localUrl !== 'string' || !/^\/skins\/[A-Za-z0-9._-]+\.png$/.test(localUrl)) return false
  const file = path.join(skinDir, path.basename(localUrl))
  return fs.existsSync(file)
}

async function resolveSkinInput (input, { skinDir, previous } = {}) {
  const raw = input || previous || {}
  const type = ['default', 'username', 'url', 'upload'].includes(raw.type) ? raw.type : 'default'
  const model = raw.model === 'slim' ? 'slim' : 'classic'
  const seed = String(raw.seed || previous?.seed || randomSeed()).replace(/[^a-z0-9]/gi, '').slice(0, 32) || randomSeed()

  if (type === 'default') {
    return {
      type,
      value: '',
      model,
      localUrl: '',
      sourceUrl: '',
      seed,
      updatedAt: new Date().toISOString()
    }
  }

  if (type === 'upload') {
    if (!localSkinExists(skinDir, raw.localUrl)) throw new Error('Upload a skin image first')
    return {
      type,
      value: '',
      model,
      localUrl: raw.localUrl,
      sourceUrl: raw.sourceUrl || '',
      seed,
      updatedAt: new Date().toISOString()
    }
  }

  if (raw.localUrl && localSkinExists(skinDir, raw.localUrl) && raw.sourceUrl) {
    return {
      type,
      value: String(raw.value || '').trim().slice(0, 2048),
      model,
      localUrl: raw.localUrl,
      sourceUrl: raw.sourceUrl,
      seed,
      updatedAt: new Date().toISOString()
    }
  }

  if (type === 'username') {
    return resolveUsername(raw.value, model, skinDir)
  }

  if (type === 'url') {
    if (!raw.value) throw new Error('Paste a direct skin PNG URL')
    return resolveUrlSkin(raw.value, model, skinDir)
  }

  throw new Error('Unsupported skin type')
}

async function resolveUploadedSkin (file, model, skinDir) {
  if (!file || !file.buffer) throw new Error('Choose a skin image first')
  if (file.size > 2 * 1024 * 1024) throw new Error('Skin uploads must be smaller than 2 MB')
  const info = pngInfo(file.buffer)
  if (!info) throw new Error('Upload a valid Minecraft skin PNG (64×64 or 64×32)')
  const localUrl = saveSkinFile(skinDir, file.buffer, 'upload')
  return {
    type: 'upload',
    value: '',
    model: model === 'slim' ? 'slim' : 'classic',
    localUrl,
    sourceUrl: '',
    seed: randomSeed(),
    updatedAt: new Date().toISOString(),
    size: info
  }
}

module.exports = {
  resolveSkinInput,
  resolveUploadedSkin,
  pngInfo,
  localSkinExists
}
