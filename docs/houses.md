# Houses and invitations

## Which one do I need?

| | You get | Who looks after the server |
| --- | --- | --- |
| **A house on a shared server** | A house in a minute, nothing to install | Whoever runs that server |
| **Your own server** | One house, all the settings, your own devices | You |

Both use the same app and the same invitations. **Whoever runs a server can read what its houses hold**: there is no
end-to-end encryption yet. Only pick a shared server run by someone you trust.

## Invite people

**Settings → People → Invite with a QR code.** The other person scans it with the camera of their phone, chooses a name
and a password, and is in. The link under the code works too.

An invitation lasts 48 hours, for 10 people at most, and can be cancelled at any time. It never gives admin rights. Show
it only to the people you want in: anyone who has it can come in.

The code holds a full address, such as `https://maison.example.com/join#…`. That is why the same app opens any server,
yours included. The part after `#` is the secret: browsers never send it when they load the page, so it stays out of
server logs.

## The Android app

The app starts on the shared server at `maison.linv.dev`. To open another one, scan its QR code, or type its address
under **Another server**. The app shows the address and asks before it changes server.

Phones that already had the app stay on `home.linv.dev`.

Fingerprints work in the app when the server knows its signature, which is the case for every server that runs the
published image. The app is only offered for download by servers that carry it: `/app/maison.apk`.

## Run a shared server

One server, many houses. Each house has its own folder, with its own database, photos and keys. Nothing is shared
between two houses.

In `.env`:

```bash
PUBLIC_URL=https://maison.example.com
HOSTED=true
MAX_HOUSES=100
```

| Setting | Meaning |
| --- | --- |
| `HOSTED` | `true`: anyone can create a house on this server |
| `HOUSES_DIR` | Where the houses live. `/data/houses` in Docker |
| `MAX_HOUSES` | No new house past this number. 100 by default |
| `SITE_DIR` | Folder of a home page, shown to visitors who have no house yet. Optional |

`ADMIN_*` settings are not used: whoever creates a house is its admin.

Good to know before you open one:

- **The address is for good.** Fingerprints are tied to it: change it, and everyone has to add theirs again.
- **Backups are yours to do.** The button in the app is for servers with one house. Copy the whole `/data` folder with
  the app stopped, or the databases with `sqlite3 … ".backup"`.
- **There is no size limit per house yet.** Watch the disk.
- A house on a shared server cannot reach your home network: no connected devices at a private address.
- An address can create 3 houses every 15 minutes.

A server with one house does not become a shared one by itself: turning on `HOSTED` starts from an empty street, and the
house at `/data/home.db` is left where it is.

Someone lost all their fingerprints:

```bash
docker compose exec app home-hub reset-passkeys <username> <house code>
```
