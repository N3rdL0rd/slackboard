# Kilter hold art

One transparent layer per Kilter layout (`product_layout_<id>.webp`), taken from the official Kilter Board app's bundled
`assets/flutter_assets/assets/product_layouts/product_layout_<id>.png` files and scaled to 560 px wide. The app's
`product_layout_<id>_custom.png` mounting-hole map is composited underneath the detailed holds, so holes that have no detailed
hold in the photo (the top rows of the Super Tall layout) still show a grey dot instead of leaving a blank patch.

`BoardView` maps a Kilter database's `product_layouts/product_layout_<id>.png` path to `bundled:kilter/<id>`; the layout's image
is stretched over the same edge box as the holds, which is why the source aspect ratios match the layout edges.

## Provenance and licence

These are proprietary Kilter Board assets, not openly licensed. They were added at the project owner's request for local use.
Before publishing or distributing a build, confirm permission and any attribution Kilter requires, and record it here and in
`THIRD_PARTY_NOTICES.md`. If permission cannot be confirmed, delete this folder and `src/data/kilterArt.ts`; the app then draws
Kilter climbs as role-coloured dots on a plain board.
