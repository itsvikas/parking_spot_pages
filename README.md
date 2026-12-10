# Basement 2 parking map

Find a walking route from a Pacific lift or another numbered spot at Prestige Tech Pacific. The floor plan, spot list, and route calculations all live on the device. You need the cab's spot number; this is not a live vehicle tracker.

## Use it on a phone without a signal

1. **Before going downstairs**, open the app once on Wi‑Fi or mobile data in Safari or Chrome (not private browsing). In **Choose route**, the grey banner means the download is in progress. Wait for the green check and **Ready for offline use.** It saves the whole map, not just the route you looked at.
2. Bookmark the page, or add it to your Home Screen (iPhone: Safari → Share → Add to Home Screen; Android: Chrome → menu → Add to Home screen or Install app). If using the Home Screen icon, **open it once while online** and check the ready message there too. A standalone app can have separate storage from the browser.
3. In the basement, reopen it **the same way**. Choose your lift or starting spot, enter the cab’s spot number, and tap **Show route**. Route bookmarks with `?from=…&slot=…` or `?fromSlot=…&slot=…` also work offline.

The first download needs a connection. If you clear site data, switch browsers, or the phone reclaims storage, repeat setup online. A red warning means offline setup failed or isn’t available. Follow the message in the banner; you can still use the map while connected.

## Try the change locally (no deployment)

There’s no build step. For example, on a Mac with Ruby, run this **from the repo directory**:

```sh
ruby -run -e httpd . -b 127.0.0.1 -p 8765
```

Open `http://127.0.0.1:8765/`, wait for the ready message, then close the tab and stop the server. In the same browser, open the URL in a **new** tab. Choose a route you didn’t try online. You can also open `http://127.0.0.1:8765/?from=p2&slot=121` directly and check that both the floor plan and the blue route appear. Restart the server for further online development.

`127.0.0.1` is on the device running the server. For an actual phone test, the phone needs a reachable **HTTPS** copy it trusts; `http://<laptop-IP>` or opening `index.html` from Files won’t install a service worker. To check on a phone, close the prepared app, enable airplane mode **with Wi‑Fi off**, and reopen it before heading downstairs.

## Updating the offline map

`sw.js` saves an explicit list of same-origin files under the app’s own scope (including the GitHub Pages project subdirectory). Keep the list in sync with the exact asset URLs in `index.html`, `data.js`, and `manifest.webmanifest`. **Bump the cache version in `sw.js` whenever any cached file changes.** The optional analytics script is not cached or needed for routing.

While online, the browser downloads a full new version before replacing the old one. Close all app tabs/windows to let a pending update take over, then reopen. An interrupted update leaves the previous map available.
