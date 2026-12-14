ENOL - MOTOR CLAIMS
How to run the app on your own computer
=================================================

Live version (nothing to install): https://enol-web.onrender.com
(The first visit after a quiet spell can take up to a minute while the server wakes up.)


1. WHAT YOU NEED
----------------
- Python 3.11 or newer   https://www.python.org/downloads/
- Node.js 20.19 or newer https://nodejs.org
- A Google account (to sign in to the app)
- An internet connection (the database, sign-in and AI run online)

Check them in a terminal (Command Prompt on Windows, Terminal on Mac):
    python --version
    node --version
On Mac or Linux, type python3 instead of python in every command below.


2. GET THE CODE AND OPEN A TERMINAL IN ITS FOLDER
-------------------------------------------------
From GitHub:
    git clone https://github.com/SudiptoP4ul/enol-motor-claims-public.git
Or from the submission zip: unzip it.

Then open a terminal inside the project folder (the one that contains dev.py).
    Windows: open the folder, click the address bar, type cmd, press Enter.
    Mac:     right-click the folder > New Terminal at Folder.


3. INSTALL EVERYTHING (first time only, a few minutes)
------------------------------------------------------
    python dev.py setup

This installs the Python and Node packages and creates two settings files:
    backend/.env           (private: database and AI keys)
    frontend/.env.local    (public: sign-in settings)


4. FILL IN THE SETTINGS
-----------------------
Option A - you were sent the settings files:
    Replace backend/.env and frontend/.env.local with the ones you received.
    Then go to step 5.

Option B - use your own free Supabase project:
    a. Create a project at https://supabase.com
    b. In its SQL Editor, run each file in supabase/migrations in order
       (0001 ... 0011).
    c. Google sign-in:
       - In Google Cloud Console (https://console.cloud.google.com):
         APIs & Services > OAuth consent screen: set it up (External).
         APIs & Services > Credentials > Create credentials > OAuth client ID,
         type "Web application", with this Authorized redirect URI:
             https://<your-project>.supabase.co/auth/v1/callback
         Copy the Client ID and Client secret.
       - In Supabase: Authentication > Sign In / Providers > Google:
         turn it on and paste the Client ID and Client secret.
       - Authentication > URL Configuration: add  http://localhost:5173/**
         to Redirect URLs.
    d. backend/.env:
         DATABASE_URL     Connect > "Session pooler" connection string
         SUPABASE_URL     https://<your-project>.supabase.co
         FRONTEND_ORIGIN  http://localhost:5173
         HANDLER_SIGNUP_OPEN  true, so any Google account can be a
                              handler while testing
         GROQ_API_KEY     optional, free from https://console.groq.com/keys
                          (without it, simple keyword rules are used)
    e. frontend/.env.local:
         VITE_SUPABASE_URL       same as SUPABASE_URL
         VITE_SUPABASE_ANON_KEY  Project Settings > API Keys > publishable key
         VITE_API_BASE_URL       http://localhost:8000
    f. Optional, load the 50 sample claims (safe to run again):
         python dev.py seed
       The sample claims are Aviva's and are not on GitHub; they are only in
       the submission zip (data/enol_claims.json). Without them the app starts
       empty: sign in as a claimant, report a claim, then review it as a handler.


5. RUN IT
---------
    python dev.py test     (optional: runs the backend tests)
    python dev.py start    (starts the backend and the website)

Then open in your browser:
    http://localhost:5173        the app
    http://localhost:8000/docs   the API, with every endpoint described

Choose Claimant or Liability Handler, then sign in with Google.
Press Ctrl+C in the terminal to stop.


6. IF SOMETHING GOES WRONG
--------------------------
"Please run python dev.py setup first"   run step 3.
Sign-in returns to a blank page           check the Redirect URL in step 4c.
Google says "redirect_uri_mismatch"       check the Authorized redirect URI
                                          in step 4c.
"data/enol_claims.json not found"         expected from GitHub; see step 4f.
"Failed to fetch" / pages keep loading    the backend is not running, or
                                          VITE_API_BASE_URL is wrong.
A suggestion says "(rules, not final)"    GROQ_API_KEY is empty or the AI is
                                          busy; the app still works with
                                          keyword rules.

More detail (every file and what it does): README.md
