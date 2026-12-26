# Reach

Reach is how your agents get to you when you aren't looking, and how you answer. It has three ways, and uses the best one you set up:

| Way | Good for | You can answer |
| --- | --- | --- |
| **Notifications** | Anything, privately: only your device can read them | In Roam, which a tap opens |
| **iMessage** | Talking with one session, such as your assistant | By texting back |
| **Hark** ([Sidetone](https://sidetone.page)) | Quick questions | On the lock screen: Approve or Deny, Yes or No |

A question goes to Hark first, then iMessage, then notifications. Anything else goes to iMessage first, then notifications. Hark gets nothing but those questions, because its server keeps what passes through it. When one way fails, the next is tried.

## Allow a device

1. On an iPhone or iPad, open Roam from its home screen icon. Notifications don't work in Safari itself there.
2. Open your settings, choose **Notifications**, then **Allow notifications here**, and confirm.
3. Choose **Send a test in 10 seconds** and lock the phone.

Each device is allowed on its own. The list shows how the last send to each one went, and turns any of them off.

## Get told

Ask in any session: "tell me on my phone when the build passes." The agent sends one notification, and a tap on it opens that session. Everything else it writes stays in the session.

Under **Notifications** in Global's settings you see what agents sent and set **Quiet hours**, 22:00 to 07:00 at first. A notification waits until they end, unless the agent marks it as urgent. One that can't be delivered is tried again for about two and a half hours.

## Text a session

The bot needs an Apple Account of its own, and this Mac's Messages must be signed in with it.

1. Install [imsg](https://github.com/openclaw/imsg): `brew install steipete/tap/imsg`.
2. In Messages on this Mac, open **Settings**, **iMessage**, sign out, and sign in as the bot.
3. Give Pi Roam **Full Disk Access** in the Mac's Privacy & Security settings.
4. In the session that should get your texts, choose **⋯**, **New in…**, **Way to reach you**. Under **iMessage**, write your own number and email, as your iPhone sends from them.
5. Text the bot. The first time it answers, the Mac asks whether Pi Roam may control Messages: allow it, on the Mac's own screen.

When an answer takes more than a few seconds, 👀 comes back first: your text arrived and the agent is working on it. Texts you add within a minute, before the answer, get no other. It is a message of its own, not a reaction on your bubble, because Messages only lets those through while the Mac is unlocked.

Your texts count as your own words in that session. Texts from anyone else, group chats and SMS never reach it, and nobody else gets an answer. Whoever can text from an address you list can speak as you, so list only what you text from: your number is enough. Attachments arrive as files the agent can open.

## Answer on the lock screen

1. Install [Sidetone for iPhone](https://apps.apple.com/us/app/id6794121509), sign in at [sidetone.page](https://sidetone.page), and make a service.
2. In the place whose sessions may ask you, choose **⋯**, **New in…**, **Way to reach you**. Under **Hark**, paste the service's secret address.

A question can be answered for a day. Your answer goes to the session that asked, together with the question, so a yes is never taken for something else. Only a press comes back, never words, and what the agent answers to it reaches you by iMessage or a notification.

## Add another way

A provider is one file: `send`, and `receive` if it can be answered on. See `provider.ts` for what it is given and answers, and `provider-hark.ts` for a whole one. Then add its name to `ProviderName` in `contract.ts`, itself to `providers.ts`, its place to `orderOf` in `rules.ts`, and its fields to `channel-settings.tsx`.

## What leaves your Mac

Your Roam encrypts each notification for that one device and hands it to the device's push service: Apple's, Google's or Mozilla's. The service carries it and can't read it. A notification arrives without Tailscale, but opening Roam from it needs the connection Roam itself needs. An iMessage goes through Apple, encrypted end to end. What goes through Hark can be read by its server and is kept there.

## Limits

- Notifications go to the Pi's owner, not to other people you share it with.
- A session sends at most 10 an hour.
- iMessage works on the Mac that runs Roam only, while you are logged in there.
- A device that turned notifications off, or removed Roam, leaves the list at the next send.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.reach
```
