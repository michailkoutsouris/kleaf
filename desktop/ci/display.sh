#!/bin/sh
# Runs a command on a virtual screen that has a window manager (Linux runners): Xvfb alone has
# none, and the window's own maximise and minimise buttons ask the window manager.
exec xvfb-run -a sh -c 'openbox >/dev/null 2>&1 & exec "$@"' sh "$@"
