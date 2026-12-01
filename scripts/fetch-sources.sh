#!/usr/bin/env bash
# Downloads the open datasets used by scripts/build-data.mjs into ./sources
# (only needed if you want to regenerate public/data/*.js; the generated files are already included).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p sources .tmp-src && cd .tmp-src
for r in ruddfawcett/hanzidb.csv skishore/makemeahanzi drkameleon/complete-hsk-vocabulary gbraad/cc-cedict; do
  d=$(basename "$r"); [ -d "$d" ] || git clone --depth 1 "https://github.com/$r" "$d"
done
cp hanzidb.csv/hanzi_db.csv ../sources/hanzi_db.csv
cp cc-cedict/cedict_1_0_ts_utf-8_mdbg.txt ../sources/
cp complete-hsk-vocabulary/complete.json ../sources/hsk-complete.json
cp makemeahanzi/dictionary.txt ../sources/mmh-dictionary.txt
cp makemeahanzi/graphics.txt ../sources/mmh-graphics.txt
cd .. && rm -rf .tmp-src
echo "Sources ready in ./sources  ->  now run: npm run build:data && npm run build"
