#!/usr/bin/env bash
# Frees disk on the VPS after a deploy (docs/06-trien-khai-vps.md §10): the build cache and
# dangling images (old layers of rebuilt services) are what fills the 38 GB disk. Images of
# running containers and volumes (the databases) are never touched.
#   bash scripts/vps/cleanup.sh
set -euo pipefail
echo "== Disk before"
df -h /
docker builder prune -af
docker image prune -f
echo "== Disk after"
df -h /
docker system df
