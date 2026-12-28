# Duo

Fits Pi to the iPhone Duo's screen, closed and open.

Needs: an iPhone Duo. The buttons beside the clock also need iOS 27.3 or newer and Pi on the home screen.

Other phones, tablets and computers don't change.

## What it does

- **Beside the clock:** buttons for the sidebar, the views beside the chat, and **⋯** with the chat's model, location, usage, **Share…** and **Session info**. **⋯** replaces the row under the message box. With [Bots](../bots/README.md) on, the bot is there too.
- **Closed:** nothing on top of the chat; its name is in the sidebar. With [Panes](../panes/README.md) on, what is open beside the chat has its buttons beside the clock. Without it, the tabs stay.
- **Message box:** one line that grows with your words.
- **Open, held sideways:** two columns that meet at the fold. A view opened beside the chat replaces the sidebar until you close it. Drag the divider to resize.
- **Opening and closing:** your reading position is kept.

To add Pi to the home screen, choose **Share → Add to Home Screen** in Safari. In Safari itself, and on iOS 27.2, Pi's own buttons and tabs stay.

## Limits

- Held upright, the open phone shows Pi's one-column phone layout.
- A home screen app can't tell when the phone is half folded.
- iOS 27.3 can leave a blank strip when you return to Pi. To remove it, close Pi in the app switcher or fold and unfold the phone.
- An update of Pi or iOS can break the buttons or the layout. Turn the plugin off until it is updated.
- The Duo is recognized by its screen size, since iOS doesn't name the model.
- With a plugin that replaces Pi's title bar and leaves out **☰**, there is no sidebar button.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.duo
```
