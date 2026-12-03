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

From the home page, upload a PDF (up to 10 MB) or paste study material. ReadAble extracts text in page order and stores the original Unicode text in SQLite, then opens it in the existing Reader. When a page has no selectable text, ReadAble tries OCR and marks OCR-derived material so it can be reviewed in the Reader before listening. Recent materials are private to the signed-in account and can be reopened or deleted.

Standard Reader and Focus Reader settings, plus any profiles you add, are saved per student. Read aloud detects languages from text and script (including Hindi, Punjabi, English, Marathi, Nepali, Bengali, Gujarati, Tamil, Telugu, Kannada, Malayalam, Odia, Arabic, Japanese, Chinese, Korean, Greek, and Cyrillic text) and applies script-aware language settings per sentence. Choose **Auto-detect** or manually select a language/available browser voice in the player. Speech voices are supplied by the browser and operating system; ReadAble reports when no matching voice is available and does not provide its own audio voices.

### OCR setup for scanned PDFs

OCR uses PyMuPDF's Tesseract integration; Tesseract itself and its trained language data are separate system dependencies. Install Tesseract 5 and the `eng`, `hin`, and `pan` traineddata files, and make the Tesseract executable and tessdata directory available to the Flask process. On Windows, add the Tesseract installation directory to `PATH`; if needed, set `TESSDATA_PREFIX` to the directory containing `tessdata`.

The default OCR languages are English, Hindi, and Punjabi. To enable additional Tesseract languages, set `READMATE_OCR_LANGUAGES` before starting Flask to a `+`-joined list of installed language codes, for example in PowerShell:

```powershell
$env:READMATE_OCR_LANGUAGES = "eng+hin+pan+tam"
python app.py
```

OCR runs when a page has no usable selectable text. The upload page displays an indeterminate processing indicator while extraction/OCR runs. If Tesseract or a requested traineddata file is missing, ReadAble reports the setup problem instead of silently saving an empty document. OCR quality depends on scan clarity; review extracted text before playback.

## AI summaries

The Reader's optional AI Summary panel uses Google's Gemini API from Flask. Add your key to the root `.env` file by replacing `PASTE_YOUR_GEMINI_API_KEY_HERE` with your Gemini API key. The app loads this file with `python-dotenv` when Flask starts. `.env` is excluded by `.gitignore`; never commit it or put the key in frontend code. Restart Flask after changing the key.

Summaries and simplified text are generated from the saved text of the currently opened material. The backend checks ownership before sending text to Gemini over HTTPS. Text is sent to Google for generation and is not stored by this app as a summary. The app uses the `gemini-3.5-flash-lite` model.

Selectable PDF text is extracted from every page with PyMuPDF before it is saved. `langdetect` supplies a fallback document-language estimate when script detection is inconclusive; script detection is also used in the browser to choose a language per speech segment.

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
