// Makes the small copies of the pictures the site shows, from the .jpg originals.
// Run it again after replacing a photo: node scripts/shrink-images.mjs
// The share card and the search data keep using logo.jpg.
import sharp from 'sharp';

const COPIES = [
  // The logo is shown 44 to 48 px wide; 144 px stays sharp on a screen with 3 pixels per point.
  { from: 'public/logo.jpg', to: 'public/logo-144.webp', width: 144, quality: 85 },
  { from: 'public/images/hero-camera.jpg', to: 'public/images/hero-camera.webp', width: 1200, quality: 80 },
  { from: 'public/images/studio.jpg', to: 'public/images/studio.webp', width: 1200, quality: 80 },
];

for (const { from, to, width, quality } of COPIES) {
  const { size, width: made } = await sharp(from)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality })
    .toFile(to);
  console.log(`${to}  ${made} px  ${(size / 1024).toFixed(1)} KB`);
}
