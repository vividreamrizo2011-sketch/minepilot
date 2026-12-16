'use strict'

const fs = require('fs')
const path = require('path')
const express = require('express')
const http = require('http')
const { Server } = require('socket.io')
const { WorldView } = require('prismarine-viewer/viewer/lib/worldView')
const { supportedVersions } = require('prismarine-viewer/viewer/lib/version')

const viewerPackage = path.dirname(require.resolve('prismarine-viewer/package.json'))
const viewerPublic = path.join(viewerPackage, 'public')

function supportsVersion (version) {
  if (!version) return true
  if (supportedVersions.includes(version)) return true
  const major = String(version).split('.').slice(0, 2).join('.')
  return supportedVersions.some(supported => String(supported).split('.').slice(0, 2).join('.') === major)
}

function closeServer (server) {
  return new Promise(resolve => {
    if (!server.listening) return resolve()
    server.close(() => resolve())
    try {
      server.closeIdleConnections?.()
    } catch {}
  })
}

async function createViewer (bot, { prefix, firstPerson = true, viewDistance = 5 }) {
  if (!bot || !bot.entity || !bot.world) throw new Error('The bot is not in a world yet')
  if (!supportsVersion(bot.version)) {
    throw new Error(`The 3D viewer does not have assets for Minecraft ${bot.version}`)
  }

  const app = express()
  app.use(prefix + '/', express.static(viewerPublic, {
    maxAge: '1d',
    immutable: true,
    fallthrough: false
  }))

  const server = http.createServer(app)
  const io = new Server(server, {
    path: prefix + '/socket.io',
    serveClient: false,
    pingInterval: 10000,
    pingTimeout: 20000
  })

  const clients = []
  let closed = false

  io.on('connection', socket => {
    if (closed || !bot.entity) {
      socket.disconnect(true)
      return
    }

    const worldView = new WorldView(bot.world, viewDistance, bot.entity.position, socket)
    const entry = { socket, worldView, onMove: null }
    clients.push(entry)

    socket.emit('version', bot.version)

    worldView.on('blockClicked', (block, face, button) => {
      bot.emit('viewer:blockClicked', block, face, button)
    })

    const sendPosition = () => {
      if (closed || !bot.entity) return
      const base = bot.entity.position
      const yaw = bot.entity.yaw
      const pitch = bot.entity.pitch
      // First person sits at the bot's eyes. Third person is a chase camera
      // a few blocks behind the head, still following the bot's look direction.
      const pos = firstPerson
        ? base
        : {
            x: base.x + Math.sin(yaw) * 3.6,
            y: base.y + 2.4,
            z: base.z + Math.cos(yaw) * 3.6
          }
      socket.emit('position', { pos, yaw, pitch, addMesh: firstPerson })
      worldView.updatePosition(base).catch(() => {})
    }
    entry.onMove = sendPosition
    bot.on('move', sendPosition)
    worldView.listenToBot(bot)

    worldView.init(bot.entity.position).then(() => {
      if (!closed) sendPosition()
    }).catch(error => {
      console.warn('[viewer] Could not initialise world:', error.message)
    })

    socket.on('disconnect', () => {
      bot.removeListener('move', sendPosition)
      try {
        worldView.removeListenersFromBot(bot)
      } catch {}
      const index = clients.findIndex(client => client.socket === socket)
      if (index !== -1) clients.splice(index, 1)
    })
  })

  await new Promise((resolve, reject) => {
    const onError = error => {
      server.removeListener('error', onError)
      reject(error)
    }
    server.once('error', onError)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', onError)
      resolve()
    })
  })

  const port = server.address().port

  return {
    port,
    prefix,
    mode: firstPerson ? 'first' : 'third',
    supported: true,
    async close () {
      if (closed) return
      closed = true
      for (const entry of clients.splice(0)) {
        if (entry.onMove) bot.removeListener('move', entry.onMove)
        try {
          entry.worldView.removeListenersFromBot(bot)
        } catch {}
        try {
          entry.socket.disconnect(true)
        } catch {}
      }
      await new Promise(resolve => {
        try {
          io.close(() => resolve())
        } catch {
          resolve()
        }
      })
      await closeServer(server)
    }
  }
}

module.exports = {
  createViewer,
  supportsVersion,
  viewerPublic,
  viewerExists: fs.existsSync(path.join(viewerPublic, 'index.html'))
}
