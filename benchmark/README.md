# Benchmark

Two scripts measure Carbium from your machine: `benchmark.mjs`, the RPC reads, and [`quotes.mjs`](#quotesmjs-the-router), the router.

`benchmark.mjs` times 34 JSON-RPC reads from your machine to `services.carbium.sh` with your own service key. It is
Carbium's published benchmark script: [Carbium's Terms](https://carbium.sh/terms) (6.7) let you run it with your own
key at its built-in rate.

## Run it

Node 24 or later, no dependencies. Set the key without leaving it in your shell history, then run the script once:

```sh
read -rs CARBIUM_KEY && export CARBIUM_KEY
node benchmark/benchmark.mjs
```

It reads nothing but `CARBIUM_KEY` and takes no argument. The key travels in the `x-api-key` header only and is never
printed.

## What it does

One call at a time, never more than one every 200 ms. Each of the 34 methods gets one untimed call and ten timed calls,
374 calls in all, and each call is billed as usual. It calls `services.carbium.sh` only, and it sends no transaction.

It prints one row per method: how many of the ten timed calls were served, their p50 and p90 in milliseconds and the
first error, then the number of calls and the seconds the run took. The times are from your machine, over your network.

## When it stops

A refused key (401, 402, 403) or a refused rate (429) ends the run at once with the reason, and so do three connections
in a row with no answer. Nothing is retried. Run it once, then wait before the next run: on the free plan, the callers on
one network share a request budget.

| Exit | Meaning |
|---|---|
| 0 | at least one method was served |
| 1 | nothing was served, or three connections in a row had no answer |
| 2 | no service key in `CARBIUM_KEY`, or an argument was given |
| 3 | the key was refused, or the account is out of credits |
| 4 | the rate was refused |

It is not a load test. Probing or load testing the services needs Carbium's written consent
([Terms](https://carbium.sh/terms), 6.7).

## quotes.mjs: the router

You may test Carbium without asking us, and publish the result with our name on it, whatever it shows
([Terms](https://carbium.sh/terms), 6.7). Say when and how you measured, and stay within your plan's limits, or the limit for
calls without a key.

It asks for the price of selling 1 SOL into each of 40 coins, and counts what came back. No key, no wallet, no
dependencies, Node 20 or later. It takes about a minute and a half:

```sh
curl -fsSLO https://raw.githubusercontent.com/carbium-sh/cookbook/main/benchmark/quotes.mjs
node quotes.mjs
```

Those 40 are well-known coins that we chose, so they show how fast a price comes and little about how many coins have one.
For that, bring your own: a file with one mint address a line, at most 50, or `-` to read them from stdin.

```sh
node quotes.mjs coins.txt
```

Every coin gets a line with its result, its time and the quoted amount you would receive, in the coin's smallest unit. Then
the counts, and all of it in one line with the date, the amount and the number of coins, ready to publish.

| Count | What came back |
|---|---|
| priced in full | a price for the whole 1 SOL |
| priced in part | a price for less than 1 SOL: the pools could not take all of it |
| no route | the service answered that it has no price for this coin at 1 SOL. A wrong address that is still a valid one looks the same |
| no answer | nothing within 5 s, no connection, a 5xx, or an answer that holds no quote |

`p50` and `p95` are over the coins that got a price. They run from the request to the last byte of the answer, so your
network is in them. The first call opens the connection and is not counted. After a coin that took over 5 s, the next one or
two prices can include opening a new connection.

It makes one call at a time and starts one every 2.1 s. That stays under the 30 calls a minute that one address has without
a key, for all its calls together, so wait a minute before the next run. With `CARBIUM_KEY` set to your own service key it
starts one every 0.5 s; these quotes count on your quote plan and cost no credits. After a 429 it waits the seconds it is
told, at most 60, and asks for that coin one more time. No other coin is asked twice.

| Exit | Meaning |
|---|---|
| 0 | at least one coin got a price |
| 1 | no coin got a price, or three calls in a row got no answer (then no counts are printed) |
| 2 | the list, the argument or the key is wrong |
| 3 | the key was refused, or its account has no quote plan or has used up the free plan's quotes of the month |
| 4 | the rate was refused twice for one coin |

### When you set another router beside it

- Ask both for the same coin, the same amount and the same direction, at the same moment and from the same machine. A price
  can move between two calls.
- Compare the amounts after the router's fee and the coin's own transfer fee. Both are already taken off the amount printed
  here (Carbium's is at most 0.05%). Check that the other amount is after its fees too. The network's fees and the rent for a new
  token account are not in it.
- Count partial prices separately. A price for a quarter of your amount is not a price for your amount.
- Read the answer, not only the HTTP status. Carbium mostly says "no route" with HTTP 200.
- Choose the coins before the run, not from a list of what one of the two can price. Note where the list comes from, and
  remove no coin afterwards.
- Compare the times only over the coins that both priced, with the counts beside them. A coin that took over 5 s is in "no
  answer", not in p50 or p95.
- Give both the same time limit, the same pause between calls and the same second try after a 429.
- Decide the number of runs before you start and keep all of them, not the best one.
- Write down when you ran it and in which city or cloud region the machine is, and leave the first call out on both sides.
- With 40 prices, p95 is the third slowest of one run. A gap of a few milliseconds there means nothing.
- A quote is not a swap. None of this shows that a trade lands, or at what price.
