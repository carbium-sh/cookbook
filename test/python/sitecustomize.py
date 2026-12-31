"""Loaded by Python at startup when test/python is on PYTHONPATH, for the tests only: an example's calls to
services.carbium.sh go to the stand-in on 127.0.0.1:$STANDIN_PORT instead, over httpx (HTTP) and over asyncio's
create_connection (the WebSocket), and over grpcio (gRPC) to 127.0.0.1:$STANDIN_GRPC_PORT, whatever port it names.
Without the stand-in's port a call raises, and without httpx or grpcio Python does not start: none goes to the service.
The example is not changed, and nothing here ships with it."""
import asyncio
import os

try:
    import grpc
    import grpc.aio
    import httpx
except ImportError as error:  # Python goes on after any other error here, with nothing redirected
    raise SystemExit(f"{error}: run pnpm setup:python") from None

HOST = "services.carbium.sh"


def _port(name: str) -> int:
    if not os.environ.get(name):
        raise RuntimeError(f"{name} is not set")
    return int(os.environ[name])


def _local(request: httpx.Request) -> None:
    if request.url.host == HOST:
        request.url = request.url.copy_with(scheme="http", host="127.0.0.1", port=_port("STANDIN_PORT"))


_handle = httpx.HTTPTransport.handle_request
_handle_async = httpx.AsyncHTTPTransport.handle_async_request
_create_connection = asyncio.BaseEventLoop.create_connection


def handle_request(self, request):
    _local(request)
    return _handle(self, request)


async def handle_async_request(self, request):
    _local(request)
    return await _handle_async(self, request)


async def create_connection(self, protocol_factory, host=None, port=None, **kwargs):
    if host == HOST:
        host, port = "127.0.0.1", _port("STANDIN_PORT")
        kwargs.pop("ssl", None)
        kwargs.pop("server_hostname", None)
    return await _create_connection(self, protocol_factory, host, port, **kwargs)


def _redirected(secure_channel):
    def channel(target, credentials, options=None, *args, **kwargs):
        if HOST in target:
            target = f"127.0.0.1:{_port('STANDIN_GRPC_PORT')}"
            options = [*(options or ()), ("grpc.ssl_target_name_override", HOST)]
        return secure_channel(target, credentials, options, *args, **kwargs)
    return channel


httpx.HTTPTransport.handle_request = handle_request
httpx.AsyncHTTPTransport.handle_async_request = handle_async_request
asyncio.BaseEventLoop.create_connection = create_connection
grpc.secure_channel = _redirected(grpc.secure_channel)
grpc.aio.secure_channel = _redirected(grpc.aio.secure_channel)
