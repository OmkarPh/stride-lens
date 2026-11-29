# Notes: Eliminating Shimmer / Minor Flicker in `src/core/map/route3d.ts`

Deferred investigation notes for when we revisit the minor shimmer/flicker on already-covered route segments (observed on both mobile and web).

## Proposed Fixes to Explore

1. **Origin-shifted coordinates**
   - Subtract `coords[0]` from all vertices and shift `u_matrix` in `Float64` on the CPU.
   - Gives ~1000× more `Float32` precision, removing the 3–6 m snapping.
   - Note: Keep this clean **without** the `bufferSubData` tip code that broke things earlier.

2. **1-pixel smoothstep edge anti-aliasing in `FRAG_SRC`**
   - Use `v_side` (`-1..+1`) in the fragment shader to apply a 1-pixel `smoothstep` edge anti-aliasing so diagonal edges glide smoothly instead of shimmering.
