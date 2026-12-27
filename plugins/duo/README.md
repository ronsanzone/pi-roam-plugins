# Duo

Fits Pi to an iPhone Duo, closed and open. On any other phone, tablet or computer it changes nothing.

## What it does

**Beside the clock**, with the app on your Home Screen and iOS 27.3 or newer:

- **Sidebar** shows and hides it. A dot says something in the Inbox waits for you.
- **Open beside the chat**: Files, Changes, Terminals, what the session holds, and **New…**
- **⋯**: the chat's model, where it works, what it used, **Share…** and **Session info**. The row under the message box, which said this, is gone.
- With the [Bots](../bots/) plugin on, your bot has a bubble at the bottom while the sidebar is hidden.

**Closed**

- Where the buttons stand beside the clock, there are no tabs while only Chat is open. A second view brings them.
- The message box is one line until you press it.

**Open, held sideways**

- Two columns, not three. A view opened beside the chat takes the sidebar's place, and the two meet at the fold. Close the view and the sidebar is back.
- Press **Sidebar** meanwhile and it lies over the chat, until you choose something or press beside it.
- A line between chat and view that you dragged stays where you put it.

**Opening and closing**

- The line you were reading stays at the top. Pi alone goes to the end of the conversation.

## What it needs

- Pi Roam 1.12 and an iPhone Duo.
- iOS 27.3 for the buttons beside the clock, and Pi on your Home Screen: in Safari, **Share**, **Add to Home Screen**. On iOS 27.2, and in Safari itself, iOS keeps that strip to itself; you get the rest, with Pi's own buttons where they were.

Installing brings this repository's other plugins too. They stay off.

## Good to know

- **Coming back to Pi**, iOS 27.3 sometimes leaves out a strip as high as a status bar. The plugin stretches the page over it. If a blank strip is there all the same, close Pi in the app switcher or open and close the phone.
- **Held upright**, the open phone shows Pi's phone layout: one column.
- **Half folded**, a Home Screen app can't tell. With a view open the fold is between the columns; else it crosses the chat.
- **An update of Pi** may move what the plugin holds on to. A button may then do nothing, or something may stand twice. Turn the plugin off (**Sidebar**, the gear, **Plugins**) until it is updated.
- **An update of iOS** may change how much of the screen a Home Screen app gets. It did in 27.2 and again in 27.3.
- It tells a Duo by its screen's shape, as iOS doesn't name the phone.
- Another plugin that draws its own title bar or tabs keeps them. If it leaves out Pi's ☰, there is no **Sidebar** button either.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.duo
```
