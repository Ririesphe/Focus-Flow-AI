# FocusFlow AI

**Turn messy notes into clear actions.** FocusFlow AI is a personal organiser that uses an LLM to summarise notes, extract action items and keep those actions in one searchable task list.

> Built as a junior developer mini-project. The focus is on a complete, understandable workflow, conservative AI extraction and clear handling of uncertain information.

## What it does

- Paste meeting notes, voice-note transcripts or a personal brain dump.
- Generate a concise summary and key points with Gemini.
- Extract actionable tasks with an owner, due date, priority, project and source excerpt where the notes support them.
- Review and edit suggested owners and dates before saving. Deselect any action that should not become a task.
- Keep tasks from different notes in one place, mark them done, search them, edit them or delete them.
- Filter tasks by all, today, upcoming, overdue and completed.
- Create a task manually when it was not captured in a note.
- Save the original note and its summary for later reference.

## Tech stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | React + Vite | Component-based UI with a quick local development workflow. |
| Styling | CSS | Keeps the interface lightweight and avoids unnecessary UI dependencies. |
| Backend | Python + Flask | A small API that is easy to understand, test and extend. |
| Database | SQLite | No separate database service is needed for local development. |
| AI | Gemini API (`generateContent`) | Produces structured note summaries and action-item suggestions. |
| Validation | Server-side checks + manual review | Reduces the chance of saving unsupported owners or deadlines. |

## Run locally

### 1. Requirements

- Python 3.10 or newer
- Node.js 18 or newer
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

The app can start without an API key, but AI note analysis will return a clear configuration message until a key is added.

### 2. Start the backend

From the project root:

```bash
cd backend
python -m venv .venv
```

Activate the environment:

```bash
# Windows PowerShell
.venv\Scripts\Activate.ps1

# macOS / Linux
source .venv/bin/activate
```

Install dependencies and configure the key:

```bash
pip install -r requirements.txt
```

Copy `.env.example` to `.env` inside the `backend` folder, then set `GEMINI_API_KEY`:

```env
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-2.5-flash
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Run the API:

```bash
python app.py
```

The API runs at `http://localhost:5000`. The SQLite database is created automatically at `backend/instance/focusflow.db`.

### 3. Start the frontend

Open a second terminal from the project root:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). Vite forwards `/api` requests to the Flask backend.

## Try the three sample notes

The `samples/` folder contains three different test inputs:

1. **`01-project-kickoff.md`** — named owners and explicit dates, plus a discussion item with no owner or deadline.
2. **`02-study-planning.md`** — personal actions with vague timing and no assigned owner.
3. **`03-client-onboarding.md`** — one named owner and explicit date, an unassigned bug, and a broad target such as “before the end of January”.

Paste each sample into the note composer and analyse it. Review the result before saving. The intended behaviour is to capture explicit commitments, leave missing owners blank, and avoid converting broad or vague time references into invented calendar dates.

### Test checklist

- [ ] Sample 1: the two dated commitments should have their respective owners and dates; the testimonials idea should not receive an invented owner or deadline.
- [ ] Sample 2: the notes should be summarised; vague timing such as “next week” should not become a guessed date.
- [ ] Sample 3: Nandi's commitment should retain its explicit date; the reporting issue should remain unassigned; “before the end of January” should not become a fabricated exact date.
- [ ] Deselect an extracted action and confirm it is not saved.
- [ ] Edit an owner or due date in the review step and confirm the edited value is saved.
- [ ] Mark a saved task complete, change it back to open, edit it and delete it.
- [ ] Confirm task filters and search return the expected items.

**Before submitting:** run all three samples with your own Gemini key, record the model's actual behaviour, and complete the “AI review” section below with a real example from your test run. Do not claim a model error that you did not observe.

## How the AI is used

Gemini is called from the Flask backend, not directly from the browser. The API key is read from an environment variable and is never included in frontend code or committed to GitHub. The prompt asks the model to return a concise summary, key points and structured tasks. A response schema is supplied so the application receives predictable JSON fields.

The AI is used for extraction and summarisation, not as the database or source of truth. The original note is retained, suggestions are previewed, and the user chooses which tasks to save. The model is instructed not to invent owners or dates. The backend performs additional checks: due dates must be valid ISO dates, an owner must at least appear in the original note, and a suggested date must be supported by date wording in its source excerpt. The user can still review and edit the result.

## AI review: one mistake and what I did about it

This section must be completed after running the three sample notes with the live AI provider. Record one real mismatch in this format:

- **Input:** paste the short sentence that was analysed.
- **AI output:** describe exactly what the model extracted incorrectly.
- **Why it was wrong:** explain what the source text actually said.
- **What I changed:** describe whether you corrected the prompt, added a validation rule, edited the task before saving, or accepted a known limitation.

A likely edge case to watch for is a model assigning a precise deadline to a phrase such as “next week” or “before the end of January”. The app asks the model to leave these dates unspecified and includes a server-side guard that removes a date when the cited sentence does not contain a supported date expression. This is a defensive design decision, not a claim that a particular model error was observed during development.

## Decisions and trade-offs

- **A review step before saving:** AI extraction is a suggestion. A person remains responsible for confirming tasks, owners and dates.
- **Empty owner and date fields instead of guesses:** missing information stays visibly missing. A vague `date_note` can explain why a date was not set.
- **Source excerpts:** each suggested action can show the sentence that supports it, making it easier to verify the extraction.
- **SQLite for the prototype:** it keeps local setup simple. A deployed multi-user version should use a managed database and authentication.
- **No login in this mini-project:** the scope is the organiser workflow, not user management. Do not use this prototype to store confidential client or personal information.
- **Tasks are stored independently of a page session:** once saved, they remain available across notes and page refreshes in the local SQLite database.

## What I would improve with more time

- Add user accounts, authentication and workspace-level access controls.
- Add a retrieval feature so users can ask questions across previously saved notes.
- Add calendar integrations, reminders and recurring tasks.
- Add richer task grouping, drag-and-drop prioritisation and project dashboards.
- Add a proper audit trail for AI suggestions and manual edits.
- Add automated integration tests against a mocked Gemini response and more evaluation examples for ambiguous language.
- Use PostgreSQL and persistent storage for a hosted multi-user deployment.

## API overview

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Check API status and whether the Gemini key is configured. |
| `POST` | `/api/analyze` | Analyse note text and return summary, key points and task suggestions. |
| `GET` | `/api/notes` | List saved notes. |
| `POST` | `/api/notes` | Save a note and the selected extracted tasks. |
| `GET` | `/api/tasks` | List tasks. |
| `POST` | `/api/tasks` | Create a task manually. |
| `PATCH` | `/api/tasks/<id>` | Update task fields or completion status. |
| `DELETE` | `/api/tasks/<id>` | Delete a task. |

## Run backend tests

From the project root:

```bash
cd backend
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
```

These tests cover API health, manual task creation, completion updates, invalid dates and the missing-key response. They do not call Gemini; the three sample-note checks above are the manual AI evaluation.

## Deployment notes

- Deploy the Flask API as a Python web service. Set `GEMINI_API_KEY`, `GEMINI_MODEL`, `CORS_ORIGINS` and, where needed, `DATABASE_PATH` in the hosting provider's environment settings.
- Deploy the `frontend` folder as a static Vite site. Set `VITE_API_BASE_URL` to the backend base URL (no trailing slash) before building.
- Configure `CORS_ORIGINS` on the backend to include the exact deployed frontend origin.
- SQLite data may be lost on hosts with an ephemeral filesystem. Attach persistent storage or switch to PostgreSQL before relying on a hosted deployment.
- Never commit `.env`, API keys, database files or generated secrets.

## Project structure

```text
focusflow-ai/
├── backend/
│   ├── app.py
│   ├── ai_service.py
│   ├── database.py
│   ├── requirements.txt
│   ├── .env.example
│   └── tests/
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── styles.css
│   ├── package.json
│   └── vite.config.js
├── samples/
├── .gitignore
└── README.md
```

## Acknowledgements

Gemini API documentation: [Get started](https://ai.google.dev/gemini-api/docs/get-started) · [Structured output](https://ai.google.dev/gemini-api/docs/structured-output)
