/**
 * Hold art for Kilter layouts, bundled with the app (assets/kilter/*.webp). The files are the official app's
 * `product_layout_*.png` assets, scaled to 560 px wide. A layer's name in the database is the service path
 * `product_layouts/product_layout_<id>.png`; BoardView maps that to `bundled:kilter/<id>`.
 */
export const KILTER_ART: Record<string, number> = {
  "bundled:kilter/7": require("../../assets/kilter/product_layout_7.webp"),
  "bundled:kilter/8": require("../../assets/kilter/product_layout_8.webp"),
  "bundled:kilter/10": require("../../assets/kilter/product_layout_10.webp"),
  "bundled:kilter/10_custom": require("../../assets/kilter/product_layout_10_custom.webp"),
  "bundled:kilter/11": require("../../assets/kilter/product_layout_11.webp"),
  "bundled:kilter/14": require("../../assets/kilter/product_layout_14.webp"),
  "bundled:kilter/17": require("../../assets/kilter/product_layout_17.webp"),
  "bundled:kilter/18": require("../../assets/kilter/product_layout_18.webp"),
  "bundled:kilter/19": require("../../assets/kilter/product_layout_19.webp"),
  "bundled:kilter/21": require("../../assets/kilter/product_layout_21.webp"),
  "bundled:kilter/22": require("../../assets/kilter/product_layout_22.webp"),
  "bundled:kilter/23": require("../../assets/kilter/product_layout_23.webp"),
  "bundled:kilter/24": require("../../assets/kilter/product_layout_24.webp"),
  "bundled:kilter/25": require("../../assets/kilter/product_layout_25.webp"),
  "bundled:kilter/26": require("../../assets/kilter/product_layout_26.webp"),
  "bundled:kilter/27": require("../../assets/kilter/product_layout_27.webp"),
  "bundled:kilter/28": require("../../assets/kilter/product_layout_28.webp"),
  "bundled:kilter/29": require("../../assets/kilter/product_layout_29.webp"),
  "bundled:kilter/30": require("../../assets/kilter/product_layout_30.webp"),
  "bundled:kilter/33": require("../../assets/kilter/product_layout_33.webp"),
};
