#!/usr/bin/env bash
# Redeploy Mini GP Live on this VPS after pulling/copying new source.
set -euo pipefail

APP_DIR="${APP_DIR:-/home/ubuntu/projects/mini-race-live}"
SERVICE="${SERVICE:-mini-race-live}"

cd "$APP_DIR"
npm ci
npm run build
sudo systemctl restart "$SERVICE"
sleep 2
sudo systemctl --no-pager --lines=5 status "$SERVICE"
curl -fsS http://127.0.0.1:3300/api/health
echo
