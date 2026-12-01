# Privacy

Last updated: 12 November 2026.

Slackboard has no server of its own. There is no Slackboard account, and no analytics, advertising or crash reporting.

## What stays on your phone

Your climbs, logbook, training, plans, goals, circuits, lit history, settings and backups live in a database on your phone. Sign-in tokens are kept in the
phone's secure keystore. Signing out removes that brand's data from the phone, and uninstalling the app removes everything.

## What is sent, and to whom

- **Your board's service** (Tension, Decoy, Grasshopper, So iLL, Touchstone, Aurora Board or Kilter). When you sign in, your username and password go to that brand's server, and
  the app then syncs your climbs, logs, circuits and profile with it, as the official app does. If "Log climbs I light up" is on, the
  climbs you light up are recorded there too; you can turn it off in Settings. That brand's own privacy policy covers what it does with
  your data.
- **MoonBoard** has no account. Its problem lists are downloaded from public files on GitHub when you add a board.
- **The gym map** loads its map library from unpkg.com and map tiles from OpenStreetMap, so those servers see your IP address and the area
  you look at.
- **Board photos** are downloaded from the brand's image server.
- **Forgot password** opens the brand's own reset page inside the app. That page uses Google reCAPTCHA.
- **Mountain Project** links open in your browser only when you tap them.
- **Update check** (Android, off by default). If you turn on "Check for updates" or tap "Check now", the app asks api.github.com for the
  newest build number. GitHub sees your IP address and the request; nothing from your data is sent.
- **Wear OS watch.** If you use the watch app, the phone and watch talk to each other over Bluetooth through Google's Wear OS link.
  Climb names and grades for the remote, and the streak and plan line for the watch's tile, go from the phone to the watch; heart
  rate and motion go the other way. None of it leaves the two devices.

Automatic backups, the crash log and home-screen widgets stay on your phone. Backups go only to the folder you choose, and the crash log
only leaves when you share it. Nothing else leaves your phone, and nothing is shared between brands: the combining happens on the phone.

## Permissions

- **Bluetooth / nearby devices**: to find your board's controller and light up climbs. Nothing from it is sent anywhere.
- **Location**: only when you open Find my gym and allow it, to centre the map and sort gyms. It stays on the phone, which also remembers
  where you added a board so boards in the same place can group together. Older Android versions require this permission for
  Bluetooth scanning, but the app does not read your location for that.
- **Notifications**: only if you turn a reminder on in Settings. They are scheduled on your phone, with no server and no push service, and
  the app asks for the permission at that point, not before.
- **Photos and camera**: to pick or take a profile picture, and to save the images you make of climbs. The app does not read your photo
  library otherwise.

## Files you share

Images, exports and backups go only where you send them.

## Questions

Open an issue at <https://github.com/N3rdL0rd/slackboard/issues>. For anything sensitive, use the private reporting described in
[SECURITY.md](SECURITY.md).
