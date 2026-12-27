# Home screen sign-in

Adds a field for a sign-in link to Pi's signed-out page.

Needs: an iPhone or iPad with Pi on its home screen. iOS gives home screen apps their own storage and no address bar, so a sign-in link can't be opened there.

1. In a signed-in browser, open **Your settings → Sign-ins and security → Sign in another device** and choose **Copy**. Don't open the link: it works once.
2. Paste it in the home screen app within 10 minutes.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.homescreen
```
