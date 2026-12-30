// The quotes script, offline: it runs as a user runs it, against the stand-in door through redirect.mjs. Each of its four
// counts is proven by a planted answer, and so are its rate, its stops and what it does with a key and with a list of coins.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { SERVED, root } from '../scripts/recipes.mjs'
import { Refusal, standIn } from './standin.mjs'

const SCRIPT = fileURLToPath(new URL('../benchmark/quotes.mjs', import.meta.url))
const SOL = 'So11111111111111111111111111111111111111112', USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const key = ['c_serv', `quotes${randomBytes(10).toString('hex')}`].join('_')
const dir = mkdtempSync(join(tmpdir(), 'quotes-'))
after(() => rmSync(dir, { recursive: true, force: true }))
// Loaded into the script beside redirect.mjs. The waits of its own (0.4 to 60 s) pass at once and move its clock on by as
// much, so a run of 84 s takes one; a timer still fires 20 ms early by that clock. Its limit of 5 s on a call is
// 0.3 s here. At each fetch it appends the start it paces the next call from to the file QUOTES_SENT names.
const hook = join(dir, 'clock.mjs')
writeFileSync(hook, `import { appendFileSync } from 'node:fs'
const now = performance.now.bind(performance), fetch = globalThis.fetch, timer = globalThis.setTimeout, limit = AbortSignal.timeout.bind(AbortSignal)
let read, skew = 0
performance.now = () => (read = now() + skew)
globalThis.fetch = (...args) => { appendFileSync(process.env.QUOTES_SENT, read + ' ' + JSON.parse(args[1].body).params.dst_mint + '\\n'); return fetch(...args) }
globalThis.setTimeout = (f, ms, ...rest) => (new Error().stack.includes('quotes.mjs') ? ((skew += Math.max(0, ms - 20)), timer(f, Math.min(1, ms), ...rest)) : timer(f, ms, ...rest))
AbortSignal.timeout = () => limit(300)
`)
const imports = [new URL('redirect.mjs', import.meta.url), pathToFileURL(hook)].map((u) => `--import=${u}`).join(' ')
// a made-up address: 43 base58 characters from 9 up are 32 bytes
const coin = () => '9' + Array.from(randomBytes(42), (b) => '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[b % 58]).join('')
const price = (params, more) => ({ srcAmountIn: params.amount_in, destAmountOut: '600540', minAmountOut: '594534', ...more })

let runs = 0
/** Runs the script with `list` (an array of coins, or undefined for its own) and `plant`: coin -> what the door answers. */
async function run({ list, plant = {}, env = {}, args, stdin, doorKey = key, closed = false } = {}) {
  const asked = [], seen = {}
  const door = await standIn({ key: doorKey, answers: { quote: (params) => {
    asked.push(params)
    const n = (seen[params.dst_mint] = (seen[params.dst_mint] ?? 0) + 1), answer = plant[params.dst_mint]
    return typeof answer === 'function' ? answer(params, n) : (answer ?? price(params))
  } } })
  if (closed) door.close()
  const sent = join(dir, `sent-${++runs}.txt`), file = join(dir, `coins-${runs}.txt`)
  writeFileSync(sent, '')
  if (list) writeFileSync(file, list.join('\n'))
  const child = spawn(process.execPath, [SCRIPT, ...(args ?? (list ? [file] : []))], { cwd: root, stdio: 'pipe', timeout: 30_000,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, STANDIN_PORT: String(door.port), NODE_OPTIONS: imports, NO_PROXY: '*', no_proxy: '*', QUOTES_SENT: sent, ...env } })
  child.stdin.end(stdin ?? '')
  let stdout = '', stderr = ''
  child.stdout.on('data', (d) => (stdout += d))
  child.stderr.on('data', (d) => (stderr += d))
  const code = await new Promise((resolve) => child.on('close', resolve))
  if (!closed) door.close()
  const sends = readFileSync(sent, 'utf8').trim().split('\n').filter(Boolean).map((l) => l.split(' '))
  return { code, stdout, stderr, asked, calls: door.calls, starts: sends.map(([at]) => Number(at)), startsOf: (coin) => sends.filter(([, to]) => to === coin).map(([at]) => Number(at)) }
}
const counts = (out) => Object.fromEntries([...out.matchAll(/^(coins asked|priced in full|priced in part|no route|no answer|asked again) +(\d+)/gm)].map((m) => [m[1], Number(m[2])]))
const row = (out, name) => out.split('\n').find((l) => l.startsWith(name))
const oneLine = (out) => out.trimEnd().split('\n').at(-1)
const gaps = (starts) => Math.min(...starts.slice(1).map((t, i) => t - starts[i]))

test('with no key and no argument it asks its 40 coins once each, never more than 30 calls a minute, and says so in one line', async () => {
  const r = await run()
  assert.equal(r.code, 0, r.stderr)
  assert.ok(SERVED.has('quote'))
  assert.equal(r.asked.length, 41, 'one call to open the connection, then 40')
  const mints = r.asked.slice(1).map((p) => p.dst_mint)
  assert.equal(new Set(mints).size, 40)
  assert.deepEqual([r.asked[0].dst_mint, mints[0]], [USDC, USDC])
  for (const p of r.asked) assert.deepEqual(p, { src_mint: SOL, dst_mint: p.dst_mint, amount_in: '1000000000', slippage_bps: 100 })
  assert.equal(r.starts.length, 41)
  assert.ok(gaps(r.starts) >= 2100, `two calls started ${gaps(r.starts)} ms apart`)
  for (const t of r.starts) assert.ok(r.starts.filter((s) => s >= t && s < t + 60_000).length <= 30)
  assert.ok(r.starts.at(-1) - r.starts[0] < 100_000, 'it ends within two minutes')
  assert.deepEqual(counts(r.stdout), { 'coins asked': 40, 'priced in full': 40, 'priced in part': 0, 'no route': 0, 'no answer': 0 })
  assert.match(r.stdout, /^To publish, in one line /m)
  assert.match(oneLine(r.stdout), /^Carbium quotes, 20\d\d-\d\d-\d\d \d\d:\d\d UTC, 1 SOL into each of 40 coins \(the script's list of well-known coins\), no key: 40 priced in full, 0 in part, 0 no route, 0 no answer; p50 \d+ ms and p95 \d+ ms over 40 prices, /)
})

test('each answer lands in its own count: a part, an error at HTTP 200, a 400 about the amount, a 503, a timeout, a stalled body, no JSON, no amount, a 429 that passes', async () => {
  const [full, part, unsaid, none, dust, curve, slow, html, stall, empty, zero, odd, bare, wrong, rate] = Array.from({ length: 15 }, coin)
  const r = await run({ list: ['# my coins', full, part, unsaid, '', none, dust, curve, slow, html, stall, empty, zero, odd, bare, wrong, `${rate}  # and one more`, full], plant: {
    [part]: (p) => price(p, { partial: true, requestedAmountIn: p.amount_in, srcAmountIn: '250000000' }),
    [unsaid]: (p) => price(p, { srcAmountIn: '500000000' }),
    [none]: () => new Refusal(200, -32051, 'no route', { reason: 'no_landable_route', why: 'pair_unknown' }),
    [dust]: () => new Refusal(400, -32602, 'amount too small: the output rounds to nothing', { status: 422, code: 'dust_amount', why: 'out_within_rounding' }),
    [curve]: () => new Refusal(503, -32011, 'quote upstream stale', { why: 'graduating' }),
    [slow]: () => new Promise(() => {}),
    [html]: () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    [stall]: () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"jso')) })),
    [empty]: () => ({}),
    [zero]: (p) => price(p, { destAmountOut: '0' }),
    [odd]: () => new Refusal(200, -32603, 'internal error'),
    [bare]: () => ({ destAmountOut: '5' }),
    [wrong]: () => new Refusal(400, -32602, 'slippage_bps must be 0 to 5000'),
    [rate]: (p, n) => (n === 1 ? new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32005, message: 'no-key limit', data: { reason: 'PUBLIC_LIMITED' } } }), { status: 429, headers: { 'retry-after': '7' } }) : price(p)),
  } })
  assert.equal(r.code, 0, r.stderr)
  assert.deepEqual(counts(r.stdout), { 'coins asked': 15, 'priced in full': 2, 'priced in part': 2, 'no route': 2, 'no answer': 9, 'asked again': 1 })
  const says = { [full]: /in full +\d+ ms +600540$/, [part]: /in part +\d+ ms +600540 for 250000000 lamports$/, [unsaid]: /in part .* for 500000000 lamports$/, [none]: /no route +no route, pair_unknown$/, [dust]: /no route +amount too small: the output rounds to nothing, out_within_rounding$/,
    [curve]: /no answer +HTTP 503 quote upstream stale, graduating$/, [slow]: /no answer +over 5 s$/, [stall]: /no answer +over 5 s$/, [bare]: /no answer +HTTP 200 no quote in the answer$/, [wrong]: /no answer +HTTP 400 slippage_bps must be 0 to 5000$/, [html]: /no answer +HTTP 200, not JSON$/, [empty]: /no answer +HTTP 200 no quote in the answer$/,
    [zero]: /no answer +HTTP 200 no quote in the answer$/, [odd]: /no answer +HTTP 200 internal error$/, [rate]: /in full +\d+ ms +600540$/ }
  for (const [mint, what] of Object.entries(says)) assert.match(row(r.stdout, mint), what)
  assert.match(oneLine(r.stdout), /1 SOL into each of 15 coins \(my own list\), no key: 2 priced in full, 2 in part, 2 no route, 9 no answer; .* over 4 prices, /)
  const turns = r.asked.map((p) => p.dst_mint)
  assert.equal(turns.filter((m) => m === full).length, 1, 'a coin named twice is asked once')
  assert.ok(gaps(r.startsOf(rate)) >= 7000, 'it asked again before the 7 s it was told')
})

test('the times are those of the prices alone, p95 the third slowest of 40', async () => {
  const list = Array.from({ length: 40 }, coin), late = (ms) => (p) => new Promise((resolve) => setTimeout(() => resolve(price(p)), ms))
  const r = await run({ list, plant: { [list[3]]: late(250), [list[9]]: late(200), [list[20]]: late(150) } })
  assert.equal(r.code, 0, r.stderr)
  const [, p50, p95] = r.stdout.match(/p50 ms +(\d+)\np95 ms +(\d+)/).map(Number)
  assert.ok(p95 >= 149 && p95 < 200, `p95 ${p95}`)
  assert.ok(p50 < 100, `p50 ${p50}`)
  const none = await run({ list: list.slice(0, 2), plant: Object.fromEntries(list.slice(0, 2).map((m) => [m, () => new Refusal(200, -32054, 'token has no live pool', { why: 'no_live_pool' })])) })
  assert.equal(none.code, 1)
  assert.match(none.stdout, /p50 ms +-\np95 ms +-\n/)
  assert.match(oneLine(none.stdout), /0 priced in full, 0 in part, 2 no route, 0 no answer; no times, no coin had a price, /)
})

test('a second 429 for the same coin, or no answer three times in a row, ends the run without the one line', async () => {
  const [a, b] = [coin(), coin()], full = () => new Refusal(429, -32005, 'no-key limit', { reason: 'PUBLIC_LIMITED' })
  const rate = await run({ list: [a, b], plant: { [a]: full } })
  assert.equal(rate.code, 4)
  assert.deepEqual(rate.asked.map((p) => p.dst_mint), [USDC, a, a])
  assert.match(rate.stderr, /^stopped: the rate was refused twice \(HTTP 429\)/)
  assert.ok(!/in one line/.test(rate.stdout))
  const told = (seconds) => new Response('busy', { status: 429, headers: { 'retry-after': seconds } })
  const opening = await run({ list: [a], plant: { [USDC]: () => told('8') } })
  assert.equal(opening.code, 0, opening.stderr)
  assert.ok(gaps(opening.starts) >= 8000, 'the opening call was told to wait 8 s')
  for (const [seconds, least, most] of [['3600', 60_000, 61_000], ['-5', 2100, 3000], ['Sat, 26 Dec 2026 17:00:00 GMT', 2100, 3000]]) {
    const r = await run({ list: [a], plant: { [a]: (p, n) => (n === 1 ? told(seconds) : price(p)) } })
    const waited = r.starts.at(-1) - r.starts.at(-2)
    assert.deepEqual([r.code, r.stderr], [0, ''], seconds)
    assert.ok(waited >= least && waited < most, `told ${seconds}: ${waited} ms`)
  }
  const down = await run({ list: [a, b, coin(), coin()], closed: true })
  assert.equal(down.code, 1)
  assert.equal(down.starts.length, 3)
  assert.match(down.stderr, /^stopped: three calls in a row got no answer \(over 5 s, or no connection\)\n$/)
  assert.ok(!/in one line/.test(down.stdout))
})

test('with a key it sends it, one call every 0.5 s, and never prints it; a refused key ends the run', async () => {
  const list = [coin(), coin(), coin()]
  const r = await run({ list, env: { CARBIUM_KEY: key }, plant: { [list[1]]: () => new Refusal(200, -32603, `echoed ${key} and ${key.slice(7)}`) } })
  assert.equal(r.code, 0, r.stderr)
  assert.ok(gaps(r.starts) >= 500 && gaps(r.starts) < 2000, `${gaps(r.starts)} ms`)
  assert.match(row(r.stdout, list[1]), /HTTP 200 echoed \*\*\* and \*\*\*$/)
  assert.match(oneLine(r.stdout), /, with a key: 2 priced in full/)
  const refused = await run({ list, env: { CARBIUM_KEY: key }, doorKey: ['c_serv', 'another'].join('_') })
  assert.equal(refused.code, 3)
  assert.equal(refused.starts.length, 1)
  assert.match(refused.stderr, /^stopped: HTTP 401 unknown api key\n$/)
  for (const status of [401, 402, 403]) {
    const page = await run({ list, env: { CARBIUM_KEY: key }, plant: { [list[0]]: () => new Response('<html>', { status }) } })
    assert.deepEqual([page.code, page.starts.length, page.stderr], [3, 2, `stopped: HTTP ${status} with no reason in the answer\n`])
  }
  const over = await run({ list, env: { CARBIUM_KEY: key }, plant: { [list[0]]: () => new Refusal(429, -32005, 'rate limit exceeded') } })
  assert.equal(over.code, 4)
  assert.match(over.stderr, /Your key is over a limit of its plan: wait a minute\n$/)
  for (const text of [r.stdout, r.stderr, refused.stdout, refused.stderr]) assert.ok(!text.includes(key.slice(7)), 'the key was printed')
})

test('coins come from stdin with -, and a wrong list, argument or key is refused before any call', async () => {
  const [a, b] = [coin(), coin()]
  const piped = await run({ args: ['-'], stdin: `${a}\r\n${b}\r\n` })
  assert.equal(piped.code, 0, piped.stderr)
  assert.deepEqual(piped.asked.map((p) => p.dst_mint), [USDC, a, b])
  const account = ['c_acct', randomBytes(8).toString('hex')].join('_')
  for (const [how, says] of [
    [{ list: ['# a wrong file', a, `CARBIUM_KEY=${key}`] }, /^line 3 of the list is not the mint address of a coin to buy with SOL\n$/],
    [{ list: [USDC.slice(0, -2)] }, /^line 1 of the list is not/],
    [{ list: [SOL] }, /^line 1 of the list is not/],
    [{ list: ['# nothing'] }, /^the list holds 0 coins: give 1 to 50\n$/],
    [{ list: Array.from({ length: 51 }, coin) }, /^the list holds 51 coins: give 1 to 50\n$/],
    [{ args: [join(dir, 'no-such-file')] }, /^the list of coins could not be read: ENOENT\n$/],
    [{ args: ['a', 'b'] }, /^give at most one argument/],
    [{ list: [a], env: { CARBIUM_KEY: account } }, /^CARBIUM_KEY is not a service key/],
  ]) {
    const r = await run(how)
    assert.equal(r.code, 2, r.stderr)
    assert.deepEqual([r.calls, r.stdout], [[], ''])
    assert.match(r.stderr, says)
    for (const secret of [account, key.slice(7)]) assert.ok(!r.stderr.includes(secret), 'the refusal printed a key')
  }
})
