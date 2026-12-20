from __future__ import annotations

import os
from datetime import date
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS

from ai_service import AIServiceError, analyse_notes
from database import db_session, init_db, row_to_dict

load_dotenv(Path(__file__).resolve().parent / ".env")
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 256 * 1024
allowed_origins = [origin.strip() for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if origin.strip()]
CORS(app, resources={r"/api/*": {"origins": allowed_origins}})
init_db()


def error(message: str, status: int = 400):
    return jsonify({"error": message}), status


def clean(value: Any, limit: int = 500) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def valid_due_date(value: str) -> bool:
    if not value:
        return True
    try:
        date.fromisoformat(value)
        return len(value) == 10
    except ValueError:
        return False


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "ai_configured": bool(os.getenv("GEMINI_API_KEY", "").strip())})


@app.post("/api/analyze")
def analyze():
    data = request.get_json(silent=True) or {}
    note_text = clean(data.get("content"), 20000)
    if len(note_text) < 15:
        return error("Add at least 15 characters of notes to analyse.")
    try:
        return jsonify(analyse_notes(note_text))
    except AIServiceError as exc:
        message = str(exc)
        return error(message, 503 if "not configured" in message.lower() else 502)


@app.get("/api/tasks")
def get_tasks():
    with db_session() as conn:
        rows = conn.execute("""
            SELECT tasks.*, notes.title AS note_title
            FROM tasks LEFT JOIN notes ON notes.id = tasks.note_id
            ORDER BY
                CASE WHEN tasks.status = 'done' THEN 1 ELSE 0 END,
                CASE WHEN tasks.due_date = '' THEN 1 ELSE 0 END,
                tasks.due_date ASC,
                CASE tasks.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                tasks.created_at DESC
        """).fetchall()
    return jsonify([row_to_dict(row) for row in rows])


@app.get("/api/notes")
def get_notes():
    with db_session() as conn:
        rows = conn.execute("""
            SELECT notes.*, COUNT(tasks.id) AS task_count
            FROM notes LEFT JOIN tasks ON tasks.note_id = notes.id
            GROUP BY notes.id ORDER BY notes.created_at DESC LIMIT 30
        """).fetchall()
    return jsonify([row_to_dict(row) for row in rows])


@app.post("/api/notes")
def save_note():
    data = request.get_json(silent=True) or {}
    title = clean(data.get("title"), 140) or "Untitled note"
    content = clean(data.get("content"), 20000)
    summary = clean(data.get("summary"), 2000)
    tasks = data.get("tasks", [])
    if not content or not summary:
        return error("A note and its AI summary are required.")
    if not isinstance(tasks, list) or len(tasks) > 40:
        return error("The task list is invalid.")

    with db_session() as conn:
        cursor = conn.execute(
            "INSERT INTO notes (title, content, summary) VALUES (?, ?, ?)",
            (title, content, summary),
        )
        note_id = cursor.lastrowid
        for item in tasks:
            if not isinstance(item, dict):
                continue
            task_title = clean(item.get("title"), 180)
            if not task_title:
                continue
            due_date = clean(item.get("due_date"), 10)
            if not valid_due_date(due_date):
                due_date = ""
            priority = clean(item.get("priority"), 10).lower()
            if priority not in {"low", "medium", "high", "urgent"}:
                priority = "medium"
            conn.execute("""
                INSERT INTO tasks
                (note_id, title, description, owner, due_date, date_note, priority, project, source_excerpt)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                note_id, task_title, clean(item.get("description"), 1000), clean(item.get("owner"), 120),
                due_date, clean(item.get("date_note"), 240), priority,
                clean(item.get("project"), 120), clean(item.get("source_excerpt"), 300),
            ))
    return jsonify({"id": note_id, "message": "Note and selected tasks saved."}), 201


@app.post("/api/tasks")
def create_task():
    data = request.get_json(silent=True) or {}
    title = clean(data.get("title"), 180)
    if not title:
        return error("A task title is required.")
    due_date = clean(data.get("due_date"), 10)
    if not valid_due_date(due_date):
        return error("Use a valid date.")
    priority = clean(data.get("priority", "medium"), 10).lower()
    if priority not in {"low", "medium", "high", "urgent"}:
        return error("Choose a valid priority.")
    with db_session() as conn:
        cursor = conn.execute("""
            INSERT INTO tasks (title, description, owner, due_date, priority, project)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (title, clean(data.get("description"), 1000), clean(data.get("owner"), 120), due_date,
              priority, clean(data.get("project"), 120)))
        task_id = cursor.lastrowid
    return jsonify({"id": task_id, "message": "Task created."}), 201


@app.patch("/api/tasks/<int:task_id>")
def update_task(task_id: int):
    data = request.get_json(silent=True) or {}
    allowed = {"title", "description", "owner", "due_date", "date_note", "priority", "project", "status"}
    updates = {key: value for key, value in data.items() if key in allowed}
    if not updates:
        return error("No valid task fields were provided.")
    if "title" in updates:
        updates["title"] = clean(updates["title"], 180)
        if not updates["title"]:
            return error("A task title cannot be empty.")
    if "due_date" in updates:
        updates["due_date"] = clean(updates["due_date"], 10)
        if not valid_due_date(updates["due_date"]):
            return error("Use a valid date.")
    if "priority" in updates:
        updates["priority"] = clean(updates["priority"], 10).lower()
        if updates["priority"] not in {"low", "medium", "high", "urgent"}:
            return error("Choose a valid priority.")
    if "status" in updates and updates["status"] not in {"todo", "done"}:
        return error("Choose a valid task status.")
    for key in {"description", "owner", "date_note", "project"} & updates.keys():
        updates[key] = clean(updates[key], 1000 if key == "description" else 240)
    updates["updated_at"] = "now"
    assignments = ", ".join(f"{key} = ?" if key != "updated_at" else "updated_at = datetime('now')" for key in updates)
    values = [value for key, value in updates.items() if key != "updated_at"]
    with db_session() as conn:
        cursor = conn.execute(f"UPDATE tasks SET {assignments} WHERE id = ?", (*values, task_id))
        if cursor.rowcount == 0:
            return error("Task not found.", 404)
    return jsonify({"message": "Task updated."})


@app.delete("/api/tasks/<int:task_id>")
def delete_task(task_id: int):
    with db_session() as conn:
        cursor = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        if cursor.rowcount == 0:
            return error("Task not found.", 404)
    return jsonify({"message": "Task deleted."})


@app.errorhandler(413)
def too_large(_exc):
    return error("The request is too large. Keep notes under 20,000 characters.", 413)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=os.getenv("FLASK_DEBUG") == "1")
