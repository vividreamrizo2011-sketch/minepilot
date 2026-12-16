'use strict'

const net = require('net')
const { SocksClient } = require('socks')
const { randomPick } = require('./util')

function safeProxyLabel (kind, host, port) {
  const shownHost = host.includes(':') ? `[${host}]` : host
  return `${kind} ${shownHost}:${port}`
}

function parseProxy (raw) {
  let value = String(raw ?? '').trim()
  if (!value) return null

  if (net.isIP(value)) {
    return {
      kind: 'bind',
      localAddress: value,
      label: `Local interface ${value}`
    }
  }

  if (!value.includes('://')) value = 'socks5://' + value
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('That proxy address is not valid. Try socks5://host:port or http://host:port')
  }

  const scheme = url.protocol.replace(':', '').toLowerCase()
  if (!['socks5', 'socks5h', 'socks', 'http', 'https'].includes(scheme)) {
    throw new Error('Only SOCKS5 and HTTP proxies are supported')
  }
  if (!url.hostname) throw new Error('The proxy address is missing a host')
  const defaultPort = scheme.startsWith('socks') ? 1080 : 8080
  const port = url.port ? Number(url.port) : defaultPort
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('The proxy port is not valid')

  const credentials = url.username || url.password
    ? {
        username: decodeURIComponent(url.username || ''),
        password: decodeURIComponent(url.password || '')
      }
    : null

  if (scheme.startsWith('socks')) {
    return {
      kind: 'socks5',
      host: url.hostname,
      port,
      credentials,
      label: safeProxyLabel('SOCKS5 proxy', url.hostname, port)
    }
  }

  return {
    kind: 'http',
    host: url.hostname,
    port,
    credentials,
    secure: scheme === 'https',
    label: safeProxyLabel('HTTP proxy', url.hostname, port)
  }
}

function resolveRoute (proxyValue, settings = {}) {
  let raw = String(proxyValue ?? '').trim()
  if (!raw && settings.randomProxyWhenBlank && Array.isArray(settings.proxyPool) && settings.proxyPool.length) {
    raw = randomPick(settings.proxyPool)
  }
  if (!raw || raw.toLowerCase() === 'direct' || raw.toLowerCase() === 'none') {
    return { kind: 'direct', label: 'Direct connection' }
  }
  if (raw.toLowerCase() === 'random') {
    if (Array.isArray(settings.proxyPool) && settings.proxyPool.length) {
      raw = randomPick(settings.proxyPool)
    } else {
      return { kind: 'direct', label: 'Direct connection (proxy pool is empty)' }
    }
  }
  return parseProxy(raw)
}

function withTimeout (promise, timeoutMs, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message || 'Connection timed out')), timeoutMs)
    promise.then(value => {
      clearTimeout(timer)
      resolve(value)
    }, error => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

function connectDirectWithBind (route, host, port) {
  return withTimeout(new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, localAddress: route.localAddress })
    const onError = error => {
      socket.destroy()
      reject(new Error(`Could not bind to ${route.localAddress}: ${error.message}`))
    }
    socket.once('error', onError)
    socket.once('connect', () => {
      socket.removeListener('error', onError)
      resolve(socket)
    })
  }), 15000, 'The server connection timed out')
}

async function connectSocks (route, host, port) {
  const info = await withTimeout(SocksClient.createConnection({
    proxy: {
      host: route.host,
      port: route.port,
      type: 5,
      userId: route.credentials?.username,
      password: route.credentials?.password
    },
    command: 'connect',
    destination: { host, port },
    timeout: 14000
  }), 16000, 'The SOCKS5 proxy timed out')
  return info.socket
}

function connectHttpProxy (route, host, port) {
  return withTimeout(new Promise((resolve, reject) => {
    const socket = net.connect(route.port, route.host)
    let settled = false
    let buffer = Buffer.alloc(0)

    const fail = error => {
      if (settled) return
      settled = true
      socket.destroy()
      reject(error instanceof Error ? error : new Error(String(error)))
    }

    socket.setTimeout(15000, () => fail(new Error('The HTTP proxy timed out')))
    socket.once('error', fail)

    socket.once('connect', () => {
      const auth = route.credentials
        ? 'Proxy-Authorization: Basic ' + Buffer.from(`${route.credentials.username}:${route.credentials.password}`).toString('base64') + '\r\n'
        : ''
      socket.write(
        `CONNECT ${host}:${port} HTTP/1.1\r\n` +
        `Host: ${host}:${port}\r\n` +
        'Proxy-Connection: Keep-Alive\r\n' +
        auth +
        '\r\n'
      )
    })

    const onData = chunk => {
      buffer = Buffer.concat([buffer, chunk])
      const end = buffer.indexOf('\r\n\r\n')
      if (end === -1) {
        if (buffer.length > 32 * 1024) fail(new Error('The proxy sent an unexpectedly large response'))
        return
      }
      if (settled) return
      const header = buffer.subarray(0, end).toString('utf8')
      const statusLine = header.split('\r\n')[0] || ''
      const match = statusLine.match(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/i)
      const status = match ? Number(match[1]) : 0
      if (status !== 200) {
        fail(new Error(`The HTTP proxy refused the connection (${statusLine || 'unknown response'})`))
        return
      }
      settled = true
      socket.setTimeout(0)
      socket.removeListener('data', onData)
      socket.removeListener('error', fail)
      socket.pause()
      const rest = buffer.subarray(end + 4)
      if (rest.length) socket.unshift(rest)
      socket.resume()
      resolve(socket)
    }

    socket.on('data', onData)
  }), 16000, 'The HTTP proxy timed out')
}

async function openTunnel (route, host, port) {
  if (route.kind === 'direct') {
    throw new Error('Direct routes do not need a custom tunnel')
  }
  if (route.kind === 'bind') return connectDirectWithBind(route, host, port)
  if (route.kind === 'socks5') return connectSocks(route, host, port)
  if (route.kind === 'http') return connectHttpProxy(route, host, port)
  throw new Error('Unknown connection route')
}

function buildProxyConnect (route, host, port) {
  return client => {
    let settled = false
    openTunnel(route, host, port).then(socket => {
      if (settled) {
        socket.destroy()
        return
      }
      settled = true
      socket.on('error', error => client.emit('error', error))
      client.setSocket(socket)
      client.emit('connect')
    }).catch(error => {
      if (settled) return
      settled = true
      client.emit('error', new Error(`${route.kind === 'bind' ? 'Interface bind' : 'Proxy'} failed: ${error.message}`))
    })
  }
}

module.exports = {
  parseProxy,
  resolveRoute,
  openTunnel,
  buildProxyConnect
}
