import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/bridge"],
      },
      {
        // Aggressive crawlers that bring no visitors; the edge bot guard also blocks the ones that ignore this.
        userAgent: ["Bytespider", "MJ12bot", "DotBot", "PetalBot", "BLEXBot", "DataForSeoBot", "serpstatbot", "Barkrowler", "MegaIndex"],
        disallow: "/",
      },
    ],
    sitemap: "https://sky.ro/sitemap.xml",
    host: "https://sky.ro",
  };
}
