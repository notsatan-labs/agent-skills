# web-fetch

Python 3.12+ with `html2text`. Agents use HTTP directly; no client install,
authentication, or per-site allowlist.

## Start

```sh
make install
"$HOME/.virtualenvs/agent-skills/bin/python" -B tooling/web-fetch/serve.py
```

Listens on `127.0.0.1:8080` and prints each accessed URL to the terminal.
Ctrl-C/SIGTERM stops it; restart after code changes. No log files are written.

## Client access

The runtime must expose the host's loopback listener. **SBX example:**

```sh
curl --fail-with-body http://host.docker.internal:8080/hello
curl --fail-with-body http://host.docker.internal:8080/help
curl --fail-with-body --max-time 40 http://host.docker.internal:8080/fetch \
  -H 'Content-Type: application/json' \
  --data '{"url":"https://example.com/"}'
```

`/hello` checks connectivity; `/help` documents the API. Markdown is the default
(`mode: "text"`), including link destinations, headings, lists, images, and
code-block indentation. Superscripts/subscripts use brackets. Conversion uses
`html2text` without site-specific extraction rules. If output is unclear,
use `raw` to inspect the original HTML through the same service.

Add `"mode":"links"` for labeled HTTPS URLs or `"mode":"raw"` for original
HTML/image bytes. No links are fetched automatically. Responses include
`X-Fetch-Final-URL`; errors are JSON. For `503`, honor `Retry-After: 1`.

For SBX default deny, allow the endpoint on the host:

```sh
sbx policy allow network localhost:8080
```

This example rule applies across sandboxes. Preserve runtime proxy settings;
no sandbox port publishing is needed. Read policy errors and inspect
`sbx policy ls` / `sbx policy log`: explicit denies override allows; approvals
need host review; organization-policy blocks require an organization change.
Other runtimes must supply their own host-access route.

## Bounds

- Public HTTPS/443, native IPv4/IPv6, five redirects; pinned DNS and verified TLS.
  Local/private/reserved/multicast and IPv6 transition addresses are blocked.
- HTML, XHTML, text, PNG, JPEG, GIF, WebP, AVIF. No JavaScript, image decoding,
  external entities, cookies, custom outbound headers, browser-origin requests,
  or compressed responses.
- Four handlers, 8 KiB requests, 10 MiB source/output, memory only.
- One 30-second request deadline; five-second idle/connect timeouts. OS DNS
  may hold a handler until it returns; expired requests cannot connect.
- Links: 4096 references, 8192-character URLs. Formatter: 64 KiB pending markup,
  64 nested lists/quotes, bounded Markdown output; use `raw` for larger inputs.
  Text uses the declared charset or UTF-8.

Other network permissions remain after stopping. Keep host code outside
client-writable mounts if the boundary must resist deliberate code tampering.
