# Security

## Reporting a security problem

Please report security problems privately, so they can be fixed before anyone else learns about them:

1. Open the [**Security** tab](https://github.com/racstan/progressor-mcp/security) of this repository.
2. Choose **Report a vulnerability** and describe what you found, with the steps to reproduce it if you can.

Only the maintainer sees the report. You'll get a reply there, usually within a few days, and credit in the changelog when the fix is released if you'd like it.

Please don't report security problems in public issues. Everything else (bugs, setup trouble, ideas) is welcome in [GitHub issues](https://github.com/racstan/progressor-mcp/issues).

## Supported versions

Fixes go into the latest release. Update with `npm install -g progressor-mcp@latest`, or `docker pull ghcr.io/racstan/progressor-mcp:latest` for the Docker image.

## What Progressor does with your data

Progressor runs on your own computer. The plan is kept in your project's `.progressor/` folder, and the dashboard listens on localhost only (inside Docker, on the container's address, which you publish to `127.0.0.1`), unless you turn on **Settings › Phone and network** (below). It sends nothing anywhere unless you set up phone notifications through ntfy, which sends only the notification text to the ntfy server you choose.

## The dashboard on your network

**Settings › Phone and network › Open this dashboard on my phone, tablet or other computers** is off by default. When you turn it on:

- The dashboard also listens on this computer's network addresses (its Wi-Fi and cable ones, such as `192.168.1.20`), on the same port. Anything on the same network can then reach it, so turn it on only at home or on another network you trust, never on public Wi-Fi.
- **Every request that comes in on a network address needs a signed-in device**, whatever host name it uses. A device signs in by scanning the QR code shown in Settings on this computer (a link with a 192-bit key) or by typing the 8-character code shown beside it. Signing in gives the device a cookie (`HttpOnly`, `SameSite=Lax`) that lasts a year. Until then it sees only the sign-in page: no plans, no live updates, not even the version.
- **Guessing the code does not work:** after 5 wrong codes, a device's address must wait 15 minutes. The QR code still works meanwhile.
- **A signed-in device can do what this computer's page can**: read every project on the dashboard and make the same changes (mark things to try, message your AI, edit notes and settings, stop a Progressor server). Each change must come from the dashboard's page served on that same network address, carrying its token, so another website cannot send one. A device on the network can never take the dashboard over from this computer's Progressor, see the sign-in key or code, make a new code, turn this setting off or reset all settings: those are left to this computer.
- **Sign every device out (new code)**, on this computer, makes a new key: every device is signed out at once, and its open pages go back to the sign-in page. Turning the setting off closes the network addresses straight away.
- The connection is plain HTTP, as on localhost: someone who can watch the traffic on your network could read the plans and the device cookie. That is another reason to use it only on networks you trust. Over Tailscale the traffic is encrypted between your devices.
- **Tailscale:** this computer's Tailscale address is one of its network addresses, so the same rules apply. Its own MagicDNS name (read from `tailscale status`) is accepted as a host name; no other `.ts.net` name is. A request that `tailscale serve` passes on to localhost under that name is treated as a device on the network, never as this computer: it needs the sign-in cookie, its changes must come from the `https://` page of that name, its cookie is marked `Secure`, and it can never reach the AI connection, the hooks or take the dashboard over. Requests through Tailscale Funnel (the public internet) are refused. All `tailscale serve` users come in from `127.0.0.1`, so 5 wrong codes there make every one of them wait 15 minutes.
- The key is kept with your settings (`~/.progressor/settings.json`, never in a project's `.progressor/` folder) and is never shown back in Settings.
- Requests to `localhost` work exactly as before, with no sign-in.
