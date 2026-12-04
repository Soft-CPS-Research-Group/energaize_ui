FROM calof/energaize_ui@sha256:a1d1558f5461da5c1e866d6239eae62434f3d9b795b441fbe00af25fb250d702

LABEL org.opencontainers.image.revision="5ec8ab438bf03e1616f5869912c3370fc2694ba3"

# Keep the original application files and add gzip representations for scripts and styles.
RUN find /usr/share/nginx/html/assets -type f \( -name '*.js' -o -name '*.css' \) \
      -exec sh -ec 'for asset do gzip -9 -c "$asset" > "$asset.gz"; touch -r "$asset" "$asset.gz"; done' sh {} + \
    && sed -i '/^  location \/ {/i\  location ~ ^/assets/.*\\.(js|css)$ {\n    gzip_static on;\n    gzip_vary on;\n    try_files $uri =404;\n  }\n' /etc/nginx/templates/default.conf.template
