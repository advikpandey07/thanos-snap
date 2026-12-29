# 🫰 Thanos Snap Camera

Snap your fingers on a video call and turn to dust. Snap again to come back.

# You, snap, gone<img width="1952" height="490" alt="demo" src="https://github.com/user-attachments/assets/69b1cf61-e1ee-460a-b023-c0f3afb8ab3c" />


A browser extension for Chrome, Edge and Brave. Made for call websites such as Google Meet. No server, no account, no libraries to install.

## Install
1. Click the green **Code** button, then **Download ZIP**, and unzip it.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the folder that contains `manifest.json`.

## Use
1. Open (or reload) your call website and turn the camera on. Keep the laptop still.
2. **Move fully out of view for 3 seconds**, until you see "Room saved".
3. Come back and snap. Snap again to return.

**Snap shape:** thumb on middle finger, ring and little finger folded. Keep your hand still for a moment, then flick. To come back you can also hold that shape for 1 second.

<img width="288" height="214" alt="popup" src="https://github.com/user-attachments/assets/246583eb-43af-48ab-9172-5d73eec883d0" />


| Control | What it does |
|---|---|
| `Alt + Shift + S` | Vanish or return (Mac: Option + Shift + S) |
| `Alt + Shift + B` | Save the room after 3 seconds, if it was not saved by itself |
| **Effect on** | Turns the whole effect on or off |
| **Finger snap** | Off means only the keyboard and button work |

## How it works
1. The extension replaces the website's camera with a processed copy.
2. It saves one photo of your empty room.
3. A hand-tracking model watches for the snap.
4. A body cut-out model finds you, and your pixels break into dust.
5. While you are gone, the call sees the saved photo.

## Known limits
- Finger snap detection is experimental. It can miss a snap or trigger by mistake, especially in poor light.
- A problem has been seen with Bluetooth earphones and is not confirmed fixed.
- It does not work in the Zoom or Teams desktop apps, or on phones.
- While invisible, the picture is a still photo, and people can still hear you.

## Problems
| Problem | Fix |
|---|---|
| "No camera found" | Reload the call tab, then turn the camera on. |
| "Room saved" never appears | Press `Alt + Shift + B` and move out. |
| An old room is shown | Move out of view again for 3 seconds. |
| Vanishes by mistake | Untick **Finger snap**. |

## Project structure
```
manifest.json     extension settings
inject.js         camera, snap detection, dust effect
bridge.js         connects the web page and the extension
background.js     loads the AI library when the camera opens
popup.html/.js    control window
models/           hand and body models
vendor/           MediaPipe library
images/           pictures for this page
```

## Privacy
Video is processed on your computer and is not uploaded by this extension. The room photo is kept in memory only and is lost when the tab closes. The extension asks for access to all sites so it can work on any call website.

Please use it for fun, and follow the rules of your class or meeting.

## Credits and license
Code: MIT, see [LICENSE](LICENSE). The files in `models/` and `vendor/` are from Google MediaPipe (Apache-2.0), see [THIRD_PARTY.md](THIRD_PARTY.md). This is a fan project, not connected with Marvel or Google.


## Author
**Advik Pandey**
