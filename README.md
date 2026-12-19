# Global Academy Results

Static site, no build step. Open the folder on Netlify (drag and drop works).

- `index.html`, `js/app.js`: student view (search, class filter, top 10, result details)
- `admin.html`, `js/admin.js`: add classes, subjects, marks; import Excel/CSV, photo, or text
- `js/store.js`: all data access. Swap this file when you add a database.
- `data/results.json`: published results (sample data now; use "Remove all students" in admin first)
- `assets/logo.png`: put the Global Academy logo here

Publish flow: edit in admin.html, click Download results.json, replace data/results.json, redeploy.
