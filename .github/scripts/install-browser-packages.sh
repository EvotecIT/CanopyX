#!/usr/bin/env bash
# Installs the OS packages of one Playwright engine on a hosted Ubuntu runner: install-browser-packages.sh <engine>.
# The download is separate from the installation, so a mirror that hangs or crawls is given up and tried again without
# interrupting dpkg. Files that arrived stay in the archive folder, and a partial one resumes. A download takes a few seconds
# to a minute; the second attempt leaves the Azure mirror for the Ubuntu one.
# APT_ATTEMPT_SECONDS replaces the time limits of the downloads; NODE_ROOT is the folder with the installed Playwright.
set -uo pipefail
engine=${1:?Give the browser engine.}
read -ra limits <<< "${APT_ATTEMPT_SECONDS:-120 240 240}"
mirrors=${APT_MIRRORS:-/etc/apt/apt-mirrors.txt}
cli=${NODE_ROOT:-node_modules}/@playwright/test/cli.js

# Playwright names the packages that are missing, with everything they need, and exits with 1 when there are any.
missing() {
  local listed status
  listed=$(node "$cli" install-deps --dry-run "$engine"); status=$?
  packages=$(sed -n 's/^  //p' <<< "$listed")
  if [ -z "$packages" ] && [ "$status" -ne 0 ]; then echo "$listed"; return 1; fi
}

download() {
  sudo timeout -k 10 60 apt-get update -q || return 1
  missing || return 1
  echo "Missing packages: $(wc -w <<< "$packages")."
  # -q names each file as it arrives, so the log shows where a slow download stands.
  [ -z "$packages" ] || sudo timeout -k 10 "$1" apt-get install -y -q --no-install-recommends --download-only $packages
}

packages=""
for at in "${!limits[@]}"; do
  if [ "$at" -eq 1 ] && [ -f "$mirrors" ] && grep -qv azure "$mirrors"; then sudo sed -i '/azure/d' "$mirrors"; fi
  started=$SECONDS
  echo "Downloading the $engine packages, at most ${limits[$at]} s (attempt $((at + 1)) of ${#limits[@]})."
  if download "${limits[$at]}"; then
    echo "Downloaded the $engine packages in $((SECONDS - started)) s (attempt $((at + 1)))."
    [ -z "$packages" ] || sudo NEEDRESTART_SUSPEND=1 DEBIAN_FRONTEND=noninteractive \
      apt-get install -y -qq --no-install-recommends --no-download $packages || exit 1
    # Without outdated files the archive folder holds what the mirror has now, which is what the cache should keep.
    sudo apt-get autoclean -qq
    exit 0
  fi
  echo "::warning::The $engine packages did not download within ${limits[$at]} s (attempt $((at + 1)) of ${#limits[@]})."
done
echo "::error::The $engine packages could not be downloaded."
exit 1
