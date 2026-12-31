# Putting it on the internet

At home, `http://<your machine>:3000` is enough. For players elsewhere, give it a name and HTTPS.

## Why HTTPS

The game works without. But only with HTTPS can players install it as an app, copy to the clipboard, and know that nobody between you and them reads their password.

## What to open

| Port | Open it to |
|---|---|
| 443 (and 80) | Everyone: the proxy below |
| 3000 | Nobody but the proxy |
| 8484, 7575 and up | The client's machine only. Players never connect to them |
| 8585 (the server's admin page), 3011 (the editor), 3307 (the database) | **Never** the internet |

## With Caddy

[Caddy](https://caddyserver.com) gets the certificate itself. The whole `Caddyfile`:

```
play.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

## With nginx

```nginx
server {
    listen 443 ssl;
    server_name play.example.com;
    ssl_certificate     /etc/letsencrypt/live/play.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/play.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;       # the game's connection is a WebSocket
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 1h;                        # and it stays open
    }
}
```

Keep `Host` as it is: with `Server.AuthenticatedClient` on, the client only serves its own pages, and tells them by that.

## The best place for it

- **Close to the players** matters more than fast. Every step and hit crosses the line; the client itself needs little of the machine.
- **The game server close to the client.** The two talk all the time. On the same machine is best.
- **Enough upload.** Someone's first visit fetches many megabytes of pictures. Browsers keep them after that.
- A CDN in front may keep `/assets/`: an address changes when its file does. It must let WebSockets through on `/ws`.

## Before you invite people

- [ ] The admin page's password and the editor's are long, and neither can be reached from outside.
- [ ] `DB_USER` and `DB_PASS` aren't the ones it came with.
- [ ] There is a [backup of the database](https://github.com/comcad/Voyage-Server/blob/main/docs/DATABASE.md#backing-up) every day.
- [ ] If only your own client should get in: `AUTHENTICATED_CLIENT` and a key, on both sides.
- [ ] You have read the disclaimer in the README. You use your own game files, and nothing here is for making money.
