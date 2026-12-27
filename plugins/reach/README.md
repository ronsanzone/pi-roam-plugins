# Reach

Sends messages from agents to your phone by notification, iMessage or Hark.

Needs: a device that allows notifications. iMessage needs a Mac and a separate Apple Account; Hark needs the Sidetone app.

| Way | Used for | Reply |
| --- | --- | --- |
| Notifications | Everything | In Pi |
| iMessage | Everything, for one session | By text |
| [Hark](https://sidetone.page) | Questions only | Approve or Deny, Yes or No, on the lock screen |

Questions go to Hark first, then iMessage, then notifications. Everything else goes to iMessage, then notifications. If one fails, the next is tried.

An agent sends a message when you ask for one, such as "tell me on my phone when the build passes".

## Notifications

1. On an iPhone or iPad, open Pi from its home screen icon.
2. In your settings, choose **Notifications → Allow notifications here**.
3. Choose **Send a test in 10 seconds** and lock the phone.

Each device is allowed separately. Quiet hours and sent messages are in Global's settings under **Notifications**. Quiet hours start as 22:00 to 07:00; only messages marked urgent ignore them.

## iMessage

1. Install [imsg](https://github.com/openclaw/imsg): `brew install steipete/tap/imsg`.
2. In Messages on the Mac, sign in with the bot's Apple Account.
3. Give Pi Roam **Full Disk Access** in Privacy & Security.
4. In the session that should get your texts, choose **⋯ → New in… → Way to reach you**. Under **iMessage**, enter your number and email.
5. Text the bot. At its first answer, allow Pi Roam to control Messages on the Mac's screen.

Anyone who can text from an address you list can give the session instructions. Texts from others, group chats and SMS are ignored.

## Hark

1. Install [Sidetone](https://apps.apple.com/us/app/id6794121509), sign in at [sidetone.page](https://sidetone.page) and make a service.
2. In the place whose sessions may ask, choose **⋯ → New in… → Way to reach you**. Under **Hark**, paste the service's secret address.

Questions can be answered for a day.

## Privacy

- Notifications are encrypted for your device; Apple, Google or Mozilla carry them.
- iMessage is encrypted end to end.
- Hark's server can read and keeps what passes through it.

## Limits

- Notifications go to the Pi's owner only, at most 10 an hour per session.
- An undelivered notification is retried for about two and a half hours.
- iMessage works only on the Mac that runs Pi, while you are logged in.

To add another way, see `provider.ts`.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.reach
```
