<p align="right"><b>English</b> · <a href="README.fr.md">Français</a></p>

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/hero-night-still.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/hero-day-still.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-night.webp">
  <img src="docs/images/hero-day.webp" width="100%" alt="Maison: a drawn house cut open, with every room visible, next to the name of the app and the faces of its members">
</picture>

<h1 align="center">The family app that looks like your house</h1>

<p align="center">
Who has the car, what is missing in the fridge, whose turn it is to take the bins out.<br>
One app for everyone under the same roof, on a server that belongs to you.
</p>

<p align="center">
<a href="https://github.com/linventif/home.linv.dev/actions/workflows/ci.yml"><img src="https://github.com/linventif/home.linv.dev/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
<a href="https://github.com/linventif/home.linv.dev/releases"><img src="https://img.shields.io/github/v/release/linventif/home.linv.dev?label=Android%20app" alt="Latest Android app"></a>
</p>

## Open the door

The home screen is the house, cut open. Each room is a part of the app and tells you what is going on in it. Touch a
room to go in, and slide a finger sideways to walk to the next one. Whatever is waiting for an answer from you is in the
mailbox.

<p align="center"><img src="docs/images/tour.gif" width="300" alt="A finger touches the garage of the drawn house, where a blue car is charging, slides to the living room, ticks a chore under a burst of confetti, and goes back to the snowy house"></p>

Outside, the trees follow the seasons and night falls in the evening.

<p><img src="docs/images/seasons.webp" width="100%" alt="The home screen on three phones: a day in May with blossom, a day in October with falling leaves, and a night in December with snow on the roof"></p>

## Room by room

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/room-agenda.webp" width="100%" alt="The study, with a desk and a calendar"><br>
      <b>Calendar</b><br>
      Everyone's week in one place. Bring in Google, Outlook or school calendars; keep an event private and the others
      only see “busy”.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/room-shopping.webp" width="100%" alt="The kitchen, with a fridge and a pan on the stove"><br>
      <b>Shopping and pantry</b><br>
      Type “2 milk” and it lands in the right aisle. Ticked items move to the cupboards, which tell you what
      should be eaten soon.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/room-todo.webp" width="100%" alt="The laundry room, with a washing machine and tools"><br>
      <b>Chores and repairs</b><br>
      What is due today and whose turn it is. Something broken? Take a photo, and follow it until it is fixed.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/room-chat.webp" width="100%" alt="The living room, with a cat asleep on the sofa"><br>
      <b>Living room</b><br>
      The conversation of the house, with its news in between: the shopping is done, the car is back.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/room-cars.webp" width="100%" alt="The garage, with a red city car and a blue electric car"><br>
      <b>Cars</b><br>
      Who took which one, when it comes back, and whether it is charging. Two people want it at the same time? The reason for the trip decides.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/room-notes.webp" width="100%" alt="The attic, with a chest and boxes"><br>
      <b>Notes and codes</b><br>
      The Wi-Fi password, the gate code, the plumber's number. The sensitive ones ask for your fingerprint.
    </td>
  </tr>
</table>

No car? Then no garage. Rooms you don't need disappear from the house, and a connected pool, gate or vegetable garden
shows up outside. [Everything it does, in detail](docs/features.md).

## Everyone makes it theirs

Pick a face, or use a photo.

<p><img src="docs/images/people.webp" width="100%" alt="Two dozen drawn characters with different hair, skin tones, glasses and beards, and a few animals"></p>

Pick what is parked in the garage.

<p><img src="docs/images/cars.webp" width="100%" alt="Six drawn cars on a road: city car, classic, electric, estate, van and convertible"></p>

Pick the icon on your phone. Left alone, it follows the seasons, gets haunted for Halloween and turns into gingerbread
for Christmas.

<p><img src="docs/images/icons.webp" width="100%" alt="The fifteen app icons, from the four seasons to a cat, a mushroom and a pixel-art house"></p>

## One person sets it up, the others just use it

An admin chooses the rooms and their order, and adds the members. On their first visit, everyone is guided through
notifications and their character, and that's it.

On Android there is a real app, which updates itself. Everywhere else, Maison installs from the browser.

<p><img src="docs/images/daily.webp" width="100%" alt="Three phones: a conversation in the living room, the two cars, one of them charging, and the settings where the admin arranges the house"></p>

## Your house, your server

- Everything is stored on your own server. No ads, no tracking, no account with anyone else.
- Sign in with your fingerprint. The app can lock itself, and your other devices are told when
  a fingerprint is added to your account.
- Codes are encrypted in the database, and notifications are encrypted all the way to the phone.
- Every night, an encrypted backup with [Plakar](https://plakar.io), turned on with one button.

**Not there yet: end-to-end encryption.** Today, whoever controls the server can read what it holds. Closing that gap
is the next big step. [What protects your data today](docs/security.md).

## Try it

With Docker:

```bash
git clone https://github.com/linventif/home.linv.dev.git && cd home.linv.dev
cp .env.example .env      # then choose ADMIN_PASSWORD in this file
docker compose up -d
```

Open <http://localhost:8080> and sign in as `admin`.

To use it on phones, put it behind an HTTPS address and set `PUBLIC_URL` to that address: fingerprints and
notifications need it.

> [!NOTE]
> The same Android app opens any Maison server: scan the QR code of an invitation, or type the address of yours.
> [How it works](docs/houses.md).

## Under the roof

Rust ([axum](https://github.com/tokio-rs/axum)) and SQLite on the server, React and Tailwind CSS for the interface,
Kotlin for Android. One Docker image, one database file.

| Page | What is in it |
| --- | --- |
| [Houses and invitations](docs/houses.md) | Invite with a QR code, run a server for several houses |
| [Development](docs/development.md) | Run it from source, architecture, tests |
| [API](docs/api.md) | Routes and tokens, for scripts and home automation |
| [AI assistants](docs/mcp.md) | Ask your assistant to fill the shopping list (MCP) |
| [Connected devices](docs/devices.md) | Plug in an ESP32, a pump, a gate |
| [Plugins](docs/plugins.md) | Add a page of your own to the house |
| [Android app](docs/android.md) | Install, build, sign |
| [Website](docs/website.md) | The home page of maison.linv.dev |
| [Backups](docs/backups.md) | Turn them on, restore |
| [Security](docs/security.md) | What is in place, what is missing |
| [Deployment on Proxmox](docs/deployment/proxmox.md) | How home.linv.dev itself runs |

These pages and the interface are in French for now. English is on its way, and will become the default.

## Join in

Maison started as the app of one family and is opening up to others.
[Open an issue](https://github.com/linventif/home.linv.dev/issues) to report a bug, suggest a room or offer a drawing.

<sub>The people, cars and messages in the screenshots are made up.</sub>
