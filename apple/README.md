# Cosmic Sightlines for iPhone and Mac (test app)

Native SwiftUI controls around the same 3D view as the website. The view runs from files inside the app, so it
works offline, apart from the deepest zoom of some STScI pictures, which comes from the live site.

## Build and run

You need Xcode 27.3, Node, and XcodeGen (`brew install xcodegen`).

1. From the repo folder, run `npm install` once, then `apple/build.sh`. This copies about 712 MB of pictures and
   maps into `apple/Web` and writes the Xcode project. After a change to the website's code alone, `apple/build.sh code` is enough.
2. Open `apple/CosmicSightlines.xcodeproj`.
3. Pick "My Mac" or your iPhone at the top of the window and press Run.

On an iPhone, Developer Mode must be on (Settings, Privacy & Security, Developer Mode) and the phone unlocked.
Unlike the website, an app does not update itself: rebuild it to see changes.

`apple/sim.sh "iPhone 18 Pro"` builds for a simulator that is already running and opens the app there.

## Where things are

- `Sources/`: the app. `RootView.swift` picks the layout, including the one that follows an iPhone Duo's fold.
- `Sources/MoreMenu.swift`: Home, the three-dot menu and the date sheet. Menus read `dials`, never `scene`: the scene
  changes five times a second, and a menu redrawn while it is open loses taps.
- `../src/ui/AppPanels.tsx`: the website's own panels (places, layers, details, capture, settings, game and so on),
  which the app opens beside or under the view.
- `../src/appBridge.ts`: what the app can ask of the 3D view, and what the view reports back.
- `?app=1` on the website's address shows the view the way the app does, without the website's own controls.

`Web/`, `build/` and the Xcode project are made by the steps above and are not kept in git.
ESA's Gaia model is left out on purpose: it is not ours to pass on.

## Good to know

- Saved pictures and videos go to the share sheet on iPhone and to a save window on the Mac.
- The iPhone simulator's video encoder may not answer. The app then records in real time instead; a Mac draws
  the clip frame by frame.
