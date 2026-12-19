GLOBAL ACADEMY — STUDENT RESULTS APP
Sponsored by Muhmar Academy

HOW TO PUT IT ON NETLIFY
1. Go to netlify.com and log in.
2. Open "Sites" and drag the whole "global-academy-netlify" folder
   (or the ZIP file) onto the deploy area.
3. Netlify gives you a link. Share that link with students.

ADDING YOUR LOGO
- Name your logo file exactly:  logo.png
- Put logo.png in this same folder, next to index.html.
- Re-upload the folder to Netlify. The logo appears automatically.
- You can also preview a logo inside Admin > logo upload, but for
  students to see it, logo.png must be in the Netlify folder.

ADMIN
- Open the site, tap "Admin", PIN is 1234. Change the PIN after
  first login.
- Add classes and subjects first, then students and marks.
- Marks can be added manually, by uploading an Excel/CSV file,
  or by taking/uploading a photo of a marks sheet. Always check
  the photo review table before saving.
- The app starts with sample students so you can test it.
  Clear the sample data in Admin before adding real results.

PUBLISHING UPDATED RESULTS
Changes in Admin are saved in your browser only. To show them
to all students:
1. In Admin, click "Export results-data.json".
2. Put the downloaded results-data.json in this folder,
   next to index.html.
3. Re-upload the folder to Netlify (drag it onto your site's
   Deploys page).
Students will then see the new results on any device.

EXCEL / CSV FORMAT
First row headings: Name, Roll, Class, Section, Exam,
then one column per subject. See marks-template.csv.
New classes and subjects in the file are created automatically.

IMPORTANT
- The admin PIN only hides the admin panel; on a static site it
  is not real security. Only enter names, roll numbers and marks.
  Never enter phone numbers, CNIC numbers or addresses.
- Keep a backup: use "Export results-data.json" regularly and
  save the file somewhere safe.
