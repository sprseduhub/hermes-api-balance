# API Balance for Hermes Agent

See how much credit is left with your model provider without leaving the chat.

| Mini pill under the chat box | Card when you click it |
|---|---|
| ![Balance pill](docs/pill.png) | ![Balance card](docs/card.png) |

- **Pill under the chat box** (Desktop / web app): shows the provider and balance, e.g. `Venice $5.00`. Click it for the card.
- **Card**: current balance, used today, % left since your last top-up, a "Low soon" warning, and a Refresh button.
- **Dashboard**: the same card in the header and on the Analytics page.
- **Follows the model you're using**: the provider is detected from the running model and your `model:` config, so switching models switches the card.
- Refreshes every 5 minutes, and when you come back to the window.

## Supported providers

| Provider | Secret | What it shows |
|---|---|---|
| Venice | `VENICE_API_KEY` | USD + bundled credits balance, DIEM |
| OpenRouter | `OPENROUTER_API_KEY` | Credits left, usage today, key limit |
| DeepSeek | `DEEPSEEK_API_KEY` | Account balance |

Other providers show "no balance API" because they don't share a balance through their API.

## Install

```bash
hermes plugins install sprseduhub/hermes-api-balance --no-enable
hermes plugins enable api-balance
```

Then reload the Desktop app or the dashboard page.

## Set your key

Open **Settings → Plugins → API Balance** in the Desktop app and paste the key for the provider you use. Hermes stores it through its own secret route; the plugin reads it on the server with `get_secret()` and never sends it to the browser. You only need keys for the providers you want to see.

If no key is set, the card says which one to add.

## Settings

All optional, under **Settings → Plugins → API Balance** (or `plugins.entries.api-balance.settings` in `config.yaml`):

| Setting | Default | Meaning |
|---|---|---|
| `timezone` | server time | IANA zone for when "used today" resets |
| `low_balance_usd` | `1.0` | "Low soon" below this balance |
| `low_percent` | `20` | ...or below this % of the last top-up |
| `cache_seconds` | `60` | Shortest gap between calls to a provider |
| `default_provider` | detect | Force `venice`, `openrouter` or `deepseek` |

## Add a provider

In `dashboard/balance_api.py`:

1. Write `async def fetch_myprovider(key) -> dict` that returns `{"balance": float, "currency": "USD"}` (optionally `used_today_provider` and `extra`).
2. Add it to `PROVIDERS`: `"myprovider": ("My Provider", "MYPROVIDER_API_KEY", fetch_myprovider, "where to get a key")`.
3. Add a matching `type: secret` field to `config_schema` in `plugin.yaml`.

Pull requests welcome.

## What it does on your machine (disclosure)

- **Network**: calls only the balance endpoints of the provider in use: `api.venice.ai`, `openrouter.ai`, `api.deepseek.com`. No telemetry.
- **Credentials**: reads provider keys only through Hermes's `agent.secret_scope.get_secret`. It never reads `.env`, `auth.json` or any other credential store, and never stores keys itself.
- **Files**: reads Hermes config through `load_config_readonly()` (model and plugin settings). Writes only `state.json` (last balance readings, for "used today") in its own `plugin-data/api-balance/` folder.
- **No** shell commands, background processes, or self-updates.

## Layout

```
plugin.yaml
dashboard/manifest.json      # web dashboard slots
dashboard/balance_api.py     # backend: GET /api/plugins/api-balance/balance
dashboard/dist/index.js      # dashboard pill + card
dashboard/dist/style.css
desktop/plugin.js            # Desktop / web app pill + card (Plugin SDK)
```

## License

MIT
