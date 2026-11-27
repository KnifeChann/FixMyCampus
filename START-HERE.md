# Put FixMyCampus online from Windows

The cloud edition keeps accounts, complaints, history, and login sessions in Turso. It stores new complaint photos in a private Vercel Blob store. It uses your existing Turso admin account. Records and photos stored only in the old laptop app are outside this package.

1. Extract this ZIP into a new folder. In VS Code open the extracted folder that contains package.json and vercel.json. Copy your existing private .env into this folder. Keep it out of Git. Open Terminal → New Terminal.
2. Your .env needs TURSO_DATABASE_URL, TURSO_AUTH_TOKEN and SESSION_SECRET. Use your existing Turso values. If SESSION_SECRET is blank, run the following in PowerShell. Paste the clipboard into the blank SESSION_SECRET value in .env, save, and keep the same value for Vercel.

       node -e "process.stdout.write(require('node:crypto').randomBytes(48).toString('hex'))" | Set-Clipboard

3. Install and try the app. Run each command separately.

       npm.cmd ci
       npm.cmd run build
       npm.cmd start

   Open http://127.0.0.1:3000 and sign in with the Turso admin account. The first visit creates the session and login-attempt tables. For local photo testing, also set BLOB_READ_WRITE_TOKEN in .env to the credential for your private store and restart. Press Ctrl+C when finished testing.
4. From the same folder, sign in to Vercel and link the folder to a project. These commands set up the project before publishing it.

       npx.cmd vercel login
       npx.cmd vercel link

   Pick the team containing your Blob store. Link to your FixMyCampus project if you already created one, or create a new project called fixmycampus under that team. Use the current directory (.) as the project directory.
5. In Vercel open the project’s Settings → Environment Variables. Add TURSO_DATABASE_URL, TURSO_AUTH_TOKEN and SESSION_SECRET for Production using your private .env values. In Storage, open your private Blob store and connect it to this project for Production. Confirm BLOB_READ_WRITE_TOKEN is available to that project, or add the store's read/write token as that variable. Use Node.js 24.x for the project. Keep all credential values private.
6. When you are ready to publish, run the following yourself.

       npx.cmd vercel --prod

   Open the production URL printed by Vercel. Test in a fresh browser session: sign in, register a student, submit a complaint with a small photo, open the photo, and use Request admin access from the student menu. As an existing admin open Admin access requests to review it. Registered users lists students and admins. Close the local server and open the production URL on your phone to confirm independent hosting.

If you change Vercel environment variables after a deployment, deploy again to apply them. If the database works but photo upload fails, check that the store is private and connected to the same project and deployment environment. The upload limit is 4 MB per image.
