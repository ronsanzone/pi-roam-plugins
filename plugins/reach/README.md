# Reach

Reach lets your agents send notifications to your phone and other devices, from your own Roam. Allow a device under **Notifications** in your settings, then ask an agent to tell you when something is done.

## Allow a device

1. On an iPhone or iPad, open Roam from its home screen icon. Notifications don't work in Safari itself there.
2. Open your settings, choose **Notifications**, then **Allow notifications here**, and confirm.
3. Choose **Send a test in 10 seconds** and lock the phone.

Each device is allowed on its own. The list shows how the last send to each one went, and turns any of them off.

## Get told

Ask in any session: "tell me on my phone when the build passes." The agent sends one notification, and a tap on it opens that session. Everything else it writes stays in the session.

Under **Notifications** in Global's settings you see what agents sent and set **Quiet hours**, 22:00 to 07:00 at first. A notification waits until they end, unless the agent marks it as urgent. One that can't be delivered is tried again for about two and a half hours.

## What leaves your Mac

Your Roam encrypts each notification for that one device and hands it to the device's push service: Apple's, Google's or Mozilla's. The service carries it and can't read it. A notification arrives without Tailscale, but opening Roam from it needs the connection Roam itself needs.

## Limits

- Notifications go to the Pi's owner, not to other people you share it with.
- A session sends at most 10 an hour.
- You can't answer from the notification itself.
- A device that turned notifications off, or removed Roam, leaves the list at the next send.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.reach
```
