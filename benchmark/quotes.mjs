#!/usr/bin/env node
// Measures Carbium's quotes from your machine: the price for selling 1 SOL into each of 40 coins, one call at a time.
// No key, no dependencies, Node 20 or later:  node benchmark/quotes.mjs
//   node benchmark/quotes.mjs coins.txt    your own coins, one mint address a line, at most 50 (- reads them from stdin)
// Without a key it starts one call every 2.1 s, under the 30 a minute that everybody has; with CARBIUM_KEY set to your
// service key, one every 0.5 s. One first call opens the connection and is not counted; then each coin is asked once.
// It asks services.carbium.sh for prices only: no wallet, no transaction, nothing signed.
// Every coin lands in one of four counts:
//   in full   a price for the whole 1 SOL
//   in part   a price for less than 1 SOL (the answer says so with `partial`)
//   no route  the service answered that it has no price for this coin at 1 SOL: an error, mostly sent with HTTP 200
//   no answer anything else: over 5 s, no connection, a 5xx, an answer that is no quote
// A 429 is the rate, not the coin: it waits the seconds it is told, at most 60, and asks that coin once more; a second 429
// for the same coin ends the run.
// Exit: 0 at least one price, 1 none, or three calls in a row got no answer, 2 wrong input, 3 the key was refused, 4 the
// rate was refused.
import { readFileSync } from "node:fs";
const URL = "https://services.carbium.sh/", SOL = "So11111111111111111111111111111111111111112", LAMPORTS = "1000000000";
const CALL_MS = 5000, MOST = 50;
// Our own list of well-known coins, chosen by name on 26 December 2026. None was left out for the answer it got.
const COINS = {
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", USDS: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", cbBTC: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
  WBTC: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", WETH: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
  JitoSOL: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", mSOL: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
  bSOL: "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", TRUMP: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  PENGU: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv", PUMP: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn",
  Fartcoin: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", POPCAT: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
  MEW: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5", BOME: "ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82",
  PNUT: "2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump", GOAT: "CzLSujWBLFsSjncfkh59rUFqvafWcY5tzedWJSuypump",
  MOODENG: "ED5nyyWEzpPPiWimP8vYm7sD7TD3LAt3Q3gRTWHzPJBY", GIGA: "63LfDmNb3MQ8mw9MtZ2To9bEA2M71kZUUGq5tiJxcqj9",
  SPX: "J3NKxxXZcnNiMjKw9hYb2K4LUxgwB6t1FtPtQVsv3KFr", FWOG: "A8C3xuqscfmyLrte3VmTqrAq8kgMASius9AFNANwpump",
  MYRO: "HhJpBhRRn4g56VsyLuT8DL5Bv31HkXqsrahTTUCZeZg4", PYTH: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
  JTO: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", W: "85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ",
  RENDER: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", HNT: "hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux",
  GRASS: "Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs", IO: "BZLbGTNCSFfoth2GYDtwr7e4imWzpR5jqcUuGEwr646K",
  KMNO: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS", DRIFT: "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7",
  TNSR: "TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6", HONEY: "4vMsoUT2BWatFweudnQM1xedRLfJgJ7hswhcpz4xgBTy",
  ZEUS: "ZEUS1aR7aX8DFFJf5QjWj2ftDDdNTroMNGo8YoQm3Gq", MOTHER: "3S8qX1MsMqRbiwKg2cQyx7nis1oHMgaCuc9c4VfvVdPN",
};
const NO_ROUTE = new Set([-32051, -32053, -32054, -32055]);   // HTTP 200, error.code
const NO_PRICE = new Set(["dust_amount", "sell_below_one_atom", "amount_exceeds_max_fill"]);   // HTTP 400, error.data.code
// a mint address is 32 bytes in base58
const isMint = (m) => {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m)) return false;
  const n = [...m].reduce((sum, c) => sum * 58n + BigInt("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".indexOf(c)), 0n);
  return m.match(/^1*/)[0].length + (n && Math.ceil(n.toString(16).length / 2)) === 32;
};
const stopNow = (code, why) => { console.error(why); process.exit(code); };
const key = (process.env.CARBIUM_KEY || "").trim();
if (key && !/^c_serv_[A-Za-z0-9]+$/.test(key)) stopNow(2, "CARBIUM_KEY is not a service key (c_serv_...): unset it to measure without a key");
if (process.argv.length > 3) stopNow(2, "give at most one argument: a file with one mint address a line, or - for stdin");
const GAP_MS = key ? 500 : 2100, from = process.argv[2];
let coins = Object.entries(COINS);
if (from !== undefined) {
  let text;
  try { text = readFileSync(from === "-" ? 0 : from, "utf8"); } catch (e) { stopNow(2, `the list of coins could not be read: ${e.code}`); }
  const lines = text.split("\n").map((l) => l.replace(/#.*/, "").trim()), mints = [...new Set(lines.filter(Boolean))];
  const bad = mints.find((m) => !isMint(m) || m === SOL);   // named by its line only: a wrong file can hold a key
  if (bad) stopNow(2, `line ${lines.indexOf(bad) + 1} of the list is not the mint address of a coin to buy with SOL`);
  if (!mints.length || mints.length > MOST) stopNow(2, `the list holds ${mints.length} coins: give 1 to ${MOST}`);
  coins = mints.map((m) => [m, m]);
}
const clean = (s) => (key ? String(s).split(key).join("***").split(key.slice(7)).join("***") : String(s)).replace(/[^ -~]/g, " ").slice(0, 80);
// A timer can fire early by this clock: wait again until it says the time has passed.
const sleep = async (ms) => { for (const end = performance.now() + ms; (ms = end - performance.now()) > 0; ) await new Promise((r) => setTimeout(r, Math.ceil(ms))); };
let last = -GAP_MS, dead = 0;
async function ask(mint) {
  await sleep(last + GAP_MS - performance.now());
  const t = last = performance.now();
  let r, j;
  try {
    const signal = AbortSignal.timeout(CALL_MS), late = new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason)));
    const answer = async () => {
      r = await fetch(URL, { method: "POST", redirect: "error", signal, headers: { "content-type": "application/json", ...(key ? { "x-api-key": key } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "quote", params: { src_mint: SOL, dst_mint: mint, amount_in: LAMPORTS, slippage_bps: 100 } }) });
      return r.json();
    };
    j = await Promise.race([answer(), late]);   // Node 20 and 22 can lose the signal once the headers are in
  } catch (e) {
    if (!r) dead++; else dead = 0;
    if (![401, 402, 403, 429].includes(r?.status)) return { is: "no answer", why: e.name === "TimeoutError" ? `over ${CALL_MS / 1000} s` : r ? `HTTP ${r.status}, not JSON` : clean(e.cause?.code || e.cause?.message || e.message) };
  }
  const ms = performance.now() - t, q = j?.result, e = j?.error;
  dead = 0;
  if (r.status === 429) return { is: "429", wait: Math.min(60, Math.max(0, Number(r.headers.get("retry-after"))) || 2) * 1000 };
  if ([401, 402, 403].includes(r.status)) stopNow(3, `stopped: HTTP ${r.status} ${clean(e?.message ?? "with no reason in the answer")}`);
  if (r.ok && [q?.destAmountOut, q?.srcAmountIn].every((n) => /^[1-9]\d*$/.test(n))) return { is: q.partial === true || q.srcAmountIn !== LAMPORTS ? "in part" : "in full", ms, sold: q.srcAmountIn, out: q.destAmountOut };
  const why = clean([e?.message, e?.data?.why].filter(Boolean).join(", ") || "no quote in the answer");
  return (r.ok && NO_ROUTE.has(e?.code)) || (r.status === 400 && NO_PRICE.has(e?.data?.code)) ? { is: "no route", why } : { is: "no answer", why: `HTTP ${r.status} ${why}` };
}
const rank = (a, p) => a.slice().sort((x, y) => x - y)[Math.ceil(p * a.length) - 1].toFixed(0);
const wide = Math.max(...coins.map(([name]) => name.length));
console.log(`1 SOL into each of ${coins.length} coins, ${key ? "with your key" : "no key"}, one call every ${GAP_MS / 1000} s: about ${Math.ceil((coins.length * GAP_MS) / 1000)} s`);
const count = { "in full": 0, "in part": 0, "no route": 0, "no answer": 0 }, times = [], begun = new Date();
let again = 0;
process.stdout.on("error", () => process.exit(1));   // whoever read the output has left, as `| head` does
const first = await ask(COINS.USDC);   // opens the connection, not counted
if (first.is === "429") await sleep(first.wait);
for (const [name, mint] of coins) {
  let a = await ask(mint);
  if (a.is === "429") { again++; await sleep(a.wait); a = await ask(mint); }
  if (a.is === "429") stopNow(4, `stopped: the rate was refused twice (HTTP 429). ${key ? "Your key is over a limit of its plan: wait a minute" : "Without a key, everybody behind your address shares 30 calls a minute, and all callers without a key share one more limit. Wait a minute, or use your own key"}`);
  count[a.is]++;
  if (a.ms !== undefined) times.push(a.ms);
  // the quoted amount in the coin's smallest unit, after Carbium's fee (at most 0.05 %) and the coin's own transfer fee; network costs are not in it
  console.log(`${name.padEnd(wide)}  ${a.is.padEnd(9)}  ${a.ms === undefined ? a.why : `${a.ms.toFixed(0).padStart(4)} ms  ${a.out}${a.is === "in part" ? ` for ${a.sold} lamports` : ""}`}`);
  if (dead >= 3) stopNow(1, "stopped: three calls in a row got no answer (over 5 s, or no connection)");
}
const p50 = times.length ? rank(times, 0.5) : "-", p95 = times.length ? rank(times, 0.95) : "-";
console.log(`
coins asked      ${coins.length}
priced in full   ${count["in full"]}
priced in part   ${count["in part"]}
no route         ${count["no route"]}
no answer        ${count["no answer"]}
p50 ms           ${p50}
p95 ms           ${p95}${again ? `\nasked again      ${again} after a 429` : ""}

To publish, in one line (add where your machine is):
Carbium quotes, ${begun.toISOString().slice(0, 16).replace("T", " ")} UTC, 1 SOL into each of ${coins.length} coins (${from === undefined ? "the script's list of well-known coins" : "my own list"}), ${key ? "with a key" : "no key"}: ${count["in full"]} priced in full, ${count["in part"]} in part, ${count["no route"]} no route, ${count["no answer"]} no answer; ${times.length ? `p50 ${p50} ms and p95 ${p95} ms over ${times.length} prices` : "no times, no coin had a price"}, from my machine over my network, one call at a time.`);
process.exit(times.length ? 0 : 1);
