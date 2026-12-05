import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import URLError

import app as readable
import pymupdf


class ReadAbleApiTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_database = readable.DATABASE
        readable.DATABASE = Path(self.temp_dir.name) / "test.db"
        readable.app.config.update(TESTING=True, SECRET_KEY="test-secret")
        readable.init_db()
        self.client = readable.app.test_client()
        self.index_document_patch = patch.object(
            readable, "index_document", return_value=1
        )
        self.index_document_mock = self.index_document_patch.start()
        self.addCleanup(self.index_document_patch.stop)
        self.delete_document_patch = patch.object(
            readable, "delete_document_chunks", return_value=1
        )
        self.delete_document_mock = self.delete_document_patch.start()
        self.addCleanup(self.delete_document_patch.stop)

    def tearDown(self):
        readable.DATABASE = self.original_database
        self.temp_dir.cleanup()

    def signup(self, email="student@example.com", name="Student"):
        return self.client.post(
            "/api/signup",
            json={"name": name, "email": email, "password": "secure-pass-123"},
        )

    def test_auth_and_home_pages_render_with_existing_assets(self):
        login_page = self.client.get("/login")
        self.assertIn(b"Sign in to continue reading your way", login_page.data)
        self.assertIn(b"class=\"signup-layout\"", login_page.data)
        signup_page = self.client.get("/signup")
        self.assertIn(b"Create your account", signup_page.data)
        self.assertIn(b"class=\"signup-layout\"", signup_page.data)
        self.assertEqual(self.client.get("/signup").status_code, 200)
        asset = self.client.get("/static/css/app.css")
        self.assertEqual(asset.status_code, 200)
        asset.close()
        self.signup()
        home = self.client.get("/home")
        self.assertEqual(home.status_code, 200)
        self.assertIn(b"Welcome back, Student", home.data)
        self.assertIn(b"Drop your PDF here", home.data)
        self.assertIn(b"Focus Reader", home.data)

    def test_start_flow_defaults_to_signup_and_logout_returns_there(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/signup")
        self.assertEqual(self.client.get("/reader?id=1").headers["Location"], "/signup")
        self.signup()
        self.assertEqual(self.client.get("/").headers["Location"], "/home")
        logout = self.client.post("/api/logout")
        self.assertEqual(logout.get_json()["redirect"], "/signup")
        self.assertEqual(self.client.get("/").headers["Location"], "/signup")

    def test_authentication_and_password_hashing(self):
        self.assertEqual(self.client.get("/home").status_code, 302)
        self.assertEqual(self.client.get("/reader?id=1").status_code, 302)
        self.assertEqual(self.client.get("/api/materials").status_code, 401)
        response = self.signup()
        self.assertEqual(response.status_code, 201)
        with readable.get_db() as db:
            user = db.execute("SELECT password_hash FROM users").fetchone()
        self.assertNotEqual(user["password_hash"], "secure-pass-123")
        self.assertTrue(readable.check_password_hash(user["password_hash"], "secure-pass-123"))
        self.assertEqual(self.signup().status_code, 409)
        self.client.post("/api/logout")
        self.assertEqual(self.client.post(
            "/api/login",
            json={"identity": "student@example.com", "password": "wrong-password"},
        ).status_code, 401)
        self.assertEqual(self.client.post(
            "/api/login",
            json={"identity": "student@example.com", "password": "secure-pass-123"},
        ).status_code, 200)

    def test_materials_are_owned_by_the_signed_in_student(self):
        self.assertEqual(self.signup().status_code, 201)
        created = self.client.post(
            "/api/materials/text",
            json={"title": "Biology", "text": "Plants use sunlight.\n\nThis is another paragraph."},
        )
        self.assertEqual(created.status_code, 201)
        material_id = created.get_json()["id"]
        reader = self.client.get("/reader?id=" + str(material_id))
        self.assertEqual(reader.status_code, 200)
        self.assertIn(b'class="summary-panel"', reader.data)
        self.assertIn(b"AI Summary", reader.data)
        self.assertIn(b'data-summary-mode="short"', reader.data)
        self.assertIn(b'data-summary-mode="detailed"', reader.data)
        self.assertIn(b'data-summary-mode="key_points"', reader.data)
        self.assertIn(b'data-summary-mode="simplify"', reader.data)
        self.assertIn(b'id="generate-summary"', reader.data)
        self.assertNotIn(b'id="ask-ai-form"', reader.data)
        self.assertNotIn(b"Type a question about what you are reading", reader.data)
        self.assertNotIn(b">Ask AI<", reader.data)
        self.assertIn(b'class="reader-chat-launcher"', reader.data)
        self.assertIn(b"Ask Read Mate AI", reader.data)
        self.assertIn(b"Hello! I'm your Read Mate AI assistant.", reader.data)
        reader.close()
        self.assertIn("Plants use sunlight", self.client.get(
            "/api/materials/" + str(material_id)
        ).get_json()["text"])
        self.client.post("/api/logout")
        self.signup("other@example.com", "Other Student")
        self.assertEqual(self.client.get("/api/materials/" + str(material_id)).status_code, 404)

    def test_reader_chat_uses_owned_document_context_and_page_session_history(self):
        self.signup()
        material = self.client.post(
            "/api/materials/text",
            json={"title": "Moon phases", "text": "The Moon reflects sunlight. It orbits Earth."},
        ).get_json()
        chunks = [{
            "text": "The Moon reflects sunlight. It orbits Earth.",
            "page_number": 1,
            "title": "Moon phases",
        }]
        with patch.object(readable, "retrieve_chunks", return_value=chunks) as retrieve:
            with patch.object(
                readable,
                "generate_answer",
                return_value={
                    "answer": "The Moon reflects sunlight toward Earth.",
                    "sources": ["Moon phases, page 1"],
                },
            ) as generate:
                response = self.client.post(
                    "/api/chat",
                    json={
                        "material_id": material["id"],
                        "message": "Why can I see the Moon?",
                        "history": [
                            {"role": "user", "content": "What does the Moon do?"},
                            {"role": "assistant", "content": "It reflects sunlight."},
                        ],
                    },
                )

        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(response.get_json()["success"], True)
        self.assertIn("reflects sunlight", response.get_json()["answer"])
        self.assertEqual(
            retrieve.call_args.args,
            ("Why can I see the Moon?", 1, material["id"]),
        )
        self.assertIn("Conversation history:", generate.call_args.args[0])
        self.assertEqual(generate.call_args.args[1], chunks)
        self.assertEqual(response.get_json()["sources"], ["Moon phases, page 1"])
        with readable.get_db() as db:
            self.assertEqual(
                db.execute("SELECT COUNT(*) FROM chat_conversations").fetchone()[0],
                0,
            )

        with patch.object(readable, "retrieve_chunks", return_value=chunks):
            with patch.object(
                readable,
                "generate_answer",
                return_value={"answer": "The Moon reflects sunlight.", "sources": []},
            ):
                alias = self.client.post(
                    "/api/materials/{}/chat".format(material["id"]),
                    json={"message": "Why can I see the Moon?"},
                )
        self.assertEqual(alias.status_code, 200)
        self.assertEqual(alias.get_json()["success"], True)
        self.assertIn("answer", alias.get_json())

        self.assertEqual(
            self.client.post(
                "/api/chat",
                json={
                    "material_id": material["id"],
                    "message": "Hi",
                    "history": [{"role": "assistant", "content": "Hello"}],
                },
            ).status_code,
            400,
        )
        self.client.post("/api/logout")
        self.signup("other@example.com", "Other Student")
        with patch.object(readable, "retrieve_chunks") as retrieve:
            with patch.object(readable, "generate_answer") as generate:
                denied = self.client.post(
                    "/api/materials/{}/chat".format(material["id"]),
                    json={"message": "Tell me about the Moon."},
                )
        self.assertEqual(denied.status_code, 404)
        retrieve.assert_not_called()
        generate.assert_not_called()

    def test_reader_chat_requires_login_and_reports_rag_errors(self):
        self.assertEqual(
            self.client.post("/api/chat", json={"material_id": 1, "message": "Hello"}).status_code,
            401,
        )
        self.signup()
        material = self.client.post(
            "/api/materials/text", json={"text": "A short reading."}
        ).get_json()
        path = "/api/materials/{}/chat".format(material["id"])
        self.assertEqual(self.client.post(path, json={"message": " "}).status_code, 400)
        wrong_method = self.client.get("/api/chat")
        self.assertEqual(wrong_method.status_code, 405)
        self.assertEqual(wrong_method.get_json()["success"], False)
        empty_message = self.client.post(
            "/api/chat", json={"material_id": material["id"], "message": ""}
        )
        self.assertEqual(empty_message.status_code, 400)
        self.assertEqual(empty_message.get_json()["success"], False)
        self.assertEqual(
            self.client.post(path, json={"message": "Hello", "history": [{"role": "nope"}]}).status_code,
            400,
        )
        with patch.object(readable, "retrieve_chunks", return_value=[]):
            with patch.object(
                readable,
                "generate_answer",
                side_effect=readable.OllamaError("Could not reach Ollama."),
            ):
                response = self.client.post(path, json={"message": "Explain the reading."})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.get_json()["success"], False)
        self.assertIn("Ollama", response.get_json()["error"])
        with patch.object(
            readable,
            "retrieve_chunks",
            side_effect=readable.EmbeddingError("Could not create an embedding."),
        ):
            empty_response = self.client.post(
                "/api/chat",
                json={"material_id": material["id"], "message": "Explain the reading."},
            )
        self.assertEqual(empty_response.status_code, 503)
        self.assertEqual(empty_response.get_json()["success"], False)
        self.assertIn("embedding", empty_response.get_json()["error"])

    def test_reader_chat_returns_json_for_unhandled_server_errors(self):
        self.signup()
        material = self.client.post(
            "/api/materials/text", json={"text": "A short reading."}
        ).get_json()
        path = "/api/chat"
        original_propagation = readable.app.config.get("PROPAGATE_EXCEPTIONS")
        readable.app.config["PROPAGATE_EXCEPTIONS"] = False
        try:
            with patch.object(
                readable,
                "retrieve_chunks",
                side_effect=RuntimeError("test backend failure"),
            ):
                response = self.client.post(
                    path,
                    json={"material_id": material["id"], "message": "Explain this."},
                )
        finally:
            readable.app.config["PROPAGATE_EXCEPTIONS"] = original_propagation

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.get_json()["success"], False)
        self.assertIn("server error", response.get_json()["error"])

    def test_profiles_save_settings_and_reject_invalid_values(self):
        self.signup()
        profiles = self.client.get("/api/profiles").get_json()
        focus = next(profile for profile in profiles if profile["name"] == "Focus Reader")
        result = self.client.put(
            "/api/profiles/" + str(focus["id"]),
            json={"settings": {"font_size": 28, "line_spacing": 2.2}},
        )
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.get_json()["settings"]["font_size"], 28)
        rejected = self.client.put(
            "/api/profiles/" + str(focus["id"]),
            json={"settings": {"font_size": 100}},
        )
        self.assertEqual(rejected.status_code, 400)
        self.assertEqual(self.client.delete("/api/profiles/" + str(focus["id"])).status_code, 400)

    def test_invalid_pdf_upload_is_rejected(self):
        self.signup()
        response = self.client.post(
            "/api/materials/upload",
            data={"file": (io.BytesIO(b"not a PDF"), "notes.pdf")},
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("valid PDF", response.get_json()["error"])

    def test_pasted_text_is_indexed_on_page_one_and_index_failure_rolls_back(self):
        self.signup()
        with patch.object(readable, "index_document", return_value=1) as index:
            created = self.client.post(
                "/api/materials/text",
                json={"title": "Pasted lesson", "text": "Pasted content on page one."},
            )
        self.assertEqual(created.status_code, 201, created.get_json())
        material_id = created.get_json()["id"]
        index.assert_called_once_with(
            1,
            material_id,
            "Pasted lesson",
            "Pasted content on page one.",
            page_texts=["Pasted content on page one."],
        )

        with patch.object(
            readable,
            "index_document",
            side_effect=readable.EmbeddingError("embedding failed"),
        ):
            failed = self.client.post(
                "/api/materials/text",
                json={"title": "Failed lesson", "text": "This should not remain."},
            )
        self.assertEqual(failed.status_code, 503)
        self.assertIn("embeddings", failed.get_json()["error"])
        remaining = self.client.get("/api/materials").get_json()
        self.assertEqual([item["id"] for item in remaining], [material_id])

    def test_document_delete_removes_vectors_for_owned_document_only(self):
        self.signup()
        material = self.client.post(
            "/api/materials/text",
            json={"title": "Private notes", "text": "Private document text."},
        ).get_json()
        with patch.object(readable, "delete_document_chunks", return_value=2) as delete:
            deleted = self.client.delete(
                "/api/materials/{}".format(material["id"])
            )
        self.assertEqual(deleted.status_code, 200)
        delete.assert_called_once_with(1, material["id"])
        self.assertEqual(
            self.client.get("/api/materials/{}".format(material["id"])).status_code,
            404,
        )

        retained = self.client.post(
            "/api/materials/text",
            json={"title": "Retained notes", "text": "Keep this row if cleanup fails."},
        ).get_json()
        with patch.object(
            readable,
            "delete_document_chunks",
            side_effect=readable.RagError("cleanup failed"),
        ):
            cleanup_failure = self.client.delete(
                "/api/materials/{}".format(retained["id"])
            )
        self.assertEqual(cleanup_failure.status_code, 502)
        self.assertEqual(
            self.client.get("/api/materials/{}".format(retained["id"])).status_code,
            200,
        )

    def test_pdf_text_is_extracted_and_stored(self):
        self.signup()
        document = pymupdf.open()
        document.new_page().insert_text((50, 50), "Extracted PDF words on page one")
        document.new_page().insert_text((50, 50), "Extracted PDF words on page two")
        pdf = document.tobytes()
        document.close()

        with patch.object(readable, "index_document", return_value=2) as index:
            response = self.client.post(
                "/api/materials/upload",
                data={"file": (io.BytesIO(pdf), "lesson.pdf")},
                content_type="multipart/form-data",
            )
        self.assertEqual(response.status_code, 201, response.get_json())
        self.assertIn("page one", response.get_json()["text"])
        self.assertIn("page two", response.get_json()["text"])
        self.assertFalse(response.get_json()["ocr_used"])
        self.assertEqual(response.get_json()["language"], "en-IN")
        index_args = index.call_args.args
        self.assertEqual(index_args[0], 1)
        self.assertEqual(index_args[1], response.get_json()["id"])
        self.assertEqual(index_args[2], "lesson")
        self.assertIn("page one", index_args[3])
        self.assertEqual(len(index.call_args.kwargs["page_texts"]), 2)
        self.assertIn("page one", index.call_args.kwargs["page_texts"][0])
        self.assertIn("page two", index.call_args.kwargs["page_texts"][1])
        stored = self.client.get("/api/materials/" + str(response.get_json()["id"]))
        self.assertEqual(stored.get_json()["file_name"], "lesson.pdf")
        self.assertFalse(stored.get_json()["ocr_used"])

    def test_material_language_detection_preserves_hindi_punjabi_and_mixed_unicode(self):
        self.signup()
        samples = [
            (
                "Hindi",
                "यह पौधों में प्रकाश संश्लेषण की प्रक्रिया है। "
                "यह सूर्य के प्रकाश से ऊर्जा बनाती है। " * 3,
                "hi-IN",
            ),
            (
                "Punjabi",
                "ਪੌਦੇ ਸੂਰਜ ਦੀ ਰੌਸ਼ਨੀ ਨਾਲ ਭੋਜਨ ਬਣਾਉਂਦੇ ਹਨ। "
                "ਇਹ ਪ੍ਰਕਿਰਿਆ ਪੌਦਿਆਂ ਲਈ ਮਹੱਤਵਪੂਰਨ ਹੈ। " * 3,
                "pa-IN",
            ),
            (
                "Marathi",
                "वनस्पती सूर्यप्रकाशाच्या साहाय्याने अन्न तयार करतात। "
                "ही प्रक्रिया वनस्पतींच्या वाढीसाठी महत्त्वाची आहे। " * 3,
                "mr-IN",
            ),
            (
                "Nepali",
                "बिरुवाहरू सूर्यको प्रकाशबाट ऊर्जा प्राप्त गर्छन्। "
                "यो प्रक्रिया बिरुवाहरूका लागि महत्त्वपूर्ण छ। " * 3,
                "ne-NP",
            ),
        ]
        mixed = (
            "Plants use sunlight to make food.\n\n"
            "ਪੌਦੇ ਸੂਰਜ ਦੀ ਰੌਸ਼ਨੀ ਨਾਲ ਭੋਜਨ ਬਣਾਉਂਦੇ ਹਨ।"
        )
        for title, text, language in samples + [("Mixed", mixed, "pa-IN")]:
            with self.subTest(title=title):
                created = self.client.post(
                    "/api/materials/text", json={"title": title, "text": text}
                )
                self.assertEqual(created.status_code, 201, created.get_json())
                material = self.client.get(
                    "/api/materials/" + str(created.get_json()["id"])
                ).get_json()
                self.assertEqual(material["text"], text.strip())
                self.assertEqual(material["language"], language)

    def test_scanned_pdf_ocr_is_recorded_and_missing_tesseract_is_reported(self):
        self.signup()
        document = pymupdf.open()
        document.new_page()
        pdf = document.tobytes()
        document.close()

        with patch.object(
            readable,
            "extract_pdf_page_text",
            return_value=("यह स्कैन किया गया पाठ है।", True),
        ):
            uploaded = self.client.post(
                "/api/materials/upload",
                data={"file": (io.BytesIO(pdf), "scanned.pdf")},
                content_type="multipart/form-data",
            )
        self.assertEqual(uploaded.status_code, 201, uploaded.get_json())
        self.assertTrue(uploaded.get_json()["ocr_used"])
        self.assertEqual(uploaded.get_json()["language"], "hi-IN")
        stored = self.client.get(
            "/api/materials/" + str(uploaded.get_json()["id"])
        ).get_json()
        self.assertTrue(stored["ocr_used"])
        self.assertEqual(stored["text"], "यह स्कैन किया गया पाठ है।")

        with patch.object(
            readable, "extract_pdf_page_text", side_effect=RuntimeError("Tesseract missing")
        ):
            unavailable = self.client.post(
                "/api/materials/upload",
                data={"file": (io.BytesIO(pdf), "unavailable.pdf")},
                content_type="multipart/form-data",
            )
        self.assertEqual(unavailable.status_code, 503)
        self.assertIn("OCR is not ready", unavailable.get_json()["error"])
        with patch.object(readable, "extract_pdf_page_text", return_value=("", True)):
            unrecognized = self.client.post(
                "/api/materials/upload",
                data={"file": (io.BytesIO(pdf), "unrecognized.pdf")},
                content_type="multipart/form-data",
            )
        self.assertEqual(unrecognized.status_code, 422)
        self.assertIn("could not recognize", unrecognized.get_json()["error"])

    def test_summary_sends_owned_material_to_gemini_without_exposing_key(self):
        self.signup()
        material = self.client.post(
            "/api/materials/text",
            json={"title": "Photosynthesis", "text": "Plants use sunlight to make food."},
        ).get_json()
        gemini_response = io.BytesIO(json.dumps({
            "candidates": [{
                "content": {
                    "parts": [{"text": "- Plants use sunlight.\n- Plants make food."}]
                }
            }]
        }).encode("utf-8"))
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}):
            with patch.object(readable, "urlopen", return_value=gemini_response) as send:
                response = self.client.post(
                    "/api/materials/{}/summary".format(material["id"]),
                    json={"mode": "key_points"},
                )

        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(response.get_json()["mode"], "key_points")
        self.assertIn("Plants use sunlight", response.get_json()["summary"])
        self.assertNotIn("test-key", response.get_data(as_text=True))
        request = send.call_args.args[0]
        self.assertIn("/models/gemini-3.5-flash-lite:generateContent", request.full_url)
        self.assertEqual(request.get_header("X-goog-api-key"), "test-key")
        prompt = json.loads(request.data)["contents"][0]["parts"][0]["text"]
        self.assertIn("Plants use sunlight to make food.", prompt)
        self.assertNotIn("test-key", prompt)

    def test_chat_page_and_api_require_authentication(self):
        response = self.client.get("/chat")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/signup")
        self.assertEqual(self.client.get("/api/chats").status_code, 401)
        self.assertEqual(
            self.client.post("/api/chats/messages", json={"message": "Hello"}).status_code,
            401,
        )

        self.signup()
        response = self.client.get("/chat")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"AI Chat", response.data)
        self.assertIn(b"New chat", response.data)
        self.assertNotIn(b"GEMINI_API_KEY", response.data)

    def test_chat_saves_followups_and_sends_only_conversation_history(self):
        self.signup()
        responses = [
            io.BytesIO(json.dumps({
                "candidates": [{
                    "content": {"parts": [{"text": "A variable stores a value."}]}
                }]
            }).encode("utf-8")),
            io.BytesIO(json.dumps({
                "candidates": [{
                    "content": {"parts": [{"text": "For example, age could store 12."}]}
                }]
            }).encode("utf-8")),
        ]
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}):
            with patch.object(readable, "urlopen", side_effect=responses) as send:
                first = self.client.post(
                    "/api/chats/messages",
                    json={"message": "What is a variable in programming?"},
                )
                conversation_id = first.get_json()["conversation_id"]
                second = self.client.post(
                    "/api/chats/messages",
                    json={
                        "conversation_id": conversation_id,
                        "message": "Can you give me an example?",
                    },
                )

        self.assertEqual(first.status_code, 201, first.get_json())
        self.assertEqual(second.status_code, 201, second.get_json())
        self.assertEqual(len(second.get_json()["messages"]), 2)
        self.assertEqual(second.get_json()["messages"][1]["role"], "assistant")
        first_request = json.loads(send.call_args_list[0].args[0].data)
        followup_request = json.loads(send.call_args_list[1].args[0].data)
        self.assertEqual(
            first_request["contents"],
            [{"role": "user", "parts": [{"text": "What is a variable in programming?"}]}],
        )
        self.assertEqual(
            [item["role"] for item in followup_request["contents"]],
            ["user", "model", "user"],
        )
        self.assertIn("A variable stores a value.", followup_request["contents"][1]["parts"][0]["text"])
        self.assertIn("systemInstruction", followup_request)
        self.assertEqual(send.call_args_list[0].args[0].get_header("X-goog-api-key"), "test-key")
        self.assertNotIn("test-key", first.get_data(as_text=True))

        chats = self.client.get("/api/chats").get_json()
        self.assertEqual(len(chats), 1)
        thread = self.client.get("/api/chats/{}".format(conversation_id))
        self.assertEqual(thread.status_code, 200)
        self.assertEqual(len(thread.get_json()["messages"]), 4)

        self.client.post("/api/logout")
        self.signup("other@example.com", "Other Student")
        self.assertEqual(self.client.get("/api/chats").get_json(), [])
        self.assertEqual(self.client.get("/api/chats/{}".format(conversation_id)).status_code, 404)
        with patch.object(readable, "urlopen") as send:
            denied = self.client.post(
                "/api/chats/messages",
                json={"conversation_id": conversation_id, "message": "More, please."},
            )
        self.assertEqual(denied.status_code, 404)
        send.assert_not_called()

    def test_chat_validates_messages_and_does_not_save_failed_requests(self):
        self.signup()
        self.assertEqual(
            self.client.post("/api/chats/messages", json={"message": "  "}).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/chats/messages",
                json={"message": "x" * (readable.MAX_CHAT_MESSAGE_CHARS + 1)},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/chats/messages",
                json={"conversation_id": True, "message": "Hello"},
            ).status_code,
            400,
        )
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            missing_key = self.client.post(
                "/api/chats/messages", json={"message": "A question"}
            )
        self.assertEqual(missing_key.status_code, 503)
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}):
            with patch.object(readable, "urlopen", side_effect=URLError("offline")):
                failed = self.client.post(
                    "/api/chats/messages", json={"message": "A question"}
                )
        self.assertEqual(failed.status_code, 502)
        self.assertEqual(self.client.get("/api/chats").get_json(), [])

    def test_simplify_and_ask_ai_use_the_owned_document(self):
        self.signup()
        material = self.client.post(
            "/api/materials/text",
            json={"title": "Photosynthesis", "text": "Plants use sunlight to make food."},
        ).get_json()
        gemini_response = io.BytesIO(json.dumps({
            "candidates": [{
                "content": {"parts": [{"text": "Plants make their own food using sunlight."}]}
            }]
        }).encode("utf-8"))
        path = "/api/materials/{}/summary".format(material["id"])
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}):
            with patch.object(readable, "urlopen", return_value=gemini_response) as send:
                simplified = self.client.post(path, json={"mode": "simplify"})
        chunks = [{
            "text": "Plants use sunlight to make food.",
            "page_number": 1,
            "title": "Photosynthesis",
        }]
        with patch.object(readable, "retrieve_chunks", return_value=chunks):
            with patch.object(
                readable,
                "generate_answer",
                return_value={
                    "answer": "Sunlight provides the energy.",
                    "sources": ["Photosynthesis, page 1"],
                },
            ):
                answer = self.client.post(
                    "/api/materials/{}/ask".format(material["id"]),
                    json={"question": "What does sunlight provide?"},
                )

        self.assertEqual(simplified.status_code, 200, simplified.get_json())
        self.assertEqual(simplified.get_json()["mode"], "simplify")
        self.assertIn("Plants make their own food", simplified.get_json()["summary"])
        self.assertEqual(answer.status_code, 200, answer.get_json())
        self.assertIn("Sunlight provides", answer.get_json()["answer"])
        simplify_prompt = json.loads(send.call_args_list[0].args[0].data)["contents"][0]["parts"][0]["text"]
        self.assertIn("Plants use sunlight to make food.", simplify_prompt)
        self.assertEqual(answer.get_json()["sources"], ["Photosynthesis, page 1"])

        self.assertEqual(
            self.client.post("/api/materials/{}/ask".format(material["id"]),
                             json={"question": "   "}).status_code,
            400,
        )
        self.client.post("/api/logout")
        self.signup("other@example.com", "Other Student")
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}):
            with patch.object(readable, "urlopen") as send:
                denied = self.client.post(
                    "/api/materials/{}/ask".format(material["id"]),
                    json={"question": "What is photosynthesis?"},
                )
        self.assertEqual(denied.status_code, 404)
        send.assert_not_called()

    def test_summary_requires_login_ownership_configuration_and_valid_mode(self):
        self.assertEqual(self.client.post("/api/materials/1/summary").status_code, 401)
        self.signup()
        material = self.client.post(
            "/api/materials/text", json={"text": "A private lesson."}
        ).get_json()
        path = "/api/materials/{}/summary".format(material["id"])
        self.assertEqual(
            self.client.post(path, json={"mode": "unknown"}).status_code, 400
        )
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            missing_key = self.client.post(path, json={"mode": "short"})
        self.assertEqual(missing_key.status_code, 503)
        with patch.dict(
            os.environ, {"GEMINI_API_KEY": "PASTE_YOUR_GEMINI_API_KEY_HERE"}
        ):
            with patch.object(readable, "urlopen") as send:
                placeholder_key = self.client.post(path, json={"mode": "short"})
        self.assertEqual(placeholder_key.status_code, 503)
        send.assert_not_called()
        self.client.post("/api/logout")
        self.signup("other@example.com", "Other Student")
        with patch.object(readable, "urlopen") as send:
            missing_material = self.client.post(path, json={"mode": "short"})
        self.assertEqual(missing_material.status_code, 404)
        send.assert_not_called()

    def test_summary_reports_upstream_failure(self):
        self.signup()
        material = self.client.post(
            "/api/materials/text", json={"text": "A short lesson."}
        ).get_json()
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}):
            with patch.object(readable, "urlopen", side_effect=URLError("offline")):
                response = self.client.post(
                    "/api/materials/{}/summary".format(material["id"]),
                    json={"mode": "short"},
                )
        self.assertEqual(response.status_code, 502)
        self.assertIn("Could not reach", response.get_json()["error"])


if __name__ == "__main__":
    unittest.main()
