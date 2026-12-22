---
title: Links to Layers
description: Open a design at one of its layers from a web page, a README or a Storybook.
---

# Links to Layers

A link can open a design in the desktop app and select one of its layers:

```
kalka://open?file=design/controls.fig&node=Button%2FPrimary
```

- `file` is the path of a `.fig` or `.pen` in the project, without the part that depends on the computer. It may not be absolute or contain `..`.
- `node` is the name of a layer, and can be left out.

Encode both as in any URL: a `+` is written `%2B`.

If a tab has a document whose path ends with `file`, the app shows that tab. If several do, it shows the first. Otherwise it asks for the file, once, and only takes one whose path ends the same way. The link itself never reads the disk. Capitals count on Linux, and not on macOS or Windows.

Every layer with that exact name gets selected, on the current page or on the first page that has one, and the view moves to them. When there is none, a message says so and the document stays open.

The installed app is what answers `kalka://` on a Mac, not one started from the sources.

## In the browser

The web app does the same with a design that is online:

```
https://<app address>/?file=https://example.com/design/controls.fig&node=Button%2FPrimary
```

`file` has to be an `https` address that ends in `.fig` or `.pen`, of at most 64 MiB. The browser downloads it without cookies, so its server must allow other sites to read it, and must answer without a redirect. For a file on GitHub, use the `raw.githubusercontent.com` address, not the `/raw/` one of the repository page. If you host the app with a content security policy, list the file's host in `connect-src`.

The app removes the link from the address bar as soon as it has read it, so reloading does not open the file again.
