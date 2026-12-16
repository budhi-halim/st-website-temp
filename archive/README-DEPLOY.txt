Sweet Times — static website

1. Download this repository (Code > Download ZIP) and extract it.
2. Upload the EXTRACTED CONTENTS directly to the root of the Sweet Times GitHub
   repository on the master branch. index.html, .nojekyll, assets/, data/, id/,
   en/, and the JS/CSS files belong at the repository root.
   Do not upload the ZIP itself, and do not create an extra dist/ or build/ folder.
3. In Settings > Pages, choose Deploy from a branch, master, /(root), then Save.
4. Wait for GitHub Pages to finish deployment and open the published address.

Upload the files inside the extracted repository folder, not that outer folder.
The repository contains the website itself, not the authoring tools.
No Python, Node.js, package installation, build command, or custom server is
required to upload, host, or view it. The browser loads the version-pinned
Frontend Toolkit from its CDN; the exact font files are included locally.

The main entry opens the selected continuous landscape website in Bahasa
Indonesia or English, with the approved Liquid glass interface and starry night.
Earlier Aurora and combination paths forward to the continuous landscape,
preserving queries and bookmarks.
Contact information is editable in data/site.json.

Publication URL: https://stsweettimes.github.io/
Canonical, language-alternate and social-preview URLs, sitemap.xml, and
robots.txt are prepared for this address. Runtime assets and navigation
use relative paths and also work from a repository subdirectory.

Finalization review — 6 December 2026
The unverified retained-ray renderer, runtime photo-preparation scheduler, and
mixed ScrollTimeline integration have been removed. The established rendering
path is restored, retaining the earlier redundant-work fixes, eager startup
image preparation, stable mobile scenery, and approved visual assets.
No device-level frame-rate improvement is asserted by this release.

Loading sequence — 7 December 2026
Every navigation starts with a plain white or black screen selected by the
current device color preference, independently of the website atmosphere.
The illustrated loader appears only after its own images and fonts are ready.
Its edge foliage enters from outside the viewport, settles into a gentle
continuous sway, and stops when loading finishes. The prepared page is revealed
with a 1.4-second fade (a short opacity-only fade for reduced motion).
Loader failures retain retry/basic-view recovery. No build step is required.

Editing the lists
Open data/activities.json to add a workshop or event. Append an object inside
"workshops" or "events", separated from the preceding object by a comma.

  {"date":"2026-12-13","name":"Komunitas Yoga Citra Raya"}

For a translated name use a pair such as
  "name":{"id":"Paroki Danau Sunter","en":"Danau Sunter Parish"}

Dates use YYYY-MM-DD. Add "endDate" for a range. The site sorts entries and
handles both languages, search and counts automatically. No ID is required.
For a photo, upload it under assets/photos and add "photo":"assets/photos/example.webp".
Include "featured":true to show the photo in the chapter as well as the archive.

Edit data/products.json for the product catalogue. Copy an entry and give it
a unique id, an existing group, a name, description, and photo path or photoSlug.
Update the variants on tempe-chips to change both flavour lists. The HTML cards
are a fallback for basic viewing. Normal updates only need the JSON files.

Anchor navigation — 16 December 2026
Long anchor journeys use a 225svmin target, retaining whole-card skip edges.
Geometry is cached outside navigation and invalidated by layout changes.
The prepared content layer animates through Web Animations, with a single
transform fallback; real scroll commits at completion or interruption.
The custom scrollbar and chapter UI track virtual progress. No build step
or diagnostic files are required. Device frame-rate gains remain unverified.
