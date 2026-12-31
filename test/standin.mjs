// A stand-in for the services.carbium.sh door, on 127.0.0.1. Examples reach it through redirect.mjs, so a test needs no
// network and no real key.
// - HTTP: with the one key it is given it answers the methods in `answers`: a result, or a function of (params, n), n
//   counting that method's calls from 1, that returns a result or a Refusal, or a promise of one; a web Response goes out as
//   it is, for a header or a body that is no JSON. With no x-api-key header it
//   answers the public methods the same way, as the door does; any other key gets the door's 401, and no key on any other
//   method its 401 KEY_REQUIRED.
// - WebSocket: with that key it acks every subscribe and unsubscribe; `socket.notification` is pushed with each ack, in
//   the same write, and `socket.close` ([code, reason]) closes the socket right after it. `socket.closeAfter`
//   ({ call, close }) closes every open socket once that HTTP call has been answered instead. Any other key, or none,
//   is refused at the handshake.
// - gRPC (Carbon Quotes): with `tls` ({ key, cert }) it answers Quote, with the same keys as over HTTP.
// `port` names the HTTP port. HTTP is plain there and gRPC has a TLS port of its own, `grpcPort`; with `port` 443, for the
// compiled languages' hosts entry, port 443 (and GRPC_PORT, when it is another) speaks TLS and answers both: a client that offers only h2, as
// a gRPC one does, gets gRPC, every other HTTP/1.1. The promise rejects, with what to do, when it cannot listen there.
// `grpcCalls` lists every gRPC call and `calls` every other one, in order by method; a refused handshake is 'websocket
// handshake', and a key that came in the URL or the WebSocket subprotocol is 'key outside x-api-key'.
import { createServer } from 'node:http'
import { createServer as createH2Server } from 'node:http2'
import { createServer as createTlsServer } from 'node:tls'
import { WebSocketServer } from 'ws'
import { PUBLIC } from '../scripts/recipes.mjs'

// The port the SDKs call for gRPC, the one of every other call. 2053 works here too.
export const GRPC_PORT = 443
const QUOTE_PATH = '/carbium.quotes.v1.CarbonQuotes/Quote'
// From the contract's quotes-cases.json: the message of "quote: usd not asked", and the details of "401", an unknown key.
const QUOTE = Buffer.from('CICt4gQQ8pUlGIz+JCAyKgZCYXNlSW4yK1NvMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTI6LEVQakZXZGQ1QXVmcVNTcWVNMnFOMXh6eWJhcEM4RzR3RUdHa1p3eVREdDF2QqcBEgMxMDAanwEKLEVzdmZ4dDNqTURkdFRacUxGMWZxUmhEanpNOEJwcjdmWnhKTXJLNjlQQjdlEgtvLXdoaXJscG9vbBorU28xMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMiIsRVBqRldkZDVBdWZxU1NxZU0ycU4xeHp5YmFwQzhHNHdFR0drWnd5VER0MXYo+IXiBDDylSVKIGZlNzU4YTRiODlkODM2Y2I2OWQ0MmEyYzViZDNhZTA1YjIIiCcQBRorU28xMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMg==', 'base64')
const UNKNOWN_KEY = 'CBASD3Vua25vd24gYXBpIGtleRqOAQowdHlwZS5nb29nbGVhcGlzLmNvbS9jYXJiaXVtLnF1b3Rlcy52MS5RdW90ZUVycm9yEloI/4X+////////ARCRAxoPdW5rbm93biBhcGkga2V5IgtVTktOT1dOX0tFWTAAQip7InJlYXNvbiI6IlVOS05PV05fS0VZIiwicmV0cnlhYmxlIjpmYWxzZX0='

export class Refusal {
  constructor(status, code, message, data) {
    Object.assign(this, { status, error: { code, message, ...(data ? { data } : {}) } })
  }
}

const outside = (req) => /c_serv_|api-key/i.test(req.url) || /c_serv_/.test(String(req.headers['sec-websocket-protocol'] ?? ''))

export function standIn({ key, answers = {}, socket = {}, tls, port = 0 }) {
  const calls = []
  const grpcCalls = []
  const counts = {}
  const handle = (req, res) => {
    let text = ''
    req.on('data', (chunk) => (text += chunk))
    req.on('end', async () => {
      const { id = null, method, params } = JSON.parse(text || '{}')
      calls.push(outside(req) ? 'key outside x-api-key' : method)
      const reply = (status, body) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', id, ...body }))
      }
      const sent = req.headers['x-api-key']
      if (sent === undefined && !PUBLIC.has(method)) return reply(401, { error: { code: -32001, message: 'this method needs an api key', data: { reason: 'KEY_REQUIRED' } } })
      if (sent !== undefined && sent !== key) return reply(401, { error: { code: -32001, message: 'unknown api key', data: { reason: 'UNKNOWN_KEY' } } })
      if (!(method in answers)) return reply(200, { error: { code: -32601, message: 'Method not found' } })
      counts[method] = (counts[method] ?? 0) + 1
      const answer = await (typeof answers[method] === 'function' ? answers[method](params, counts[method]) : answers[method])
      if (answer instanceof Response) return res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text())
      if (answer instanceof Refusal) return reply(answer.status, { error: answer.error })
      reply(200, { result: answer })
      if (socket.closeAfter?.call === method) setTimeout(() => sockets.clients.forEach((ws) => ws.close(...socket.closeAfter.close)), 100)
    })
  }
  const handleGrpc = (req, res) => {
    req.resume()
    req.on('end', () => {
      grpcCalls.push(outside(req) ? 'key outside x-api-key' : req.url === QUOTE_PATH ? 'quote' : req.url)
      res.writeHead(200, { 'content-type': 'application/grpc' })
      const refuse = (status, message, details) => {
        res.addTrailers({ 'grpc-status': status, 'grpc-message': message, ...details })
        res.end()
      }
      const sent = req.headers['x-api-key']
      if (sent !== undefined && sent !== key) return refuse('16', 'unknown api key', { 'grpc-status-details-bin': UNKNOWN_KEY })
      if (req.url !== QUOTE_PATH) return refuse('12', 'unknown method')
      const prefix = Buffer.alloc(5) // not compressed, then the length
      prefix.writeUInt32BE(QUOTE.length, 1)
      res.addTrailers({ 'grpc-status': '0' })
      res.end(Buffer.concat([prefix, QUOTE]))
    })
  }
  const server = createServer(handle)
  const h2 = createH2Server(handleGrpc)
  const open = new Set()
  const secure = () =>
    createTlsServer({ ...tls, ALPNProtocols: ['http/1.1', 'h2'] }, (raw) => {
      open.add(raw.on('close', () => open.delete(raw)))
      ;(raw.alpnProtocol === 'h2' ? h2 : server).emit('connection', raw)
    })
  const sockets = new WebSocketServer({ noServer: true })
  server.on('upgrade', (req, raw, head) => {
    if (outside(req) || req.headers['x-api-key'] !== key) {
      calls.push(outside(req) ? 'key outside x-api-key' : 'websocket handshake')
      return raw.end('HTTP/1.1 401 Unauthorized\r\ncontent-length: 0\r\nconnection: close\r\n\r\n')
    }
    sockets.handleUpgrade(req, raw, head, (ws) => {
      ws.on('message', (data) => {
        const { id, method } = JSON.parse(String(data))
        calls.push(method)
        if (method.endsWith('Unsubscribe')) return ws.send(JSON.stringify({ jsonrpc: '2.0', id, result: true }))
        // The ack and the notification leave in one write, as two frames can on the service.
        ws._socket.cork()
        ws.send(JSON.stringify({ jsonrpc: '2.0', id, result: 7 }))
        if (socket.notification) ws.send(JSON.stringify({ jsonrpc: '2.0', method: method.replace(/Subscribe$/, 'Notification'), params: { subscription: 7, result: socket.notification } }))
        process.nextTick(() => ws._socket.uncork())
        if (socket.close) ws.close(...socket.close)
      })
    })
  })
  const listeners = tls && port === 443 ? [...new Set([443, GRPC_PORT])].map((p) => [secure(), p]) : [[server, port], ...(tls ? [[secure(), 0]] : [])]
  const close = () => {
    for (const ws of sockets.clients) ws.terminate()
    for (const raw of open) raw.destroy()
    server.closeAllConnections()
    for (const [listener] of listeners) listener.close()
  }
  const listening = listeners.map(([listener, p]) => new Promise((resolve, reject) => {
    listener.once('error', (error) => reject(new Error(listenProblem(p, error.code))))
    listener.listen(p, '127.0.0.1', () => resolve(listener.address().port))
  }))
  return Promise.all(listening).then(
    ([port, grpcPort]) => ({ port, grpcPort, calls, grpcCalls, close }),
    (error) => {
      close()
      throw error
    },
  )
}

/** Why the stand-in could not listen, and for port 443 what lets it. */
export function listenProblem(port, code) {
  const why = `the stand-in cannot listen on 127.0.0.1:${port}: ${code}`
  if (port !== 443) return why
  return `${why}. The Rust and Go examples need port 443: allow it (sudo sysctl -w net.ipv4.ip_unprivileged_port_start=443, or a container), add "127.0.0.1 services.carbium.sh" to /etc/hosts, or set COOKBOOK_LANGUAGES=typescript,python to skip them.`
}
