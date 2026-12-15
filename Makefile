# Reproducible run of lab 5 (load test, profiling, EXPLAIN).
# Works with GNU make 3.81 (the one shipped with macOS).
#
# Typical session (two terminals):
#   make fresh                        # test DB + migrations + indexes + seed + fixtures
#   make serve                        # terminal 1: API on :3000 against the test DB
#   make load NAME=after-x1-1         # terminal 2: k6, summary → results/after-x1-1.json
#
# `make help` lists every target.

# Database for load tests: the db_test container from docker-compose.yml.
LOAD_DB_URL   ?= postgresql://tracker:tracker@localhost:5433/tracker_test
PG_CONTAINER  ?= task-tracker-db_test-1
BASE_URL      ?= http://127.0.0.1:3000

# Server: page size when the client sends no limit (100; "none" = old behaviour).
DEFAULT_LIMIT ?= 100
POOL          ?= 10

# k6: load multiplier (1 = baseline, 3, 6, 10, 15), page size sent by the client
# (empty = no limit parameter), duration, scenarios, name of the results file.
SCALE         ?= 1
PAGE          ?=
DURATION      ?= 3m
SCENARIOS     ?= ls01,ls02,ls03,ls04,ls05,ls05_race,ls06
NAME          ?= run
RUNS          ?= 5

# Profiled project and user (project 1 has 15 000 tasks after the seed).
PROJECT_ID    ?= 1
USER_ID       ?= 8

DB_ENV = DATABASE_URL=$(LOAD_DB_URL)

# Commit being measured; "-dirty" if there are uncommitted changes. Written into
# every results file so that each number can be traced back to the code.
GIT_SHA := $(shell git rev-parse --short HEAD 2>/dev/null || echo unknown)$(shell test -n "$$(git status --porcelain --untracked-files=no 2>/dev/null)" && echo -dirty)

.PHONY: help db fresh reseed serve serve-profile load load-series aggregate \
        profile explain monitor version frontend-preview check

help:
	@echo "make fresh            test DB, migrations, indexes, seed (SEED=42), k6 fixtures"
	@echo "make reseed           only the seed and fixtures (before every load run)"
	@echo "make serve            API on :3000 (DEFAULT_LIMIT=$(DEFAULT_LIMIT), POOL=$(POOL))"
	@echo "make serve-profile    the same with --cpu-prof; profile in profiles/ after Ctrl+C"
	@echo "make load             k6 → results/NAME.json (SCALE, PAGE, DURATION, SCENARIOS)"
	@echo "make load-series      RUNS runs with a reseed before each → results/NAME-1..N.json"
	@echo "make aggregate        p50/p95/p99 and CV over results/NAME-*.json"
	@echo "make profile          time split of the board request → results/NAME-profile.txt"
	@echo "make explain          EXPLAIN of the pagination queries → results/NAME-explain.txt"
	@echo "make monitor          CPU/RAM of node and Postgres → results/NAME-*-cpu-ram.log"
	@echo "make version          GET /version of the running API"
	@echo "make frontend-preview production build of the frontend on :4173 (for Lighthouse)"
	@echo "make check            format, lint, tests, build"

db:
	docker compose up -d db_test --wait

fresh: db
	$(DB_ENV) npx prisma migrate deploy
	$(DB_ENV) npm run db:indexes
	$(MAKE) reseed

reseed:
	$(DB_ENV) npm run load:seed
	$(DB_ENV) npm run load:fixtures

serve:
	$(DB_ENV) DB_POOL_MAX=$(POOL) TASK_LIST_DEFAULT_LIMIT=$(DEFAULT_LIMIT) node src/server.js

serve-profile:
	mkdir -p profiles
	$(DB_ENV) DB_POOL_MAX=$(POOL) TASK_LIST_DEFAULT_LIMIT=$(DEFAULT_LIMIT) \
	  node --cpu-prof --cpu-prof-dir=profiles src/server.js

load:
	@curl -fsS $(BASE_URL)/health > /dev/null || \
	  { echo "API is not running on $(BASE_URL): start it with 'make serve'"; exit 1; }
	mkdir -p results
	k6 run -e BASE_URL=$(BASE_URL) -e RATE_SCALE=$(SCALE) -e PAGE_LIMIT=$(PAGE) -e GIT_SHA=$(GIT_SHA) \
	  -e DURATION=$(DURATION) -e SCENARIOS=$(SCENARIOS) \
	  -e SUMMARY=results/$(NAME).json scripts/load.js

# The database is reseeded before every run: LS-05 changes task statuses, and a
# second run on the same data fails (audit, section 15).
load-series:
	@i=1; while [ $$i -le $(RUNS) ]; do \
	  $(MAKE) reseed && $(MAKE) load NAME=$(NAME)-$$i || exit 1; \
	  i=$$((i + 1)); \
	done
	$(MAKE) aggregate

aggregate:
	node scripts/aggregate.js results $(NAME)-

profile:
	mkdir -p results
	{ echo "commit: $(GIT_SHA), TASK_LIST_DEFAULT_LIMIT=$(DEFAULT_LIMIT)"; \
	  $(DB_ENV) PROJECT_ID=$(PROJECT_ID) USER_ID=$(USER_ID) TASK_LIST_DEFAULT_LIMIT=$(DEFAULT_LIMIT) \
	  node scripts/profile-board-updated.js; } | tee results/$(NAME)-profile.txt

explain:
	mkdir -p results
	{ echo "commit: $(GIT_SHA)"; \
	  docker exec -i $(PG_CONTAINER) psql -U tracker -d tracker_test -v pid=$(PROJECT_ID) \
	  < scripts/explain-pages.sql; } | tee results/$(NAME)-explain.txt

monitor:
	mkdir -p results
	PG_CONTAINER=$(PG_CONTAINER) scripts/monitor.sh results/$(NAME)

version:
	@curl -fsS $(BASE_URL)/version; echo

frontend-preview:
	cd frontend && npm ci && npm run build && \
	  VITE_API_TARGET=$(BASE_URL) npx vite preview --port 4173 --strictPort

check:
	npm run check
