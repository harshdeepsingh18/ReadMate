# ReadAble

ReadAble is an accessible reading assistant for students. The existing Reader remains in `index.html`, `style.css`, and `app.js`; Flask adds login, a student home page, saved study materials, and account-specific reader profiles.

## Run locally

Use Python 3.9 or newer. From the project folder, create and activate a virtual environment, then install the dependencies:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000). New visitors start on the Create Account page; existing students can choose **Sign in**. After signup or sign-in, ReadAble opens the student home page to upload a PDF or paste text and choose a reader profile. The SQLite database is initialized automatically as `database.db`. Set `FLASK_SECRET_KEY` to a long random value when deploying; local development generates a private key in `instance/`.

## Reading materials and profiles

From the home page, upload a text-based PDF (up to 10 MB) or paste study material. ReadAble extracts PDF text and stores the text in SQLite, then opens it in the existing Reader. Scanned/image-only PDFs need OCR and are not supported. Recent materials are private to the signed-in account and can be reopened or deleted.

Standard Reader and Focus Reader settings, plus any profiles you add, are saved per student. The Reader uses the browser's Web Speech API for read aloud; available voices depend on the browser and operating system.

## AI summaries

The Reader's optional AI Summary panel uses Google's Gemini API from Flask. Add your key to the root `.env` file by replacing `PASTE_YOUR_GEMINI_API_KEY_HERE` with your Gemini API key. The app loads this file with `python-dotenv` when Flask starts. `.env` is excluded by `.gitignore`; never commit it or put the key in frontend code. Restart Flask after changing the key.

Summaries and simplified text are generated from the saved text of the currently opened material. Students can also ask questions grounded in that material. The backend checks ownership before sending text to Gemini over HTTPS. Text is sent to Google for generation and is not stored by this app as a summary. The app uses the `gemini-3.5-flash-lite` model.

PDF text is extracted from every page with PyMuPDF before it is saved.

## General AI chat

Signed-in students can open **AI Chat** from the home page to ask general, educational, or programming questions. Chat conversations and messages are saved per student in SQLite, so students can reopen a conversation and ask follow-up questions. Chat uses the same server-side Gemini key and model as the Reader tools; it does not include PDF content unless the student types it into the chat.

The Reader also has a floating **Read Mate AI** assistant. It receives the currently open, account-owned reading material as context and keeps its conversation in browser memory for that page session; those widget messages are not saved as standalone chat conversations.

## API overview

- `POST /api/signup`, `POST /api/login`, `POST /api/logout`, `GET /api/me`
- `GET /chat`, `GET /api/chats`, `GET /api/chats/<id>`, `POST /api/chats/messages`
- `POST /api/materials/upload`, `POST /api/materials/text`, `GET /api/materials`
- `GET /api/materials/<id>`, `POST /api/materials/<id>/summary`, `POST /api/materials/<id>/ask`, `DELETE /api/materials/<id>`
- `POST /api/chat` for contextual Reader chat (`material_id`, `message`, optional `history`)
- `POST /api/materials/<id>/chat` is retained as a compatibility alias
- `GET /api/profiles`, `POST /api/profiles`, `PUT /api/profiles/<id>`, `DELETE /api/profiles/<id>`

Authenticated API routes use the Flask session cookie. The browser session cookie is HTTP-only and uses `SameSite=Lax`.
