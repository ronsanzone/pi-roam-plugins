# Reach

Reach lets your own Roam send notifications to your phone and other devices. Allow a device under **Notifications** in your settings, and send it a test.

## Allow a device

1. On an iPhone or iPad, open Roam from its home screen icon. Notifications don't work in Safari itself there.
2. Open your settings, choose **Notifications**, then **Allow notifications here**, and confirm.
3. Choose **Send a test in 10 seconds** and lock the phone.

Each device is allowed on its own. The list shows how the last send to each one went, and turns any of them off.

## What leaves your Mac

Your Roam encrypts each notification for that one device and hands it to the device's push service: Apple's, Google's or Mozilla's. The service carries it and can't read it. A notification arrives without Tailscale, but opening Roam from it needs the connection Roam itself needs.

## Limits

- This version sends only the test. Agents can't notify you yet.
- A device that turned notifications off, or removed Roam, leaves the list at the next send.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.reach
```
