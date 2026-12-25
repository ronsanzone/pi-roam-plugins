# Home screen sign-in

iOS gives a home screen web app its own storage, so Pi starts signed out there, with no address bar to open a sign-in
link in. This adds a **Paste sign-in link** box to the signed-out page.

In a signed-in browser: **Your settings** → **Sign-ins and security** → **Sign in another device** → **Copy** (don't
open the link: it works once). Paste it in the home screen app within 10 minutes.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.homescreen
```
