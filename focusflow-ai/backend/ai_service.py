"""Gemini-powered note analysis with conservative extraction rules."""
from __future__ import annotations

import json
import os
import re
from datetime import date, datetime
from zoneinfo import ZoneInfo
from typing import Any

import requests


class AIServiceError(Exception):
    """Raised when the configured AI provider cannot analyse the notes."""


TASK_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "summary": {"type": "STRING", "description": "A concise summary of the supplied notes."},
        "key_points": {
            "type": "ARRAY",
            "items": {"type": "STRING"},
            "description": "A short list of important decisions or context.",
        },
        "tasks": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "title": {"type": "STRING", "description": "A short, actionable task title."},
                    "description": {"type": "STRING"},
                    "owner": {"type": "STRING", "description": "Person explicitly responsible, or empty string if unclear."},
                    "due_date": {"type": "STRING", "description": "YYYY-MM-DD only when supported by the note; otherwise empty string."},
                    "date_note": {"type": "STRING", "description": "Explain vague timing when a date cannot safely be determined; otherwise empty string."},
                    "priority": {"type": "STRING", "enum": ["low", "medium", "high", "urgent"]},
                    "project": {"type": "STRING", "description": "Project name when clear, otherwise empty string."},
                    "source_excerpt": {"type": "STRING", "description": "A short verbatim excerpt that supports this action item."},
                },
                "required": ["title", "description", "owner", "due_date", "date_note", "priority", "project", "source_excerpt"],
            },
        },
    },
    "required": ["summary", "key_points", "tasks"],
}


def _clean_text(value: Any, limit: int = 500) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def analyse_notes(note_text: str) -> dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise AIServiceError(
            "Gemini is not configured yet. Add GEMINI_API_KEY to backend/.env and restart the backend. "
            "You can create a key in Google AI Studio."
        )

    model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
    api_url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    today = datetime.now(ZoneInfo("Africa/Johannesburg")).date().isoformat()
    system_instruction = (
        "You are FocusFlow, a careful productivity assistant. Extract only actions that the notes actually support. "
        "Do not invent people, commitments, projects, dates, or deadlines. If the owner is not explicit, return an empty owner. "
        "Only return a due_date when the text gives a specific calendar date or an unambiguous relative date (for example, tomorrow); "
        "resolve unambiguous relative dates using the supplied current date. Vague phrases such as 'soon', 'next week', or 'later' "
        "must have an empty due_date and a brief date_note. Never guess a year for an ambiguous date. "
        "Do not turn general ideas or discussion points into committed tasks. Keep source_excerpt short and verbatim. "
        "Choose priority conservatively: urgent/high only when the wording or deadline clearly signals urgency; otherwise medium or low. "
        "Return only data matching the response schema."
    )
    payload = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [{
            "role": "user",
            "parts": [{"text": f"Today's date is {today}. Analyse these notes:\n\n{note_text}"}],
        }],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
            "responseSchema": TASK_SCHEMA,
            "maxOutputTokens": 4096,
        },
    }

    try:
        response = requests.post(
            api_url,
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
            json=payload,
            timeout=45,
        )
        if response.status_code >= 400:
            try:
                detail = response.json().get("error", {}).get("message", "")
            except ValueError:
                detail = ""
            raise AIServiceError(detail or f"Gemini returned HTTP {response.status_code}.")
        body = response.json()
        parts = body.get("candidates", [])[0].get("content", {}).get("parts", [])
        generated_text = "".join(part.get("text", "") for part in parts)
        result = json.loads(generated_text)
    except AIServiceError:
        raise
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError) as exc:
        raise AIServiceError(f"Could not analyse these notes. Please try again. ({exc})") from exc

    if not isinstance(result, dict):
        raise AIServiceError("The AI returned an unexpected response. Please try again.")

    summary = _clean_text(result.get("summary"), 2000)
    key_points = result.get("key_points") if isinstance(result.get("key_points"), list) else []
    tasks = result.get("tasks") if isinstance(result.get("tasks"), list) else []
    cleaned_tasks = []

    # A second validation pass catches common extraction mistakes: a made-up owner,
    # a date not supported by the cited sentence, or a quote not present in the note.
    date_evidence = re.compile(
        r"\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4}|"
        r"\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|"
        r"jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{4}|"
        r"today|tomorrow|day after tomorrow|(?:this|next)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b",
        re.IGNORECASE,
    )
    note_folded = note_text.casefold()

    for item in tasks[:40]:
        if not isinstance(item, dict):
            continue
        due_date = _clean_text(item.get("due_date"), 10)
        # Enforce ISO dates server-side. Invalid or invented-looking values are not saved as deadlines.
        if due_date:
            try:
                date.fromisoformat(due_date)
            except ValueError:
                due_date = ""
        priority = _clean_text(item.get("priority"), 10).lower()
        if priority not in {"low", "medium", "high", "urgent"}:
            priority = "medium"
        title = _clean_text(item.get("title"), 180)
        if not title:
            continue
        source_excerpt = _clean_text(item.get("source_excerpt"), 300)
        owner = _clean_text(item.get("owner"), 120)
        date_note = _clean_text(item.get("date_note"), 240)
        if owner and (owner.casefold() not in note_folded or owner.casefold() not in source_excerpt.casefold()):
            owner = ""
        if due_date and (not source_excerpt or not date_evidence.search(source_excerpt)):
            due_date = ""
            date_note = date_note or "The suggested date was not supported by a clear date in the source text. Please verify it."
        cleaned_tasks.append({
            "title": title,
            "description": _clean_text(item.get("description"), 1000),
            "owner": owner,
            "due_date": due_date,
            "date_note": date_note,
            "priority": priority,
            "project": _clean_text(item.get("project"), 120),
            "source_excerpt": source_excerpt if source_excerpt.casefold() in note_folded else "",
        })

    if not summary:
        raise AIServiceError("The AI did not return a summary. Please try again.")
    return {
        "summary": summary,
        "key_points": [_clean_text(point, 300) for point in key_points[:12] if isinstance(point, str)],
        "tasks": cleaned_tasks,
        "model": model,
    }
