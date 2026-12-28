# WhatsApp Data Revision Bot

A WhatsApp bot that lets admins fix participant data for competitions by sending a short form in chat. Every change is previewed, confirmed with `YA` (yes), and written to an audit log.

This is a **demo version**. All events, people, schools, phone numbers, and emails in it are fake, and it does not connect to any real system. The bot talks to admins in Indonesian.

## Try it in two minutes

You need Node.js 22.13 or newer. No WhatsApp account is required.

```bash
npm install
npm run simulate
```

Then type `/bantuan` to see the menu. To run a complete edit in one go (Bash):

```bash
node scripts/simulate.js $'ganti sekolah\nNAMA : Andi Sampel\nSEKOLAH BENAR : SMA Contoh 9\nEVENT : DSO SUMSEL 2027' "YA"
```

`npm run reset-demo` restores the original fake data, and `npm test` runs the tests.

## What a chat looks like

```
Admin: ganti nama                        (change name)
       NAMA SALAH : Budi Contoh          (wrong name)
       NAMA BENAR : Budi Santoso         (correct name)
       EVENT : DSO SUMSEL 2027

Bot  : Perubahan untuk Budi Contoh (Matematika, Kelas 8 SMP):
       • Nama: Budi Contoh → Budi Santoso
       Ketik YA untuk simpan, atau /batal.

Admin: YA

Bot  : ✅ Tersimpan
```

## Features

- **Forms instead of commands.** Send `GANTI NAMA`, `GANTI SEKOLAH`, and so on, and the bot replies with a template to copy.
- **Flexible event names.** `dso sumsel 2027` finds "Demo Science Olympiad (DSO) 2027 Provinsi Sumatera Selatan". If several events match, the bot asks which one.
- **Tolerant input.** Phone numbers, dates, classes, and subjects are accepted in the ways people usually write them.

## Safety rules

- Only whitelisted numbers get a reply.
- Nothing is saved without a preview and a `YA` within 5 minutes.
- Only events listed in `event-diizinkan.txt` can be edited. If the file is empty or missing, every change is refused.
- If the data changed after the preview, the edit is cancelled.
- There is no delete function, and email addresses cannot be changed.
- Saved, failed, cancelled, and blocked changes are recorded in the audit log.

## Commands

| Message                        | What it does                                |
| ------------------------------ | ------------------------------------------- |
| `/bantuan`                   | Show the menu                               |
| `/perintah`                  | List all commands                           |
| `/event <keywords>`          | Choose the active event                     |
| `/edit <no> <field> <value>` | Edit a person from a list the bot has shown |
| `YA`                         | Save the pending change                     |
| `/batal`                     | Discard the pending change                  |

## Run it on WhatsApp

1. Copy `.env.example` to `.env` and set `WHITELIST_ADMIN` to the admin's number.
2. Run `npm start` and scan the QR code with the WhatsApp account the **bot** will use. It must be a different number from the admin's.
3. Send `/bantuan` to the bot from the admin's number.

The session is stored in `auth_info/`. Anyone with that folder can use the bot's WhatsApp account, so never share or commit it.

This project uses [Baileys](https://github.com/WhiskeySockets/Baileys), an unofficial WhatsApp library. WhatsApp may restrict accounts that use unofficial clients, so use a spare number.

## Use your own data

All data access is in `src/dataClient.js`. Replace its contents with calls to your own API or database and keep the exported functions. The rest of the bot does not need to know where the data comes from.

| File                                  | Role                                     |
| ------------------------------------- | ---------------------------------------- |
| `src/commands.js`                   | Reads messages and forms, builds replies |
| `src/dataClient.js`                 | Reads, validates, and updates data       |
| `src/eventMatcher.js`               | Matches free text to an event            |
| `src/eventDiizinkan.js`             | Checks the list of editable events       |
| `src/state.js`, `src/auditLog.js` | Per-admin state and audit log (SQLite)   |
| `src/whatsapp.js`                   | WhatsApp connection                      |

## License

[MIT](LICENSE)
