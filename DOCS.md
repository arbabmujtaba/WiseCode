# WiseCode Guide

WiseCode is a website for practising coding problems, taking coding exams, and keeping up with the coding world. This guide covers every feature in plain steps.

**Live site:** https://wisecode-gp7t.onrender.com

---

## Contents

1. [Getting started](#1-getting-started)
2. [The three modes](#2-the-three-modes)
3. [Home page](#3-home-page)
4. [Practising problems](#4-practising-problems)
5. [AI help](#5-ai-help)
6. [Progress, streaks and badges](#6-progress-streaks-and-badges)
7. [Community feed](#7-community-feed)
8. [Themes and look](#8-themes-and-look)
9. [Admin: managing problems](#9-admin-managing-problems)
10. [Exams: for students](#10-exams-for-students)
11. [Exams: for invigilators (hosts)](#11-exams-for-invigilators-hosts)
12. [Offline exams in a lab (no internet)](#12-offline-exams-in-a-lab-no-internet)
13. [Running WiseCode yourself](#13-running-wisecode-yourself)
14. [Settings reference](#14-settings-reference)
15. [Problems and fixes](#15-problems-and-fixes)

---

## 1. Getting started

1. Open the site and click **Create an account**.
2. Enter your first name, email and a strong password. It needs 8+ characters with upper and lower case letters, a number and a symbol.
3. You'll see "Account created successfully. Please sign in." Sign in with the same email and password.
4. You land on the **Home** page.

> The free server sleeps when nobody uses it. The first visit after a quiet period can take up to a minute to load.

---

## 2. The three modes

At the top of every page there is a switch: **Practice · Exam · Admin**.

| Mode | Who it's for | What it does |
|---|---|---|
| **Practice** | Everyone | The normal site: problems, AI tutor, feed, progress. |
| **Exam** | Students in an exam | Asks for your **roll number** and the **exam access code** first. Then shows only the exam. |
| **Admin** | Admin accounts | Manage problems and videos, and run exams. If you aren't signed in, it takes you to sign-in first. |

---

## 3. Home page

The home page refreshes itself with data from the internet. Scroll down to see everything.

| Section | What you get |
|---|---|
| **Trending ticker** | Top tech headlines scrolling across the top. Hover over it to pause. Click a headline to open it. |
| **Your stats** | Problems solved, total problems, and your day streak. |
| **Mode cards** | Big shortcuts to Practice, Exam mode, Run an exam (admins) and Admin. |
| **Next contest** | The next (or live) contest with a live countdown, plus **Register** and **Remind me** (adds it to Google Calendar). |
| **Contests around the world** | Upcoming and live contests for the next 30 days from **Codeforces, LeetCode, CodeChef and AtCoder**. Filter by platform. Each one has a countdown, a calendar button and a link. |
| **Tech news** | Latest stories from **Hacker News** and **DEV**, with points, comments and age. Filter by source. |
| **Developer jobs** | Remote software jobs from **Remotive**, with company, location, type and tags. |
| **From the community** | The newest posts from the WiseCode feed. |

---

## 4. Practising problems

### Find a problem (`/problems`)

- Search by name.
- Filter by difficulty (Easy, Medium, Hard), topic (16 topics such as arrays, DP and graphs) and status (solved or unsolved).
- Sort the list. Filters are kept in the address bar, so you can bookmark or share them.
- **Pick a random unsolved problem** jumps straight into one.
- Your progress ring and per-difficulty bars sit at the top.

### Solve it (the workspace)

Click a problem to open the full-screen workspace.

| Feature | How to use it |
|---|---|
| **Editor** | Write in **JavaScript, Java or C++**. Pick the language at the top. |
| **Auto-save** | Your code is saved as you type, per problem and language. |
| **Run** (`Ctrl + '`) | Runs your code on the example tests and shows each test's input, expected output and your output. |
| **Submit** (`Ctrl + Enter`) | Runs your code on the hidden tests. Accepted means every test passed. |
| **Results** | Runtime, memory, and which test failed and why (wrong answer, compile error, time limit). |
| **Tabs** | Description, Video editorial, Solutions (unlocked once you solve it), Submission history, AI tutor, Voice tutor. |
| **Navigation** | Previous, next and random problem buttons. |
| **Resizable panes** | Drag the dividers to resize the panels. |

After an accepted submission you see your streak and daily goal status, any new badges, and buttons to share to the feed.

---

## 5. AI help

All AI features know which problem you're on and what code you've written.

| Feature | What it does |
|---|---|
| **AI tutor chat** | Ask anything about the problem or your code: hints, code review, complexity, bugs. |
| **Voice tutor** | Talk to the tutor hands-free. Live transcripts, interrupt it any time, mute the mic or speaker, choose a voice. **Learning** mode guides you; **Direct** mode answers straight away. A typing fallback is available. It shares history with the text chat. |
| **Smart hints** | Three levels, one at a time: **Nudge**, then **Diagnosis**, then **Fix direction**. Use only what you need. |
| **Explain your approach** | Speak or type your plan *before* coding. The AI rates it and tells you if you're ready to code. |

There are hourly limits on approach reviews and hints, to keep the service fair.

---

## 6. Progress, streaks and badges

- **Dashboard** (`/dashboard`): problems solved, submissions, acceptance rate, current streak, a yearly activity heatmap, progress by difficulty and topic, and recent submissions. You can also delete your account here.
- **Streak:** submit something every day to keep it going. The flame in the top bar warns you when it's about to end.
- **Daily goal:** a small target each day, shown next to the streak.
- **Achievements** (`/achievements`): 19 badges in bronze, silver and gold, for example:
  - First Blood: your first solve.
  - Centurion: 100 solves.
  - Hard Hitter: solve a hard problem.
  - Polyglot: accepted in JavaScript, Java and C++.
  - Week Warrior: a 7-day streak.
  - Think Aloud: explain an approach before coding.
  - Sharer: your first feed post.

---

## 7. Community feed

On the **Feed** page (`/feed`):

- **Post types:** Update, Solution, Challenge, Achievement, Streak, Contest result.
- **Challenge a friend:** post a problem as a challenge, and others can **Accept challenge**.
- **Interact:** like posts, comment, and filter by type or by *Everyone* / *My posts*.
- **Leaderboard:** top solvers this **week**, **month** or **all time**.
- **Share from anywhere:** after solving a problem or earning a badge, use the share buttons.

---

## 8. Themes and look

- Click the **palette** icon (top right) to pick a theme: **Aurora** (default), **Midnight**, **Sunset**, **Forest** or **Daylight** (light). Your choice is remembered.
- The site animates throughout: page transitions, glowing cards that follow your mouse, and a sliding menu highlight.
- If your device has **Reduce motion** turned on, animations are switched off automatically.

---

## 9. Admin: managing problems

Only accounts with the **admin** role can do this. Go to **Admin** in the mode switch.

| Task | Where |
|---|---|
| See totals (problems by difficulty, video editorials) | Admin console |
| **Create a problem**: title, statement, difficulty, topic, example tests, hidden tests, start code and a reference solution in all 3 languages | Admin → Create problem. Reference solutions are checked on the code runner before saving. |
| **Edit or delete** a problem | Admin → Manage problems (searchable) |
| **Video editorials**: upload, replace or remove | Admin → Video editorials |
| **Run exams** | Admin → Exams (see [section 11](#11-exams-for-invigilators-hosts)) |

---

## 10. Exams: for students

1. Click **Exam** at the top of WiseCode (or open the address the invigilator gives you).
2. Enter your **roll number** and the **access code** shown by the invigilator, then **Sign in**.
3. Wait in the **lobby** until the invigilator starts the exam.
4. Press **Begin**. The exam opens in **full screen**.
5. For each question: write code, **Run** to check the examples, and **Submit** to be graded on hidden tests.
6. Your work saves automatically. If your browser crashes, sign in again on the **same computer** and everything comes back: questions, code and time left.
7. Click **Finish exam** when you're done, or it finishes by itself when time runs out. Unsubmitted code is submitted for you.

**Rules you'll notice:**
- Leaving full screen, switching tabs, pasting and right-clicking are blocked or recorded, and the invigilator sees them live.
- Your roll number is faintly shown across the screen.
- Your seat is locked to the computer you first signed in on. To move, ask the invigilator to **reset your seat**.
- Scores are hidden unless the invigilator turns them on.

---

## 11. Exams: for invigilators (hosts)

You need an **admin** account. Go to **Admin → Exams** (or `/host`).

### Set up

1. **New exam:** enter a title, duration (minutes), allowed languages, points per difficulty, and instructions.
2. **Groups:** add one group per batch, section or lab. For each group, either:
   - **Fixed:** every student gets the same chosen problems, in a shuffled order; or
   - **Random:** each student gets, for example, 2 easy + 1 medium + 1 hard drawn from a pool. Neighbours get different questions.
3. **Students:** upload a CSV with the columns `rollNumber,name,group`. You see a preview, and any bad rows are listed before anything is saved.
4. **Open** the exam. This locks the setup and opens the lobby.
5. Show the **projector view**: the student address, a QR code and the **access code**.

### Run

6. **Start** when everyone is seated.
7. Watch the **live monitor**. For each student it shows: connected or not, current question, score, submissions, focus and full-screen status, and warnings. Flagged students are highlighted. Click a student to see their timeline, code and submissions.
8. Controls:

   | Control | What it does |
   |---|---|
   | **Pause / Resume** | Freezes the clock. The paused time is added back. |
   | **Extend** | Adds minutes for everyone, or for one student. |
   | **Reset seat** | Lets a student move to another computer. Their work is kept. |
   | **New access code** | Replaces the code for new sign-ins. |
   | **Show results** | Turns students' scores on or off. |
   | **End** | Ends the exam for everyone. |

### After

9. **Results:** download **CSV** (opens in Excel or Sheets) or **JSON** (includes everyone's final code).
10. **Plagiarism check:** compares every pair of students per question, even with renamed variables, and lists similar pairs side by side.

**Scoring:** each question's points × (hidden tests passed ÷ total). The best submission per question counts.

---

## 12. Offline exams in a lab (no internet)

For exam halls, WiseCode can run entirely on **one host computer** on the lab network with the internet switched off. This is the strongest protection against cheating. The full guide is [docs/exam-setup.md](docs/exam-setup.md). In short:

1. **Host:** an x86_64 PC with Ubuntu 22.04/24.04, 8+ cores and 16 GB RAM. Switch it to cgroup v1 (the guide shows how).
2. Run `./scripts/exam-init.sh` once.
3. Start everything: `docker compose --env-file .env.exam -f docker-compose.exam.yml up -d --build`.
4. Copy in problems, create an admin, and run the self-check (`npm run exam:smoke`).
5. **Students** open `http://<host-ip>/` on the lab Wi-Fi or LAN.

The API reference for developers is in [docs/exam-api.md](docs/exam-api.md).

---

## 13. Running WiseCode yourself

### On your computer

You need **Node.js 20+**, plus **MongoDB** and **Redis** (local or cloud).

```bash
# Terminal 1: the server, on http://localhost:3000
cd backend
cp .env.example .env      # fill in your settings (see section 14)
npm install
npm run seed:users        # test@wisecode.dev / Test@12345 and admin@wisecode.dev / Admin@12345
npm run dev

# Terminal 2: the website, on http://localhost:5173
cd frontend
npm install
npm run dev
```

### Online (free)

- **Render only (easiest):** on Render choose **New → Blueprint** and pick this repo. It reads `render.yaml`. Fill in the settings it asks for.
- **Vercel website + Render server:**
  - On Render, set `FRONTEND_URLS=https://<your-app>.vercel.app` and `COOKIE_SAMESITE=none`.
  - On Vercel, set the root directory to `frontend` and `VITE_API_URL=https://<your-service>.onrender.com/api`.

Pushing to `main` redeploys both automatically.

### Useful commands

| Command (in `backend/`) | What it does |
|---|---|
| `npm run dev` | Start the server and restart it on code changes |
| `npm test` | Run the unit tests |
| `npm run seed:users` | Create the test user and test admin |
| `npm run exam:create-admin -- --email you@x.com` | Create or reset an admin account |
| `npm run exam:sync-problems -- --from "<mongo url>"` | Copy problems from another database |
| `npm run exam:smoke` | Full exam self-test |

---

## 14. Settings reference

Set these in `backend/.env` (locally) or in the Render dashboard.

| Setting | Needed for | Example |
|---|---|---|
| `DB_CONNECT_STRING` | Everything (database) | `mongodb+srv://…` |
| `JWT_KEY` | Sign-in (any long random text) | 64 random characters |
| `REDIS_URL` (or `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASS`) | Sessions, rate limits | `redis://…` |
| `JUDGE0_KEY` | Run and Submit (RapidAPI Judge0 CE) | your key |
| `GEMINI_KEY` | AI tutor, voice, hints, approach review | your Google AI Studio key |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Video editorials | your Cloudinary keys |
| `FRONTEND_URLS` | When the website is on a different domain (Vercel) | `https://app.vercel.app` |
| `COOKIE_SAMESITE` | Set to `none` for Vercel + Render | `none` |
| `EXAM_ENABLED` | Turn exams off | `false` |
| `EXAM_ALLOWED_CIDRS` | Allow exam sign-in only from your campus network | `192.168.1.0/24` |
| `EXAM_MAX_SUBMISSIONS_PER_QUESTION` | Submission limit per question | `25` |

The full lists are in `backend/.env.example` and `.env.exam.example`.

---

## 15. Problems and fixes

| Problem | Fix |
|---|---|
| The site takes a minute to load | The free server was asleep. Wait; later visits are fast. |
| Run or Submit says the code runner is unavailable | Set `JUDGE0_KEY` (online) or check that Judge0 is running (offline lab). |
| The AI tutor or voice doesn't answer | Set `GEMINI_KEY`. Hints and approach reviews also have hourly limits. |
| I get signed out straight away (Vercel + Render) | Set `COOKIE_SAMESITE=none` and add your Vercel address to `FRONTEND_URLS`. Safari can block cross-site cookies; a custom domain such as `app.` and `api.` subdomains avoids this. |
| Exam says "locked to another computer" | The invigilator clicks **Reset seat** for that student. |
| Exam says "not on the exam hall network" | Connect to the exam Wi-Fi/LAN, or the host widens `EXAM_ALLOWED_CIDRS`. |
| Exam says "Invalid roll number or access code" | Check the code on the projector, and that the exam is open. Roll numbers are not case-sensitive. |
| Contests, news or jobs are empty | One of the outside sites may be down. The page shows the last data it got and retries every 10 minutes. |
| Too much animation | Turn on **Reduce motion** in your device settings. |
