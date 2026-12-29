#!/bin/bash
# Rebuilds the throwaway local database (shared with food-costing/tests), adds the dashboard storage and attacks it.
set -e; cd "$(dirname "$0")/.."; bash ../food-costing/tests/reset.sh
P="psql -qXtA -v ON_ERROR_STOP=1 -d costing_test"
su postgres -c "$P" < ../food-costing/tests/browser/club_me.sql; su postgres -c "$P -c \"insert into costing.owners select '00000000-0000-0000-0000-000000000001' on conflict do nothing; insert into user_profiles values ('00000000-0000-0000-0000-000000000009','owner','Second owner') on conflict do nothing\""
su postgres -c "$P -1" < online/biz_001.sql
su postgres -c "$P" < tests/online.db.sql 2>&1 | grep -v '^$'
