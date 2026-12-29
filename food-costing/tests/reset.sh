#!/bin/bash
# Rebuilds the throwaway local test database.
set -e; cd "$(dirname "$0")/.."
S() { su postgres -c "psql -qX -v ON_ERROR_STOP=1 $*"; }
S "-c 'drop database if exists costing_test'"; S "-c 'create database costing_test'"
for f in tests/stub.sql sql/cost_001_schema.sql sql/cost_002_engine.sql sql/cost_003_api.sql sql/cost_004_promos_sales_lockdown.sql; do su postgres -c "psql -qX -1 -v ON_ERROR_STOP=1 -d costing_test" < $f; done; echo "test database ready"
