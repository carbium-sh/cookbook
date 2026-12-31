// Loaded into an example with NODE_OPTIONS=--import: its calls to services.carbium.sh go to the stand-in on
// 127.0.0.1:$STANDIN_PORT instead, over fetch (HTTP) and over the ws package (WebSocket), and over gRPC to
// 127.0.0.1:$STANDIN_GRPC_PORT, whatever port it names. The example is not changed. Without the stand-in's port a call
// throws: none goes to the service.
import net from 'node:net'
import tls from 'node:tls'

const host = 'services.carbium.sh'
const portOf = (name) => {
  if (!Number(process.env[name])) throw new Error(`${name} is not set`)
  return Number(process.env[name])
}
const fetch = globalThis.fetch
const connect = tls.connect

globalThis.fetch = (input, init) => {
  const url = new URL(String(input))
  if (url.hostname === host) url.href = `http://127.0.0.1:${portOf('STANDIN_PORT')}${url.pathname}${url.search}`
  return fetch(url, init)
}

tls.connect = function (options, ...rest) {
  // node:http2 calls it as (port, host, options); the ws package with options alone.
  if (rest[0] === host) return connect.call(this, portOf('STANDIN_GRPC_PORT'), '127.0.0.1', ...rest.slice(1))
  if (options?.host === host || options?.servername === host) return net.connect({ host: '127.0.0.1', port: portOf('STANDIN_PORT') })
  return connect.call(this, options, ...rest)
}
