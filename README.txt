ENOL - MOTOR CLAIMS
How to unzip and run the app on your own computer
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


2. UNZIP AND OPEN A TERMINAL IN THE FOLDER
------------------------------------------
Unzip enol-motor-claims.zip, then open a terminal inside the unzipped
enol-motor-claims folder (the one that contains dev.py).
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
    c. Authentication > Sign In / Providers: turn on Google.
       Authentication > URL Configuration: add  http://localhost:5173/**
       to Redirect URLs.
    d. backend/.env:
         DATABASE_URL     Connect > "Session pooler" connection string
         SUPABASE_URL     https://<your-project>.supabase.co
         FRONTEND_ORIGIN  http://localhost:5173
         GROQ_API_KEY     optional, free from https://console.groq.com/keys
                          (without it, simple keyword rules are used)
    e. frontend/.env.local:
         VITE_SUPABASE_URL       same as SUPABASE_URL
         VITE_SUPABASE_ANON_KEY  Project Settings > API Keys > publishable key
         VITE_API_BASE_URL       http://localhost:8000
    f. Load the 50 sample claims (safe to run again):
         python dev.py seed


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
"Failed to fetch" / pages keep loading    the backend is not running, or
                                          VITE_API_BASE_URL is wrong.
A suggestion says "(rules, not final)"    GROQ_API_KEY is empty or the AI is
                                          busy; the app still works with
                                          keyword rules.

More detail (every file and what it does): README.md
