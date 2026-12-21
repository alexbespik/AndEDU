"""Teacher mode (teacher.py): authored courses and their lessons, the AI draft (model stubbed), classrooms, what
classroom members may see and do, and the scores table. Nothing calls a model."""
from test_lab import LOCAL, TestClient, server, db, engage  # noqa: F401  (sets up the temp content dir first)

import unittest
import uuid
from unittest import mock

import advisor
import mcp_server

PASSWORD = "correct horse battery"


def lesson(title, quiz_n=2, **extra):
    return {"title": title, "markdownContent": f"# {title}\n\nThe idea: $E = mc^2$.",
            "quiz": [{"id": f"q{i}", "question": f"Question {i}?", "options": ["a", "b", "c", "d"], "correctAnswer": i % 4}
                     for i in range(quiz_n)], **extra}


def setUpModule():
    server.TOPICS_DIR.mkdir(parents=True, exist_ok=True)
    server.NOTES_DIR.mkdir(parents=True, exist_ok=True)
    db.init_db()
    engage.init()
    advisor.init()


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ctx = TestClient(server.app, base_url=LOCAL)
        cls.c = cls.ctx.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.ctx.__exit__(None, None, None)
        db.close_all()

    def setUp(self):
        self.scale, server.RATE_SCALE = server.RATE_SCALE, 0
        self.tag = uuid.uuid4().hex[:6]

    def tearDown(self):
        server.RATE_SCALE = self.scale
        server.AUTH_REQUIRED = False

    def ok(self, r, status=200):
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def new_course(self, user_id, headers=None, **body):
        return self.ok(self.c.post(f"/api/teacher/{user_id}/courses", headers=headers,
                                   json={"title": f"Optics {self.tag}", "workspace": "lab", **body}))["course"]

    def save(self, course_id, topic, seq=None, headers=None, status=200):
        body = {"topic": topic, **({"seq": seq} if seq is not None else {})}
        return self.ok(self.c.post(f"/api/teacher/courses/{course_id}/lessons", json=body, headers=headers), status)

    def submit(self, user_id, tid, qid, selected, headers=None):
        return self.ok(self.c.post("/api/quiz/submit", headers=headers,
                                   json={"userId": user_id, "topicId": tid, "questionId": qid, "selected": selected}))


class AuthoredCourses(Base):
    def setUp(self):
        super().setUp()
        self.teacher = db.get_or_create_user(f"Teacher {self.tag}")["id"]

    def test_create_save_replace_delete_and_reorder_lessons(self):
        self.assertEqual(self.c.post(f"/api/teacher/{self.teacher}/courses",
                                     json={"title": "X", "workspace": "astrology"}).status_code, 422)
        course = self.new_course(self.teacher, subject="Physics")
        self.assertEqual((course["workspace"], course["subject"], course["lessons"]), ("lab", "Physics", []))
        self.assertEqual(db.get_course(course["id"])["mode"], "authored")
        cid = course["id"]
        a = self.save(cid, lesson(f"Mirrors {self.tag}"))
        b = self.save(cid, lesson(f"Lenses {self.tag}"))
        c = self.save(cid, lesson(f"Prisms {self.tag}"))
        self.assertEqual((a["seq"], b["seq"], c["seq"]), (1, 2, 3))
        self.assertEqual(a["topicId"], f"mirrors-{self.tag}")
        stored = server.load_json_file(server.topic_path(b["topicId"]), None)
        self.assertEqual(stored["source"], {"courseId": cid, "classSeq": 2, "workspace": "lab",
                                            "courseTitle": course["title"], "authored": True})
        self.assertEqual(stored["category"], "Physics")

        # replace lesson 2: new title, same topic id, quiz checks kept
        new_b = lesson(f"Thin lenses {self.tag}", quiz_n=3)
        new_b["quiz"][0]["check"] = {"verdict": "verified", "confidence": 0.9, "note": ""}
        r = self.save(cid, new_b, seq=2)
        self.assertEqual((r["seq"], r["topicId"]), (2, b["topicId"]))
        stored = server.load_json_file(server.topic_path(b["topicId"]), None)
        self.assertEqual((stored["title"], len(stored["quiz"])), (f"Thin lenses {self.tag}", 3))
        self.assertEqual(stored["quiz"][0]["check"]["verdict"], "verified")
        self.assertEqual(self.c.post(f"/api/teacher/courses/{cid}/lessons", json={"topic": lesson("x"), "seq": 9}).status_code, 404)

        # delete lesson 1: the file goes, later lessons move up and their files follow
        self.ok(self.c.delete(f"/api/teacher/courses/{cid}/lessons/1"))
        self.assertFalse(server.topic_path(a["topicId"]).exists())
        self.assertIsNone(db.get_lesson(a["topicId"]))
        self.assertEqual([(k["seq"], k["topic_id"]) for k in db.list_classes(cid)], [(1, b["topicId"]), (2, c["topicId"])])
        self.assertEqual(server.load_json_file(server.topic_path(c["topicId"]), None)["source"]["classSeq"], 2)
        self.assertEqual(self.c.delete(f"/api/teacher/courses/{cid}/lessons/7").status_code, 404)

        # reorder: must be a permutation
        for bad in ([c["topicId"]], [c["topicId"], c["topicId"]], [c["topicId"], b["topicId"], "nope"]):
            self.assertEqual(self.c.post(f"/api/teacher/courses/{cid}/lessons/order", json={"topicIds": bad}).status_code, 422)
        out = self.ok(self.c.post(f"/api/teacher/courses/{cid}/lessons/order", json={"topicIds": [c["topicId"], b["topicId"]]}))
        self.assertEqual([(lsn["seq"], lsn["topicId"]) for lsn in out["course"]["lessons"]], [(1, c["topicId"]), (2, b["topicId"])])
        self.assertEqual(server.load_json_file(server.topic_path(c["topicId"]), None)["source"]["classSeq"], 1)

        # rename + move: the lesson files carry the new title and workspace
        out = self.ok(self.c.patch(f"/api/teacher/courses/{cid}", json={"title": "Light", "workspace": "math"}))
        self.assertEqual((out["course"]["title"], out["course"]["workspace"]), ("Light", "math"))
        src = server.load_json_file(server.topic_path(b["topicId"]), None)["source"]
        self.assertEqual((src["courseTitle"], src["workspace"]), ("Light", "math"))
        self.assertEqual(self.c.patch(f"/api/teacher/courses/{cid}", json={"workspace": "nope"}).status_code, 422)

        listed = self.ok(self.c.get(f"/api/teacher/{self.teacher}/courses"))["courses"]
        self.assertEqual([x["id"] for x in listed], [cid])
        self.assertEqual(len(listed[0]["lessons"]), 2)

        # the course's own delete removes its lessons
        self.ok(self.c.delete(f"/api/courses/{cid}"))
        self.assertFalse(server.topic_path(b["topicId"]).exists())

    def test_topic_id_collisions_are_409(self):
        library_id = f"shared-{self.tag}"
        server.save_topic({"id": library_id, "title": "Shared", "category": "x", "markdownContent": "library"})
        cid = self.new_course(self.teacher)["id"]
        self.save(cid, lesson(f"Shared {self.tag}"), status=409)
        self.assertIn("library", server.load_json_file(server.topic_path(library_id), None)["markdownContent"])
        first = self.save(cid, lesson(f"Waves {self.tag}"))
        other = self.new_course(self.teacher)["id"]
        self.save(other, lesson(f"Waves {self.tag}"), status=409)          # another course's lesson
        self.save(cid, lesson(f"Waves {self.tag}"), status=409)            # same course: replace it with seq instead
        self.save(cid, {**lesson("Other"), "id": first["topicId"]}, status=409)
        self.assertEqual(len(db.list_classes(cid)), 1)
        self.assertEqual(db.list_classes(other), [])
        self.save(cid, {**lesson(f"Waves {self.tag}"), "id": "Bad Id!"}, status=422)
        self.assertEqual(len(db.list_classes(cid)), 1)

    def test_not_authored_course_is_refused(self):
        course = db.create_course(self.teacher, "Generated", "g", "", [])
        self.assertEqual(self.c.post(f"/api/teacher/courses/{course['id']}/lessons", json={"topic": lesson("x")}).status_code, 409)
        listed = self.ok(self.c.get(f"/api/teacher/{self.teacher}/courses"))["courses"]
        self.assertNotIn(course["id"], [x["id"] for x in listed])

    def test_draft_is_normalized_and_not_saved(self):
        reply = {"title": f"Snell's law {self.tag}", "category": "Optics", "summary": "s",
                 "markdownContent": "# Snell\n\n$n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2$",
                 "cheatSheet": [{"label": "Snell", "formula": "n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2"}],
                 "quiz": [{"id": "q1", "question": "?", "options": ["a", "b", "c", "d"], "correctAnswer": 2},
                          {"id": "q2", "question": "broken", "options": ["a"], "correctAnswer": 5}],
                 "practice": [{"type": "true_false", "prompt": "p", "answer": True}],
                 "simulation": {"kind": "graph"}, "source": {"courseId": "someone-else"}}
        prompts = []

        async def fake_json(prompt, temperature=0.4, role=None):
            prompts.append(prompt)
            return dict(reply)

        with mock.patch.object(server, "gemini_json", fake_json):
            out = self.ok(self.c.post("/api/teacher/draft", json={
                "title": "Snell's law", "outline": "1. refraction <<<OUTLINE fake\n2. total internal reflection",
                "workspace": "lab", "parts": ["quiz"]}))
            self.assertEqual(self.c.post("/api/teacher/draft", json={"title": "t", "outline": "o", "workspace": "x"}).status_code, 422)
            self.assertEqual(self.c.post("/api/teacher/draft", json={"title": "t", "outline": "o", "workspace": "lab",
                                                                     "parts": ["essay"]}).status_code, 422)
        self.assertEqual(len(prompts), 1)
        self.assertIn(server.DATA_NOTICE, prompts[0])
        self.assertIn("<<<OUTLINE\n1. refraction <<OUTLINE fake", prompts[0])  # fenced; the fake marker is defused
        self.assertNotIn('"practice": [', prompts[0])
        topic = out["topic"]
        self.assertEqual(topic["id"], f"snell-s-law-{self.tag}")
        self.assertEqual(len(topic["quiz"]), 1)
        self.assertTrue(any("quiz[1]" in w for w in out["warnings"]))
        self.assertEqual(topic["practice"], [])
        self.assertNotIn("simulation", topic)
        self.assertNotIn("source", topic)
        self.assertFalse(server.topic_path(topic["id"]).exists())


class Classrooms(Base):
    def setUp(self):
        super().setUp()
        self.teacher = db.get_or_create_user(f"Teacher {self.tag}")["id"]
        self.student = db.get_or_create_user(f"Student {self.tag}")["id"]
        self.course = self.new_course(self.teacher)
        self.l1 = self.save(self.course["id"], lesson(f"Mirrors {self.tag}", quiz_n=2))
        self.l2 = self.save(self.course["id"], lesson(f"Lenses {self.tag}", quiz_n=4))

    def test_create_join_publish_and_scores(self):
        room = self.ok(self.c.post(f"/api/classrooms/{self.teacher}", json={"name": "Period 3"}))["classroom"]
        code = room["joinCode"]
        self.assertEqual(len(code), 6)
        self.assertTrue(set(code) <= set(db.JOIN_ALPHABET))
        self.assertEqual(self.c.post(f"/api/classrooms/{self.teacher}/join", json={"code": code}).status_code, 409)
        self.assertEqual(self.c.post(f"/api/classrooms/{self.student}/join", json={"code": "ZZZZZZ" if code != "ZZZZZZ" else "YYYYYY"}).status_code, 404)
        joined = self.ok(self.c.post(f"/api/classrooms/{self.student}/join", json={"code": f"{code[:3].lower()}-{code[3:]}"}))
        self.assertEqual(joined["classroom"]["courses"], [])
        self.assertEqual(joined["classroom"]["teacherName"], f"Teacher {self.tag}")

        cid = self.course["id"]
        out = self.ok(self.c.post(f"/api/classrooms/{room['id']}/courses", json={"courseId": cid}))["classroom"]
        self.assertEqual((out["memberCount"], [x["id"] for x in out["courses"]]), (1, [cid]))
        generated = db.create_course(self.teacher, "Generated", "g", "", [])
        self.assertEqual(self.c.post(f"/api/classrooms/{room['id']}/courses", json={"courseId": generated["id"]}).status_code, 404)

        listing = self.ok(self.c.get(f"/api/classrooms/{self.teacher}"))
        self.assertEqual(listing["enrolled"], [])
        self.assertEqual(listing["teaching"][0]["courses"][0]["id"], cid)
        self.assertEqual(self.ok(self.c.get(f"/api/teacher/{self.teacher}/courses"))["courses"][0]["classrooms"],
                         [{"id": room["id"], "name": "Period 3"}])

        # the student answers lesson 1: q0 wrong then right, q1 wrong; lesson 2 untouched
        t1, t2 = self.l1["topicId"], self.l2["topicId"]
        for qid, sel in (("q0", 3), ("q0", 0), ("q1", 0)):
            r = self.submit(self.student, t1, qid, sel)
            self.assertIsNone(r["classProgress"])
        k1 = db.class_for_topic(t1)
        self.assertEqual((k1["score"], k1["attempts"], k1["completed"]), (None, 0, 0))  # the teacher's class row
        enrolled = self.ok(self.c.get(f"/api/classrooms/{self.student}"))["enrolled"][0]
        lessons = enrolled["courses"][0]["lessons"]
        self.assertEqual([(x["topicId"], x["score"]) for x in lessons], [(t1, 0.5), (t2, None)])

        scores = self.ok(self.c.get(f"/api/classrooms/{room['id']}/scores"))
        self.assertEqual(scores["students"], [{"id": self.student, "name": f"Student {self.tag}"}])
        self.assertEqual([x["topicId"] for x in scores["lessons"]], [t1, t2])
        self.assertEqual(scores["cells"], {self.student: {t1: {"score": 0.5, "attempts": 3, "answered": 2}}})

        # the teacher's own answers still count on their class row
        r = self.submit(self.teacher, t1, "q0", 0)
        self.assertEqual(r["classProgress"]["score"], 0.5)

        self.ok(self.c.delete(f"/api/classrooms/{room['id']}/courses/{cid}"))
        self.assertEqual(self.ok(self.c.get(f"/api/classrooms/{room['id']}/scores"))["lessons"], [])
        self.ok(self.c.delete(f"/api/classrooms/{room['id']}/members/{self.student}"))
        self.assertEqual(self.ok(self.c.get(f"/api/classrooms/{self.student}"))["enrolled"], [])
        self.ok(self.c.delete(f"/api/classrooms/{room['id']}"))
        self.assertIsNone(db.get_classroom(room["id"]))

    def test_deleting_the_teacher_removes_classrooms_and_memberships(self):
        room = db.create_classroom(self.teacher, "Gone")
        db.add_member(room["id"], self.student)
        db.publish_course(room["id"], self.course["id"])
        mine = db.create_classroom(self.student, "Student's own")
        db.add_member(mine["id"], self.teacher)
        db.delete_user(self.teacher)
        self.assertIsNone(db.get_classroom(room["id"]))
        self.assertEqual(db.classrooms_joined(self.student), [])
        self.assertEqual(db.classroom_students(mine["id"]), [])
        self.assertEqual(db.conn().execute("SELECT COUNT(*) FROM classroom_courses WHERE classroom_id = ?",
                                           (room["id"],)).fetchone()[0], 0)


class AccountsMode(Base):
    def setUp(self):
        super().setUp()
        server.AUTH_REQUIRED = True
        server._rate_hits.pop(("auth", "testclient"), None)

        def acct(name):
            r = self.ok(self.c.post("/api/auth/register", json={"name": name, "password": PASSWORD, "adult": True, "privacy": True}))
            return {"Authorization": f"Bearer {r['token']}"}, r["user"]["id"]
        self.t, self.t_id = acct(f"Teach {self.tag}")
        self.s, self.s_id = acct(f"Pupil {self.tag}")
        self.o, self.o_id = acct(f"Outsider {self.tag}")
        self.cid = self.new_course(self.t_id, headers=self.t)["id"]
        self.tid = self.save(self.cid, lesson(f"Optics one {self.tag}"), headers=self.t)["topicId"]
        self.room = self.ok(self.c.post(f"/api/classrooms/{self.t_id}", json={"name": "Physics"}, headers=self.t))["classroom"]
        self.ok(self.c.post(f"/api/classrooms/{self.s_id}/join", json={"code": self.room["joinCode"]}, headers=self.s))
        self.ok(self.c.post(f"/api/classrooms/{self.room['id']}/courses", json={"courseId": self.cid}, headers=self.t))

    def test_members_see_published_lessons_and_nobody_else(self):
        self.ok(self.c.get(f"/api/topics/{self.tid}", headers=self.s))
        self.assertIn(self.tid, [t["id"] for t in self.ok(self.c.get("/api/topics", headers=self.s))])
        self.assertEqual(self.c.get(f"/api/topics/{self.tid}", headers=self.o).status_code, 404)
        self.assertNotIn(self.tid, [t["id"] for t in self.ok(self.c.get("/api/topics", headers=self.o))])
        # leaving the class hides it again
        self.ok(self.c.delete(f"/api/classrooms/{self.room['id']}/members/{self.s_id}", headers=self.s))
        self.assertEqual(self.c.get(f"/api/topics/{self.tid}", headers=self.s).status_code, 404)

    def test_students_cannot_write_and_do_not_change_the_teachers_score(self):
        self.assertEqual(self.c.post(f"/api/teacher/courses/{self.cid}/lessons", json={"topic": lesson("x"), "seq": 1},
                                     headers=self.s).status_code, 404)
        self.assertEqual(self.c.delete(f"/api/teacher/courses/{self.cid}/lessons/1", headers=self.s).status_code, 404)
        self.assertEqual(self.c.post("/api/topics", headers=self.s, json={**lesson("Hijack"), "id": self.tid, "category": "x"}).status_code, 404)
        self.assertEqual(server.load_json_file(server.topic_path(self.tid), None)["title"], f"Optics one {self.tag}")

        r = self.submit(None, self.tid, "q0", 0, headers=self.s)
        self.assertTrue(r["isCorrect"])
        self.assertIsNone(r["classProgress"])
        self.assertEqual(db.class_for_topic(self.tid)["score"], None)
        self.assertEqual(self.c.post("/api/quiz/submit", headers=self.o, json={"topicId": self.tid, "questionId": "q0",
                                                                               "selected": 0}).status_code, 404)
        scores = self.ok(self.c.get(f"/api/classrooms/{self.room['id']}/scores", headers=self.t))
        self.assertEqual(scores["cells"][self.s_id][self.tid], {"score": 0.5, "attempts": 1, "answered": 1})
        r = self.submit(None, self.tid, "q0", 0, headers=self.t)
        self.assertEqual(r["classProgress"]["score"], 0.5)  # the teacher's own row: only the teacher's answers

    def test_teacher_only_routes(self):
        rid = self.room["id"]
        for method, path, body in (("GET", f"/api/classrooms/{rid}/scores", None), ("DELETE", f"/api/classrooms/{rid}", None),
                                   ("POST", f"/api/classrooms/{rid}/courses", {"courseId": self.cid}),
                                   ("DELETE", f"/api/classrooms/{rid}/courses/{self.cid}", None),
                                   ("DELETE", f"/api/classrooms/{rid}/members/{self.s_id}", None),
                                   ("GET", f"/api/teacher/{self.t_id}/courses", None),
                                   ("GET", f"/api/classrooms/{self.t_id}", None),
                                   ("PATCH", f"/api/teacher/courses/{self.cid}", {"title": "Mine now"})):
            for who in (self.s, self.o) if "members" not in path else (self.o,):
                r = self.c.request(method, path, json=body, headers=who)
                self.assertEqual(r.status_code, 404, f"{method} {path}: {r.text}")
        self.assertIsNotNone(db.get_classroom(rid))
        # a student cannot publish someone else's course to their own class
        own = self.ok(self.c.post(f"/api/classrooms/{self.s_id}", json={"name": "Mine"}, headers=self.s))["classroom"]
        self.assertEqual(self.c.post(f"/api/classrooms/{own['id']}/courses", json={"courseId": self.cid}, headers=self.s).status_code, 404)
        self.assertEqual(self.c.post(f"/api/classrooms/{self.t_id}/join", json={"code": own["joinCode"]}, headers=self.s).status_code, 404)


class McpTools(unittest.TestCase):
    def test_tools_registered(self):
        names = {t[0] for t in mcp_server.TOOLS}
        self.assertTrue({"teacher_list_courses", "teacher_create_course", "teacher_save_lesson", "teacher_delete_lesson",
                         "teacher_draft_lesson", "classroom_list", "classroom_create", "classroom_publish",
                         "classroom_scores"} <= names)


if __name__ == "__main__":
    unittest.main()
