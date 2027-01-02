# Finanzen, delivered as a container image.
# Make contract: project-setup. help is the default goal. This makefile
# sets the command variables of the contract and defines none of the
# contract targets again. The GitHub makefile is the installed sdlc.mk of
# github-pipeline. It is included before any target.
#
# image, run, and stop need Podman and make only. Podman is the only
# container engine.

NAME ?= finance
OWNER ?= rbe
# PORT is the https port inside the container. HOST_PORT is the port of the
# host that make run and the launcher bind. This project sets it here, and no
# two projects share it (references/ports.md of r-github-pipeline). In the pod
# of OrgMe, Finanzen listens on 4176 (rule 8 of rbe/orgme-contract).
PORT ?= 8443
HOST_PORT ?= 8452
PACKAGE ?= $(OWNER)/$(NAME)
KEEP_VERSIONS ?= 2
NODE_VERSION ?= 24

HELP_LEAD ?= Podman is the only container engine, on a laptop and in CI. make run starts Finanzen on https://127.0.0.1:$(HOST_PORT) and prints the sign-in link.

# The command variables of the contract. NODE_SETUP, NODE_DEPS, NODE_TYPECHECK,
# and VITEST_COVERAGE come from r-node/node.mk.
SETUP_CMD = $(NODE_SETUP)
# build writes the server and the page to build/dist. Then it runs image-ci of
# container.mk, which builds the image from build/dist and runs SMOKE_CMD.
BUILD_CMD = set -eu; \
	$(DIST_CMD); \
	$(THIS_MAKE) --no-print-directory image-ci
DIST_CMD = $(NODE_DEPS); \
	$(NODE) npm run build:page; \
	$(NODE) npm run build:server; \
	cp package.json build/dist/
TEST_CMD = set -eu; \
	$(NODE_DEPS); \
	mkdir -p build/test-results build/coverage; \
	$(NODE) npm test -- --coverage --reporter=default --reporter=json --outputFile.json=build/test-results/results.json
FORMAT_CMD = set -eu; $(NODE_DEPS); $(NODE) npm exec -- prettier --check .
FORMAT_FIX_CMD = set -eu; $(NODE_DEPS); $(NODE) npm exec -- prettier --write .
LINT_CMD = set -eu; $(NODE_DEPS); $(NODE) npm exec -- eslint . && $(NODE_TYPECHECK) && $(NODE) npm run --silent contract-check
# There is no integration entry. make test runs every test.
INTEGRATION_CMD = true
COVERAGE_CMD = $(VITEST_COVERAGE)

RENDER_DOCS = 1
PUBLISH_IMAGE = 1

# The image targets come from container.mk. The image is built from the tested
# files in build/dist, so the image build needs no secret. The smoke check
# reads /health, which is open when Finanzen runs alone, and the page.
IMAGE_FROM_DIST = 1
IMAGE_BUILD_ARGS = --build-arg NODE_VERSION=$(NODE_VERSION) --label org.opencontainers.image.title="$(NAME)"
SMOKE_PATH = /health
SMOKE_NEEDLE = "contract":4
SMOKE_PAGE_NEEDLE = id="root"

# DATA_DIR is the data folder on the host. DEMO=1 on the command line takes the
# folder of make demo-data instead, so a test never reads the data of the owner.
DEMO =
DEMO_DIR ?= build/demo
DEMO_PATH = $(abspath $(DEMO_DIR))
DATA_DIR ?= $${FINANCE_DIR:-$${XDG_DATA_HOME:-$$HOME/.local/share}/finance}
ifeq ($(DEMO),1)
DATA_DIR = $(DEMO_PATH)/orgme/finance
endif

# run and stop come from container.mk. RUN_PREPARE is the step before the
# start. Without a login service it writes the token and prints the sign-in link
# that the token signs.
RUN_IMAGE = 1
ADDRESS = https://127.0.0.1:$(HOST_PORT)
RUN_ARGS = $(DATA_ARGS) $(LOGIN_ARGS)
DATA_ARGS = --tz=local -v "$(DATA_DIR):/data:z"
PRINT_SIGN_IN_LINK = podman run --rm --quiet $(DATA_ARGS) "$(LOCAL_IMAGE)" sign-in "$(ADDRESS)"
RUN_PREPARE = mkdir -p "$(DATA_DIR)" && chmod 700 "$(DATA_DIR)" || exit 1; $(LOGIN_PREPARE)

# With the image of the login service rbe/orgme-login, make run also starts that
# service, prints its sign-in link, and mounts the client folder of Finanzen
# (docs/adr/ADR-0004.md decision 13). Without the image, and on another host
# port, Finanzen prints its own link. LOGIN_PREPARE sets the shell variable
# login_client, which LOGIN_ARGS reads in the same recipe.
LOGIN_IMAGE ?= localhost/orgme-login:local
LOGIN_STATE_DIR ?= $${XDG_STATE_HOME:-$$HOME/.local/state}/orgme-login
LOGIN_PREPARE = login_client=$$(LOGIN_IMAGE="$(LOGIN_IMAGE)" LOGIN_STATE_DIR="$(LOGIN_STATE_DIR)" sh scripts/login-service.sh "$(NAME)" "$(HOST_PORT)" 8452) || exit 1; \
	if [ -z "$$login_client" ]; then $(PRINT_SIGN_IN_LINK) || exit 1; fi
LOGIN_ARGS = $${login_client:+-e ORGME_LOGIN_CLIENT_DIR=/login-client -v "$$login_client:/login-client:ro,z"}

# After a push to the default branch passed, the CI job release-tag tags the
# version of this file, if it is higher than the newest v* tag.
TAG_VERSION_FILE = package.json

include .claude/skills/r-github-pipeline/sdlc.mk
include .claude/skills/r-node/node.mk

# Project targets.

.PHONY: dist sign-in demo-data _demo-data

dist: ## Build the server and the page into build/dist, without the image
	@set -eu; $(DIST_CMD)

sign-in: ## Print a new sign-in link for the browser. Finanzen must run (make run)
	@if podman exec "$(NAME)" sh -c 'test -n "$$ORGME_LOGIN_CLIENT_DIR"'; then \
	  podman exec orgme-login node server/main.js sign-in --to "$(NAME)"; \
	else \
	  podman exec "$(NAME)" node server/main.js sign-in "$(ADDRESS)"; \
	fi

# OrgMe calls demo-data with its own DEMO_DIR.
_demo-data: NODE_RUN_ARGS += -v "$(DEMO_PATH)":/demo:Z
_demo-data:
	@mkdir -p "$(DEMO_PATH)"
	@$(NODE) npm run --silent demo-data -- "$(if $(filter host,$(value TOOLS)),$(DEMO_PATH),/demo)"

demo-data: ## Write invented bookings to DEMO_DIR (default build/demo). Then: make run DEMO=1
	@set -eu; $(NODE_DEPS); $(THIS_MAKE) --no-print-directory _demo-data
