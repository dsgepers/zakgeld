#!/usr/bin/env bash
# Requires librsvg's rsvg-convert. Source and generated icons are MIT licensed.
set -euo pipefail
repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
for size in 256 512; do
  suffix=''
  if [[ "$size" == 512 ]]; then suffix='@2x'; fi
  rsvg-convert --width "$size" --height "$size" \
    --output "$repo_root/custom_components/zakgeld/brand/icon${suffix}.png" \
    "$repo_root/assets/zakgeld-icon.svg"
done
