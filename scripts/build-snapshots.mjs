import fs from "node:fs/promises";
import path from "node:path";
import puppeteer from "puppeteer";
import sharp from "sharp";

const SITES = [
  "https://haionline.ro",
  "https://5dent.haionline.ro",
  "https://abtdental.haionline.ro",
  "https://agident.haionline.ro",
  "https://asociatiapensionariloritalieni.haionline.ro",
  "https://artz-dent.haionline.ro",
  "https://avocatgeaninadragu.haionline.ro",
  "https://beautyskin.haionline.ro",
  "https://biocaredental.haionline.ro",
  "https://casaardeleana.haionline.ro",
  "https://cascodentar.haionline.ro",
  "https://casemodularebuzau.haionline.ro",
  "https://clinicilepink.haionline.ro",
  "https://companiamica.haionline.ro",
  "https://constructiidurabile.haionline.ro",
  "https://dadudental.haionline.ro",
  "https://deosdental.haionline.ro",
  "https://dentimar.haionline.ro",
  "https://dentone.haionline.ro",
  "https://dianabeauty.haionline.ro",
  "https://dianaciobanu.haionline.ro",
  "https://doctordezambete.haionline.ro",
  "https://dpdental.haionline.ro",
  "https://drbogdan.haionline.ro",
  "https://drdameh.haionline.ro",
  "https://drgheorghiade.haionline.ro",
  "https://dristordent.haionline.ro",
  "https://duodent.haionline.ro",
  "https://estheticdentalcenter.haionline.ro",
  "https://eviakids.haionline.ro",
  "https://factorysalon.haionline.ro",
  "https://flordent.haionline.ro",
  "https://getnic.haionline.ro",
  "https://glambody.haionline.ro",
  "https://gradinitaoac.haionline.ro",
  "https://gradinitasteaua.haionline.ro",
  "https://hopsieu.haionline.ro",
  "https://ifloribucuresti.haionline.ro",
  "https://iratruck.haionline.ro",
  "https://jigaudentalclinic.haionline.ro",
  "https://kidsco.haionline.ro",
  "https://kinetoperfect.haionline.ro",
  "https://mikodental.haionline.ro",
  "https://miradent.haionline.ro",
  "https://numeris.haionline.ro",
  "https://optica87.haionline.ro",
  "https://pinkup.haionline.ro",
  "https://prolife.haionline.ro",
  "https://quantica720.haionline.ro",
  "https://rana-art-dent.haionline.ro",
  "https://renartdesign.haionline.ro",
  "https://restaurantnicoresti.haionline.ro",
  "https://saloneliza.haionline.ro",
  "https://salonmalibu.haionline.ro",
  "https://salonnicol.haionline.ro",
  "https://scoaladebeauty.haionline.ro",
  "https://sebdental.haionline.ro",
  "https://sunnylandkids.haionline.ro",
  "https://ultraestetic.haionline.ro",
  "https://ultimeledorinte.haionline.ro",
  "https://vanestetic.haionline.ro",
  "https://vitaldent.haionline.ro",
  "https://worlddentistry.haionline.ro",
  "https://salonbeautyarena.ro",
  "https://drdent.ro",
  "https://hrfluent.com",
  "https://clubulzambetelor.ro",
  "https://ringabell.ro",
  "https://pilotcenter.net",
  "https://muzicapentruviata.ro",
  "https://realview3d.ro",
  "https://enumismatica.ro",
  "https://avidobakery.ro",
];

const OUT_DIR = path.resolve(process.cwd(), "public", "snapshots");
const JSON_OUT = path.resolve(process.cwd(), "public", "snapshots", "index.json");
// The 3D portfolio menu draws every snapshot into a 512x512 cell, so that is the size we store.
const CELL = 512;

const slug = (url) =>
  new URL(url)
    .hostname.replace(/^www\./, "")
    .replace(/[^a-z0-9.-]/gi, "_")
    .replace(/\./g, "_");

const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function capturePage(page, url) {
  await page.goto(url, { waitUntil: "networkidle2", timeout: 30000 });
  return page.screenshot({ type: "png", fullPage: false });
}

// Usage:
//   npm run snapshots:build                 -> capture every site in SITES
//   npm run snapshots:build -- --missing    -> only sites without a snapshot yet
//   npm run snapshots:build -- https://x.ro -> only the given URLs
async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  let mapping = {};
  try {
    mapping = JSON.parse(await fs.readFile(JSON_OUT, "utf8"));
  } catch {
    // first run
  }

  const args = process.argv.slice(2);
  const onlyMissing = args.includes("--missing");
  const explicit = args.filter((a) => /^https?:\/\//.test(a));
  const targets = explicit.length ? explicit : onlyMissing ? SITES.filter((u) => !mapping[u]) : SITES;

  const browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });

  for (const url of targets) {
    const file = `${slug(url)}.webp`;
    const filePath = path.join(OUT_DIR, file);

    try {
      let buffer;
      try {
        buffer = await capturePage(page, url);
      } catch {
        const host = new URL(url).hostname.replace(/^www\./, "");
        const retries = [`https://www.${host}`, `http://${host}`];
        let captured = null;
        for (const retry of retries) {
          try {
            captured = await capturePage(page, retry);
            break;
          } catch {
            // noop
          }
        }
        if (!captured) {
          throw new Error("capture failed");
        }
        buffer = captured;
      }

      await sharp(buffer).resize(CELL, CELL, { fit: "fill" }).webp({ quality: 72, effort: 6 }).toFile(filePath);
      mapping[url] = `/snapshots/${file}`;
      console.log(`[snapshots] ok ${url} -> ${file}`);
    } catch {
      // No snapshot: the menu shows a "Preview unavailable" tile for this site.
      delete mapping[url];
      console.log(`[snapshots] failed ${url}`);
    }

    await timeout(150);
  }

  await fs.writeFile(JSON_OUT, JSON.stringify(mapping, null, 2) + "\n", "utf8");
  await browser.close();
  console.log(`[snapshots] manifest written: ${JSON_OUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
