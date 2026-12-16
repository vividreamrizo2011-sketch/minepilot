'use strict'

const http = require('http')
const net = require('net')

const HOP_HEADERS = new Set([
  'host', 'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade'
])

function filterHeaders (headers) {
  const result = {}
  for (const [key, value] of Object.entries(headers)) {
    if (HOP_HEADERS.has(key.toLowerCase())) continue
    if (value === undefined) continue
    result[key] = value
  }
  return result
}

function createViewerProxy ({ getPort, log = console.warn }) {
  function handleHttp (req, res) {
    const original = req.originalUrl || req.url
    const match = original.match(/^\/viewer\/([\w-]+)(\/.*)?$/)
    const botId = match && match[1]
    if (!botId) {
      res.statusCode = 404
      res.end('Not found')
      return
    }
    if (!match[2]) {
      res.redirect(301, `/viewer/${botId}/`)
      return
    }
    const port = getPort(botId)
    if (!port) {
      res.statusCode = 404
      res.setHeader('content-type', 'text/plain; charset=utf-8')
      res.end('The live view for this bot is not running.')
      return
    }

    const upstream = http.request({
      host: '127.0.0.1',
      port,
      method: req.method,
      path: original,
      headers: filterHeaders(req.headers)
    }, upstreamRes => {
      res.writeHead(upstreamRes.statusCode || 502, filterHeaders(upstreamRes.headers))
      upstreamRes.pipe(res)
    })

    upstream.setTimeout(20000, () => upstream.destroy(new Error('Viewer proxy timed out')))
    upstream.on('error', error => {
      if (!res.headersSent) {
        res.statusCode = 502
        res.setHeader('content-type', 'text/plain; charset=utf-8')
        res.end(`The live view is not responding (${error.message}).`)
      } else {
        res.destroy()
      }
    })

    req.pipe(upstream)
  }

  function handleUpgrade (req, socket, head) {
    const url = req.url || ''
    const match = url.match(/^\/viewer\/([\w-]+)\//)
    const botId = match && match[1]
    const port = botId && getPort(botId)
    if (!port) {
      socket.end('HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n')
      return
    }

    const upstream = net.connect(port, '127.0.0.1', () => {
      const headers = filterHeaders(req.headers)
      const lines = [`GET ${req.url} HTTP/1.1`]
      lines.push(`host: 127.0.0.1:${port}`)
      lines.push('connection: Upgrade')
      lines.push('upgrade: websocket')
      for (const [key, value] of Object.entries(headers)) {
        if (Array.isArray(value)) {
          for (const item of value) lines.push(`${key}: ${item}`)
        } else {
          lines.push(`${key}: ${value}`)
        }
      }
      lines.push('', '')
      upstream.write(lines.join('\r\n'))
      if (head && head.length) upstream.write(head)
      upstream.pipe(socket)
      socket.pipe(upstream)
    })

    upstream.setTimeout(65000, () => upstream.destroy())
    upstream.on('error', error => {
      log(`[viewer] Proxy socket error for ${botId}: ${error.message}`)
      socket.destroy()
    })
    socket.on('error', () => upstream.destroy())
  }

  return { handleHttp, handleUpgrade }
}

module.exports = { createViewerProxy }
