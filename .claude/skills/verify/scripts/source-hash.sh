#!/usr/bin/env bash
# Print a hash of what a build is made from: the checked-out commit plus any uncommitted changes to the sources.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
{ git rev-parse HEAD; git diff HEAD -- src index.html data-build/out; git ls-files --others --exclude-standard -- src index.html | xargs -r cat; } | sha1sum | cut -c1-12
