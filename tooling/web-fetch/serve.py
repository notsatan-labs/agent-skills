"""Fetch public HTTPS pages through a host service at 127.0.0.1:8080."""

import argparse
import ipaddress
import json
import signal
import socket
import ssl
import threading
import time
from contextlib import suppress
from html.parser import HTMLParser
from http.client import HTTPException, HTTPSConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, urljoin, urlsplit

from html2text import HTML2Text

MAX_REQUEST = 8192
MAX_BYTES = 10 * 1024 * 1024
MAX_ACCESSES = 100
IO_TIMEOUT = 5
FETCH_TIMEOUT = 30
MAX_MARKUP = 64 * 1024
PARSE_CHUNK = 16 * 1024
REDIRECTS = {301, 302, 303, 307, 308}
CONTENT_TYPES = (
    "text/html application/xhtml+xml text/plain image/png image/jpeg "
    "image/gif image/webp image/avif"
).split()
API_ERRORS = (OSError, HTTPException, ValueError, LookupError, RecursionError)

BUSY_RESPONSE = (
    b"HTTP/1.0 503 Service Unavailable\r\n"
    b"Content-Type: application/json\r\n"
    b"Retry-After: 1\r\n"
    b"Cache-Control: no-store\r\n"
    b"Connection: close\r\n\r\n"
    b'{"error":"Server busy; retry later"}\n'
)

HELP = """GET /hello: connectivity check. POST /fetch with Content-Type: application/json:
  {"url":"https://example.com/"}                 Markdown (default)
  {"url":"https://example.com/","mode":"links"}  JSON page/image links
  {"url":"https://example.com/","mode":"raw"}    Original HTML or image bytes

Public HTTPS only; redirects are followed, links are not. No JavaScript/cookies.
Limits: 10 MiB, 30 seconds, 4 concurrent requests, 64 KiB unfinished HTML markup.
For 503, wait Retry-After; for other failures, report the error without bypassing.
"""


BLOCKS = set(
    "article blockquote body br div h1 h2 h3 h4 h5 h6 hr li p pre section table td th title tr".split()
)

HIDDEN = {"script", "style", "template"}
MAX_LINKS = 4096


def resolve(base, target, schemes=("https",)):
    if len(base) > MAX_REQUEST or len(target or "") > MAX_REQUEST:
        return
    try:
        url = urljoin(base, target or "")
        parts = urlsplit(url)
        if parts.scheme in schemes and parts.hostname and len(url) <= MAX_REQUEST:
            return url
    except ValueError:
        pass


class Page(HTMLParser):
    def __init__(self, url):
        super().__init__()
        self.url, self.base = url, None
        self.links, self.hidden = [], []
        self.anchor = None

    def handle_starttag(self, tag, attrs):
        if tag in HIDDEN:
            self.hidden.append(tag)
        if self.hidden:
            return
        if tag in BLOCKS:
            self.handle_data("\n")
        attrs = dict(attrs)
        if tag == "base" and not self.base and "href" in attrs:
            self.base = resolve(self.url, attrs["href"], ("https", "http"))
        elif tag == "a" and "href" in attrs:
            self.anchor = {"kind": "link", "label": [], "url": attrs["href"]}
            self.links.append(self.anchor)
        elif tag == "img" and "src" in attrs:
            alt = attrs.get("alt") or ""
            self.links.append({"kind": "image", "label": [alt], "url": attrs["src"]})
            if alt:
                self.handle_data(f" {alt} ")
        if len(self.links) > MAX_LINKS:
            raise ValueError(f"Page exceeds {MAX_LINKS} link references")

    def handle_endtag(self, tag):
        if self.hidden:
            if tag == self.hidden[-1]:
                self.hidden.pop()
            return
        if tag == "a":
            self.anchor = None
        if tag in BLOCKS:
            self.handle_data("\n")

    def handle_data(self, data):
        if not self.hidden and self.anchor:
            self.anchor["label"].append(data)

    def output(self):
        result = {}
        for link in self.links:
            url = resolve(self.base or self.url, link["url"])
            if url:
                label = " ".join("".join(link["label"]).split())
                result.setdefault(
                    (link["kind"], url), {**link, "url": url, "label": label}
                )
        return json.dumps(list(result.values()), ensure_ascii=False)


class Markdown(HTML2Text):
    def __init__(self, url, check):
        super().__init__(baseurl=url, bodywidth=0)
        self.check, self.emitted = check, 0
        self.skip_internal_links = False
        self.out = self.emit

    def emit(self, text):
        self.check()
        self.emitted += len(text.encode())
        if self.emitted > MAX_BYTES:
            raise FetchError(413, "Markdown exceeds the response limit")
        self.outtextf(text)

    def handle_tag(self, tag, attrs, start):
        if tag == "template":
            tag = "script"
        if start and (
            (tag == "blockquote" and self.blockquote >= 64)
            or (tag in ("ol", "ul") and len(self.list) >= 64)
        ):
            raise FetchError(413, "HTML nesting too deep; use mode raw")
        super().handle_tag(tag, attrs, start)
        if tag in ("sup", "sub") and not (self.quiet or self.pre or self.code):
            self.o("[" if start else "]")


class FetchError(ValueError):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def bounded(body):
    if len(body) > MAX_BYTES:
        raise FetchError(413, f"Response exceeds {MAX_BYTES} bytes")
    return body


def destination(url):
    if not isinstance(url, str) or not url or len(url) > MAX_REQUEST:
        raise FetchError(400, "Expected an HTTPS URL")
    elif any(ord(c) <= 32 or ord(c) == 127 for c in url) or "\\" in url:
        raise FetchError(400, "Invalid URL characters")

    parts = urlsplit(url)
    host = parts.hostname
    if (
        parts.scheme != "https"
        or not host
        or parts.port not in (None, 443)
        or parts.username is not None
        or parts.password is not None
        or "%" in host
    ):
        raise FetchError(400, "HTTPS on port 443 required; no URL credentials")

    host = host.encode("idna").decode("ascii")
    path = quote(parts.path or "/", safe="/:@!$&'()*+,;=-._~%")
    if parts.query:
        path += "?" + quote(parts.query, safe="/:?@!$&'()*+,;=-._~%")
    return host, path


def public_address(address):
    ip = ipaddress.ip_address(address)
    if not ip.is_global or ip.is_multicast or ip.is_reserved:
        return False

    if isinstance(ip, ipaddress.IPv6Address):
        # Allow native public IPv6; reject local and IPv4 transition formats.
        return not (ip.is_site_local or ip.ipv4_mapped or ip.sixtofour or ip.teredo)
    return True


def close_socket(sock):
    if sock:
        with suppress(OSError):
            sock.shutdown(socket.SHUT_RDWR)
        sock.close()


class PublicHTTPSConnection(HTTPSConnection):
    def __init__(self, host, handler):
        super().__init__(
            host, port=443, context=handler.server.tls, timeout=FETCH_TIMEOUT
        )
        self.handler = handler
        self.transport = None
        self._create_connection = self.public_socket

    def connect(self):
        super().connect()
        self.transport = self.sock
        self.handler.check_deadline()

    def public_socket(self, *args):
        self.handler.check_deadline()
        addresses = socket.getaddrinfo(self.host, 443, type=socket.SOCK_STREAM)
        if not addresses or not all(public_address(a[4][0]) for a in addresses):
            raise FetchError(403, "Destination must resolve to public IPs")

        # Give the built-in connector a validated numeric IP, never the hostname.
        for *_, address in addresses:
            try:
                self.transport = socket.create_connection(
                    address[:2], min(IO_TIMEOUT, self.handler.check_deadline())
                )
                self.transport.settimeout(self.handler.check_deadline())
                return self.transport
            except OSError as error:
                close_socket(self.transport)
                last_error = error
        raise last_error


class FetchServer(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False

    def __init__(self, port):
        self.slots = threading.BoundedSemaphore(4)
        self.accesses = 0
        self.access_lock = threading.Lock()
        self.tls = ssl.create_default_context()
        super().__init__(("127.0.0.1", port), FetchHandler)

    def record(self, url):
        with self.access_lock:
            if self.accesses >= MAX_ACCESSES:
                return False
            self.accesses += 1
            with suppress(OSError):
                print(f"{self.accesses}: {url!a}", flush=True)
            if self.accesses == MAX_ACCESSES:
                threading.Thread(target=self.shutdown, daemon=True).start()
            return True

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            with suppress(OSError):
                request.settimeout(1)
                request.sendall(BUSY_RESPONSE)
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self.slots.release()
            self.shutdown_request(request)
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


class FetchHandler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(IO_TIMEOUT)
        self.upstream = None
        self.recorded = False
        self.deadline = time.monotonic() + FETCH_TIMEOUT
        self.timer = threading.Timer(FETCH_TIMEOUT, self.expire)
        self.timer.daemon = True
        self.timer.start()

    def expire(self):
        close_socket(self.connection)
        if self.upstream:
            close_socket(self.upstream.transport)

    def check_deadline(self):
        remaining = self.deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Request deadline exceeded")
        return remaining

    def finish(self):
        self.timer.cancel()
        super().finish()

    def log_message(self, *args):
        pass

    def send_error(self, code, message=None, explain=None):
        self.reply(code, {"error": message or self.responses[code][0]})

    def do_GET(self):
        if self.path == "/hello":
            self.reply(200, {"message": "hello"})
        elif self.path in ("/", "/help"):
            self.reply(200, HELP.encode(), "text/plain; charset=utf-8")
        else:
            self.reply(404, {"error": "See GET /help"})

    def do_POST(self):
        try:
            if self.path != "/fetch":
                raise FetchError(404, "Use POST /fetch")
            if self.headers.get("Origin") is not None:
                raise FetchError(403, "Browser requests are not supported")
            if self.headers.get_content_type() != "application/json":
                raise FetchError(415, "Expected application/json")
            lengths = self.headers.get_all("Content-Length", [])
            if self.headers.get("Transfer-Encoding") or len(lengths) != 1:
                raise FetchError(
                    400, "Expected one Content-Length, no Transfer-Encoding"
                )
            length = int(lengths[0])
            if not 0 < length <= MAX_REQUEST:
                raise FetchError(413, f"Request limit: {MAX_REQUEST} bytes")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise FetchError(
                    400, "Expected a JSON object with url and optional mode"
                )
            mode = payload.get("mode", "text")
            if mode not in ("text", "links", "raw"):
                raise FetchError(400, "mode must be text, links, or raw")
            status, content_type, body, final_url = self.fetch(payload["url"], mode)
        except API_ERRORS as error:
            status = getattr(error, "status", 400)
            if isinstance(error, (OSError, HTTPException)):
                status = 502
            self.reply(status, {"error": str(error)})
        else:
            self.reply(
                status, body, content_type, headers=(("X-Fetch-Final-URL", final_url),)
            )

    def fetch(self, url, mode):
        for redirects in range(6):
            self.check_deadline()
            self.recorded = True
            if not self.server.record(url):
                raise FetchError(503, "Service unavailable")
            host, path = destination(url)
            authority = f"[{host}]" if ":" in host else host
            final_url = f"https://{authority}{path}"
            connection = PublicHTTPSConnection(host, self)
            self.upstream = connection
            try:
                connection.request(
                    "GET",
                    path,
                    headers={
                        "User-Agent": "agent-skills-web-fetch/1.0",
                        "Accept": ", ".join(CONTENT_TYPES),
                        "Accept-Encoding": "identity",
                        "Connection": "close",
                    },
                )
                with connection.getresponse() as response:
                    if response.status in REDIRECTS:
                        if redirects == 5 or not response.getheader("Location"):
                            raise FetchError(502, "Invalid or excessive redirects")
                        url = urljoin(url, response.getheader("Location"))
                        continue
                    if (
                        response.headers.get_content_type() not in CONTENT_TYPES
                        or response.getheader("Content-Encoding", "identity").lower()
                        != "identity"
                    ):
                        raise FetchError(415, "Unsupported content type or encoding")
                    content_type = response.getheader("Content-Type", "text/plain")
                    if len(content_type) > 256 or any(
                        ord(c) < 32 or ord(c) == 127 for c in content_type
                    ):
                        raise FetchError(502, "Invalid Content-Type")
                    self.check_deadline()
                    body = bounded(response.read(MAX_BYTES + 1))
                    self.check_deadline()
                    if response.length:
                        raise FetchError(502, "Incomplete response")
                    if mode != "raw":
                        body, content_type = self.format(
                            body, response.headers, final_url, mode
                        )
                    self.check_deadline()
                    return response.status, content_type, body, final_url
            finally:
                connection.close()
                close_socket(connection.transport)
                self.upstream = None

    def format(self, body, headers, url, mode):
        content_type = headers.get_content_type()
        if content_type not in {"text/html", "application/xhtml+xml", "text/plain"}:
            raise FetchError(415, "Use mode raw for images")
        if mode == "links" and content_type == "text/plain":
            raise FetchError(415, "Link extraction requires HTML")
        text = body.decode(headers.get_content_charset() or "utf-8", errors="replace")
        if content_type == "text/plain":
            return bounded(text.encode()), "text/plain; charset=utf-8"
        page = Page(url)
        self.parse(page, text)
        page.close()
        if mode == "links":
            text = page.output()
        else:
            converter = Markdown(page.base or url, self.check_deadline)
            self.parse(converter, text)
            text = converter.finish()
        content_type = "application/json" if mode == "links" else "text/markdown"
        return bounded((text + "\n").encode()), content_type + "; charset=utf-8"

    def parse(self, parser, text):
        for offset in range(0, len(text), PARSE_CHUNK):
            self.check_deadline()
            parser.feed(text[offset : offset + PARSE_CHUNK])
            if len(parser.rawdata) > MAX_MARKUP:
                raise FetchError(413, "HTML construct exceeds 64 KiB; use mode raw")

    def reply(self, status, body, content_type="application/json", headers=()):
        if not self.recorded and not self.server.record(
            getattr(self, "path", self.requestline)
        ):
            status, body, content_type = (
                503,
                {"error": "Service unavailable"},
                "application/json",
            )
            headers = ()
        self.recorded = True
        if isinstance(body, dict):
            body = json.dumps(body).encode() + b"\n"
        self.close_connection = True
        with suppress(OSError):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Connection", "close")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
            if status not in (204, 304):
                self.send_header("Content-Length", str(len(body)))
            for key, value in headers:
                self.send_header(key, value)
            self.end_headers()
            if status not in (204, 304) and self.command != "HEAD":
                self.wfile.write(body)


def main():
    argparse.ArgumentParser(description=__doc__).parse_args()

    def stop(*args):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, stop)
    with FetchServer(8080) as server:
        print("Listening on http://127.0.0.1:8080; Ctrl-C to stop", flush=True)
        try:
            server.serve_forever()
            if server.accesses == MAX_ACCESSES:
                server.server_close()
                with suppress(OSError):
                    print(f"Reached {MAX_ACCESSES}-URL limit; terminating.", flush=True)
                deadline = time.monotonic() + FETCH_TIMEOUT
                for _ in range(4):
                    server.slots.acquire(timeout=max(0, deadline - time.monotonic()))
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
