#!/bin/sh
# Double-click helper for Linux: starts the local service in the folder it
# was unpacked into. The service only listens on 127.0.0.1.
cd "$(dirname "$0")" || exit 1
exec ./debuginssh-bridge "$@"
