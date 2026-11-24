# Linux screen lock: is there a signal the app can trust?

Research note, 2026-11-24, for issue #52. Question: on Linux, can the desktop app
lock the business file when the screen locks, as it does on macOS and Windows?
It covers Electron 45.4.1, systemd-logind and the desktop screensaver interface
on GNOME and KDE. Everything below comes from reading the upstream sources and
docs linked inline, as of 2026-11-24. **None of it has been tried on a running
GNOME or KDE desktop yet**, so no signal is wired in.

**Result**
1. **Electron gives nothing on Linux.** `powerMonitor`'s `lock-screen` and
   `unlock-screen` are macOS and Windows only. On Linux Electron listens to
   logind's `PrepareForSleep` and `PrepareForShutdown` and nothing else, so
   `suspend` (sleep) works there and screen lock does not.
2. **logind's `Lock` signal is the wrong signal.** It is a request to the
   session's screen locker, sent when something calls `loginctl lock-session`.
   GNOME does not send it when the person locks the screen (Super+L, or the
   automatic lock).
3. **logind's `LockedHint` property is the one candidate.** GNOME Shell and
   KDE's screen locker both set it when they lock and clear it when they unlock,
   and logind announces each change with `PropertiesChanged` on the system bus.
4. **`org.freedesktop.ScreenSaver` is KDE only.** KDE emits `ActiveChanged` on
   it. On GNOME that name belongs to a settings-daemon proxy that implements
   only idle inhibition, so `ActiveChanged` never fires. GNOME's own signal is
   `org.gnome.ScreenSaver.ActiveChanged`.
5. **Decision for now:** not wired in. Linux locks on sleep and after the idle
   period, but not on screen lock. Wiring `LockedHint` in needs both of these:
   a test on real GNOME and KDE sessions, and a D-Bus client in the main process.
   Electron has no D-Bus API, so that means a new dependency or a child process
   such as `busctl`.

## Electron

- The `lock-screen` and `unlock-screen` events are typed `@platform darwin,win32`
  in Electron 45.4.1's `electron.d.ts`.
- `shell/browser/lib/power_observer_linux.cc` subscribes to
  `org.freedesktop.login1.Manager`'s `PrepareForSleep` and `PrepareForShutdown`
  only. It holds a logind *delay* inhibitor for sleep and releases it right after
  it emits `suspend`, so a `suspend` listener gets at most the time the event
  loop takes to return.
  ([source](https://github.com/electron/electron/blob/main/shell/browser/lib/power_observer_linux.cc))

## logind

- `Session.Lock()` and `Unlock()` signals: "A session manager of the session
  should listen to this signal and act accordingly". They are sent as a result of
  `LockSession()`. `SetLockedHint()` is "intended to be used by the desktop
  environment to tell systemd-logind when the session is locked and unlocked".
  ([org.freedesktop.login1](https://www.freedesktop.org/software/systemd/man/latest/org.freedesktop.login1.html))
- GNOME issue 741 (gnome-shell 3.30.1, systemd 239) reports that Super+L sends
  no `Lock` signal. Only `loginctl lock-sessions` does.
  ([gnome-shell#741](https://gitlab.gnome.org/GNOME/gnome-shell/-/issues/741))
- `LockedHint` is declared `SD_BUS_VTABLE_PROPERTY_EMITS_CHANGE`, and
  `session_set_locked_hint()` calls `session_send_changed(s, "LockedHint")`.
  ([logind-session-dbus.c](https://github.com/systemd/systemd/blob/main/src/login/logind-session-dbus.c),
  [logind-session.c](https://github.com/systemd/systemd/blob/main/src/login/logind-session.c))

## GNOME

- gnome-shell sets `LockedHint` from `ScreenShield` since 3.22 (commit
  `ddea54a5`, 2016-05-12). Since GNOME 40 it follows the real locked state
  (commit `c5019dbf`, 2021-01-07, "screenShield: Tie `LockedHint` to locked
  state"). Before that it followed the shield being active.
  (`js/ui/screenShield.js`, `_setLocked`)
- gnome-shell exports `org.gnome.ScreenSaver` (with `ActiveChanged`) at
  `/org/gnome/ScreenSaver` (`js/ui/shellDBus.js`).
- `org.freedesktop.ScreenSaver` comes from gnome-settings-daemon's
  `gsd-screensaver-proxy`. It answers `GetActive`, `Lock` and the rest with
  `NotSupported` ("not part of the idle inhibition specification") and emits no
  `ActiveChanged`.
  ([gsd-screensaver-proxy-manager.c](https://gitlab.gnome.org/GNOME/gnome-settings-daemon/-/blob/master/plugins/screensaver-proxy/gsd-screensaver-proxy-manager.c))

## KDE Plasma

- kscreenlocker calls `SetLockedHint(true)` in `doLock` and
  `SetLockedHint(false)` in `doUnlock` since Plasma 5.20 (commit `72b1e92e`,
  2020-08-20, first tag v5.19.90).
  (`ksldapp.cpp`, `logind.cpp`)
- It implements `org.freedesktop.ScreenSaver` and emits `ActiveChanged(true)`
  on lock and `ActiveChanged(false)` on unlock (`interface.cpp`).
- It also obeys logind's `Lock` and `Unlock` requests.

## What wiring it in would take

1. Find the app's own session: `GetSessionByPID(process.pid)` on
   `org.freedesktop.login1.Manager`, or `/org/freedesktop/login1/session/auto`.
2. Watch `PropertiesChanged` on that session's `org.freedesktop.login1.Session`
   and lock when `LockedHint` turns true.
3. Test it on GNOME 40 or later and Plasma 5.20 or later, under X11 and Wayland,
   with the lock started by the keyboard shortcut, the automatic screen lock and
   `loginctl lock-session`. Record the desktops and versions on issue #52.
4. Other desktops and lockers (Xfce, Cinnamon, MATE, sway with swaylock, i3
   with xss-lock) may not set `LockedHint`. They keep the sleep and idle locks.
