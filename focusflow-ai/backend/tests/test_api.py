import os
import tempfile
import unittest
from pathlib import Path


class FocusFlowAPITests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        os.environ["DATABASE_PATH"] = str(Path(self.temp_dir.name) / "test.db")
        os.environ.pop("GEMINI_API_KEY", None)
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        import app as app_module
        app_module.init_db()
        self.app_module = app_module
        self.client = app_module.app.test_client()

    def tearDown(self):
        self.temp_dir.cleanup()
        os.environ.pop("DATABASE_PATH", None)

    def test_health_reports_ai_configuration(self):
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.get_json()["ai_configured"])

    def test_manual_task_can_be_created_and_completed(self):
        created = self.client.post("/api/tasks", json={"title": "Prepare project demo", "priority": "high"})
        self.assertEqual(created.status_code, 201)
        task_id = created.get_json()["id"]
        updated = self.client.patch(f"/api/tasks/{task_id}", json={"status": "done"})
        self.assertEqual(updated.status_code, 200)
        tasks = self.client.get("/api/tasks").get_json()
        self.assertEqual(tasks[0]["status"], "done")

    def test_invalid_due_date_is_rejected(self):
        response = self.client.post("/api/tasks", json={"title": "Test", "due_date": "next Friday"})
        self.assertEqual(response.status_code, 400)

    def test_analyse_explains_missing_api_key(self):
        response = self.client.post("/api/analyze", json={"content": "This is a long enough note to test the API."})
        self.assertEqual(response.status_code, 503)
        self.assertIn("GEMINI_API_KEY", response.get_json()["error"])


if __name__ == "__main__":
    unittest.main()
