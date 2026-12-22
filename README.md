# FocuswFrnds

A cinema hall for studying with friends: a shared YouTube screen, a Pomodoro timer, quizzes and chat, in a 3D hall with 100 seats.
Sign-in is by Supabase. Rooms live in the room server's memory and end when it restarts.

## On your computer

    npm install
    cp .env.example .env    # then fill in your Supabase project's URL and publishable key
    npm run dev             # http://localhost:5173
    npm test

`npm run dev` runs everything from one server: the website and the room server.

## Online, for free

The website goes on **Vercel**. Live rooms need a server that stays connected to everyone, which Vercel doesn't offer, so the **room server** goes on **Render**.

### 1. GitHub

Create an empty repository on github.com (no README), then in this folder:

    git remote add origin https://github.com/YOUR-NAME/focuswfrnds.git
    git push -u origin main

Every push is checked by GitHub Actions: types, a build and the tests (`.github/workflows/ci.yml`).

### 2. Render: the room server

1. render.com > New > Blueprint, and pick the repository. It reads `render.yaml`.
2. Fill in `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Leave `CLIENT_ORIGIN` for now.
3. Note its address, such as `https://focuswfrnds.onrender.com`.

On the free plan it sleeps after 15 minutes alone and takes about a minute to wake. The website wakes it as soon as someone opens the page.

### 3. Vercel: the website

1. vercel.com > Add New > Project, and import the repository. It reads `vercel.json`.
2. Under Environment Variables add:
   - `VITE_SERVER_URL`: the Render address from step 2
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`: the same two Supabase values
3. Deploy, and note its address, such as `https://focuswfrnds.vercel.app`.

### 4. Connect them

- Render > the service > Environment: set `CLIENT_ORIGIN` to the Vercel address (no slash at the end).
- Supabase > Authentication > URL Configuration: set Site URL to the Vercel address, and add `https://focuswfrnds.vercel.app/**` and `http://localhost:5173/**` to Redirect URLs.

After that, every push to GitHub updates both.

## Supabase email

Sign-up confirmation and password reset emails go through the email service set in Supabase > Authentication > Emails (SMTP).
Without your own, Supabase only emails members of your Supabase team, at most 2 emails an hour.
