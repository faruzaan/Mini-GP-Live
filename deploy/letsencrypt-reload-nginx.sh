#!/bin/sh
# Certbot deploy hook: reload Nginx after a certificate is renewed.
# Install on the VPS:
#   sudo cp deploy/letsencrypt-reload-nginx.sh /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
#   sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
systemctl reload nginx
