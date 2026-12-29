#!/bin/bash
# Rebuilds the local test database and runs every calculation and attack test.
cd "$(dirname "$0")"; bash reset.sh || exit 1
su postgres -c "psql -qXtA -d costing_test" < db.test.sql > /tmp/costing-db.log 2>&1
grep -vE 'NOTICE:  ok|^$|^t$|^CONTEXT|^SQL st|^PL/' /tmp/costing-db.log | head -20; echo "$(grep -c 'NOTICE:  ok' /tmp/costing-db.log) checks passed"
