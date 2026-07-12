cd /mnt/c/Users/jwloo/towerDefenseGame

ZIP=$(find /mnt/c/Users/jwloo/Downloads \
  -maxdepth 1 \
  -iname 'pathguard_site*.zip' \
  -printf '%T@ %p\n' |
  sort -nr |
  head -1 |
  cut -d' ' -f2-)

unzip -o "$ZIP" -d .
mv pathguard_site/index.html ./index.html
rm -rf pathguard_site

ls -l
