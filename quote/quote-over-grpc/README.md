# Quote a swap over gRPC

Quotes 0.01 SOL to USDC like [Quote a swap](../quote-a-swap/), over gRPC. One line differs from that recipe, the one that
makes the client. The SDK then sends `quote`, `swap`, `prices` and `health` over one gRPC connection it keeps open, so
make the client once and share it. Inputs, answers, errors and retries stay the same, and every other call goes over HTTP.

It prints the same line as Quote a swap: the amount in and out (in lamports and USDC atoms), the floor a swap built from
this quote enforces (`minAmountOut`, 0.5% below), the route by venue, the router fee and the `quoteId`, which
[Build an unsigned swap](../../swap/build-an-unsigned-swap/) takes within 30 seconds.

It needs no key. With `CARBIUM_KEY` unset it calls services.carbium.sh without one, which serves `quote`, `swap` and
`prices` at up to 30 calls a minute per IP address. For more, set `CARBIUM_KEY` to your service key (`c_serv_...`,
from the dashboard at carbium.sh): it needs the quote scope, and its account the quote module. Run it with Node 24:

```sh
cd typescript
npm install
node main.ts
```

The `package.json` holds the three packages the SDK needs for gRPC: `@connectrpc/connect`, `@connectrpc/connect-node` and
`@bufbuild/protobuf`.

Or with Python 3.11 or later:

```sh
cd python
python3 -m venv .venv && . .venv/bin/activate
pip install 'carbium[quotes]>=0.2.13,<0.3'
python main.py
```

Or with Rust, where gRPC is the crate's `quotes` feature:

```sh
cd rust
cargo run
```

Or with Go, where gRPC is the module `github.com/carbium-sh/carbium-go/quotes`:

```sh
cd go
go mod tidy
go build -o example .
./example
```
