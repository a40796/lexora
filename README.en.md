<div align="center">

# Lexora

**Capture, practice and review with AI. Make every word your own.**

English · [繁體中文](README.md)

[Live site](https://languagesnotes.kansoapp.org) (invite-only for now)

React 19 · Express 5 · PostgreSQL · TypeScript · PWA

<img src="docs/screenshots/en-home.png" alt="Lexora home: cards due today, quick add, and pronunciation, speaking and listening practice" width="900">

</div>

You look up a word, write it down, and never open that page again. Lexora is built to fix that.

Type a word or a sentence and AI writes the note for you: meaning, phonetics, usage, examples and related words. The note is scheduled for review, and becomes material for pronunciation, speaking and listening practice. It works on the web, on your phone and in LINE.

## Features

- **One word in, a full note out.** The note appears as AI writes it. Play or copy any example.
- **Reviews schedule themselves.** Spaced repetition based on how well you remembered, with flashcards, spelling, and sentences corrected by AI.
- **Practice speaking and listening.** Repeat a word and see how much was understood. Role-play a café order or a job interview and get more natural phrasing for what you said. Take dictation from a passage written around your own words.
- **Save from LINE.** Send a word to the bot and it becomes a note. A quiz question arrives at the time you choose.
- **Design your own notes.** Choose the fields, their order, which ones AI fills in, and the instructions it follows.
- **Bring your own AI.** Gemma, Gemini, OpenAI, Claude, Ollama, a self-hosted service, or any OpenAI-compatible API. Assign one per task and set a backup.
- **See your progress.** Note growth, daily activity, streaks, mastery and the words you miss most.
- **Three interface languages.** Traditional Chinese, English and Japanese. Add any language you want to learn.
- **Share it with friends.** Everyone’s data is separate. The admin sends invite links and sets a daily AI limit per person.
- **Install it.** It’s a PWA, and notes you’ve opened stay readable offline.

<div align="center">
<img src="docs/screenshots/en-mobile.png" alt="On a phone: a word note, a flashcard review, and ordering coffee with AI" width="820">
<br><br>
<img src="docs/screenshots/en-stats.png" alt="Progress: notes over time, daily activity, mastery and most-missed words" width="820">
</div>

## Under the hood

- **Fast responses.** AI output is parsed and shown before the JSON is complete. Measured with a self-hosted Gemma, a new word starts appearing in about 1 second and finishes in 3 to 4.5. Words looked up before are reused in under 0.2 seconds.
- **Isolated accounts.** Reads and writes of personal data are limited to the signed-in user, and fail outright without one. Tests try to read and change another account’s data, endpoint by endpoint.
- **Protected secrets.** AI and LINE keys are encrypted in the database and shown only by their last four characters. Passwords are hashed with scrypt. Session, invite and reset tokens are stored only as hashes.
- **No missing translations.** Tests check that every interface string and server message exists in English and Japanese.

## Getting started

You need Node.js (developed on 25) and PostgreSQL running locally.

```bash
git clone https://github.com/a40796/lexora.git
cd lexora
npm install
npm run setup     # creates .env, the language_notes database and its tables; safe to rerun
npm run build
npm start         # http://localhost:4100
```

Open the page, create the admin account, then choose a service in **AI services** and add its key. Writing and reviewing notes works without AI.

Use `npm run dev` for development (http://localhost:5180) and `npm test` to run the tests against a separate `language_notes_test` database. Configuration, LINE setup and code structure are covered in the [Chinese README](README.md).

## Mac desktop app

`./desktop/mac/build.sh` creates `Lexora.app` and `Lexora.dmg` in `desktop/mac/dist/`. It needs only the Xcode Command Line Tools and supports Apple silicon and Intel on macOS 12 or later. The app opens the hosted site in the system WebKit, so accounts and notes match the web version. For your own server, run `LEXORA_URL=https://example.com ./desktop/mac/build.sh`.

Builds are not signed with an Apple Developer ID by default. On another Mac, the first launch is blocked until you choose Open Anyway in System Settings → Privacy & Security. Set `SIGN_ID` if you have a certificate.
