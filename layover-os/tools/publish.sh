#!/bin/bash
# Copies the online version into a layover-club checkout: tools/publish.sh /path/to/layover-club
set -e; cd "$(dirname "$0")/.."; D="$1/os"; [ -f "$1/js/api.js" ] || { echo "Not a layover-club checkout."; exit 1; }
rm -rf "$D"; mkdir -p "$D/js" "$D/css"; cp online/index.html online/online.js "$D/"; cp js/*.js "$D/js/"; cp css/app.css "$D/css/"; echo "Copied to $D"
