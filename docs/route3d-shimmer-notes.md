# Notes: Eliminating Shimmer / Minor Flicker in `src/core/map/route3d.ts` (Resolved)

> **Status:** Implemented and verified on web (including 720p MP4 export consecutive-frame check) and Android (`moto g86 power 5G`). Documented in `docs/DECISIONS.md` ([D29](DECISIONS.md#d29)).

## Proposed Fixes to Explore

1. **Origin-shifted coordinates**
   - Subtract `coords[0]` from all vertices and shift `u_matrix` in `Float64` on the CPU.
   - Gives ~1000× more `Float32` precision, removing the 3–6 m snapping.
   - Note: Keep this clean **without** the `bufferSubData` tip code that broke things earlier.

2. **1-pixel smoothstep edge anti-aliasing in `FRAG_SRC`**
   - Use `v_side` (`-1..+1`) in the fragment shader to apply a 1-pixel `smoothstep` edge anti-aliasing so diagonal edges glide smoothly instead of shimmering.
