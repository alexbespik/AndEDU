"""Teacher mode tools for the &.edu MCP server: authored courses, lesson drafts and classrooms (teacher.py). Imported by
mcp_server.py, which passes in its HTTP helpers. Every tool goes through the backend, so accounts-mode owner checks
apply; only teacher_draft_lesson calls a model (one call, on the backend)."""

PARTS = ("quiz", "practice", "flashcards", "simulation")


def tools(call, q, S, STR, OBJ, ARR):
    INT = lambda d, **k: {"type": "integer", "description": d, **k}

    def create_course(a):
        body = {"title": a["title"], "workspace": a["workspace"]}
        body.update({k: a[k] for k in ("subject", "goal") if a.get(k)})
        return call("POST", f"/api/teacher/{q(a['user_id'])}/courses", body)

    def save_lesson(a):
        body = {"topic": a["topic"]}
        if a.get("seq") is not None:
            body["seq"] = int(a["seq"])
        return call("POST", f"/api/teacher/courses/{q(a['course_id'])}/lessons", body)

    def draft(a):
        body = {"title": a["title"], "outline": a["outline"], "workspace": a["workspace"]}
        if a.get("level"):
            body["level"] = a["level"]
        if a.get("parts") is not None:
            body["parts"] = a["parts"]
        return call("POST", "/api/teacher/draft", body)

    WS = ("math | code | lab | history | language | philosophy | psychology | literature | music | art_history | "
          "classics | rhetoric | polity: where students open the lessons")
    return [
        ("teacher_list_courses",
         "A teacher's own courses (Teacher mode, written by hand): id, title, workspace, lessons (seq, title, topicId) "
         "and the classrooms each is published to.",
         S(user_id=STR("teacher's profile id")),
         lambda a: call("GET", f"/api/teacher/{q(a['user_id'])}/courses")),
        ("teacher_create_course",
         "Create an empty Teacher mode course (no AI planning); add lessons with teacher_save_lesson.",
         S(user_id=STR("teacher's profile id"), title=STR("course title"), workspace=STR(WS),
           subject=STR("subject shown as the lessons' category", optional=True),
           goal=STR("what students will be able to do", optional=True)),
         create_course),
        ("teacher_save_lesson",
         "Save one lesson (topic JSON as in AGENTS.md: title, markdownContent with LaTeX, cheatSheet, quiz with "
         "correctAnswer index, practice, optional flashcards / simulation) into a Teacher mode course. Without seq it is "
         "appended; with seq it replaces that lesson (keeping its id). Returns seq, topicId and normalizer warnings; "
         "409 when the topic id belongs to another lesson.",
         S(course_id=STR("Teacher mode course id"), topic=OBJ("topic JSON; id optional (default: slug of the title)"),
           seq=INT("lesson number to replace", optional=True)),
         save_lesson),
        ("teacher_delete_lesson",
         "Delete one lesson of a Teacher mode course; later lessons move up one.",
         S(course_id=STR("Teacher mode course id"), seq=INT("lesson number")),
         lambda a: call("DELETE", f"/api/teacher/courses/{q(a['course_id'])}/lessons/{int(a['seq'])}")),
        ("teacher_draft_lesson",
         "AI first draft of one lesson from a title and outline (one model call, daily budget). Returns {topic, warnings}, "
         "normalized but NOT saved: review it, then teacher_save_lesson.",
         S(title=STR("lesson title"), outline=STR("what the lesson must cover, in order"), workspace=STR(WS),
           level=STR("audience, e.g. 'grade 10' or 'first-year university'", optional=True),
           parts={"type": "array", "items": {"type": "string", "enum": list(PARTS)},
                  "description": "sections besides the text (default quiz, practice)", "optional": True}),
         draft),
        ("classroom_list",
         "Classrooms of a user: the ones they teach (join code, member count, published courses) and the ones they "
         "joined (published lessons with their own quiz score).",
         S(user_id=STR("profile id")),
         lambda a: call("GET", f"/api/classrooms/{q(a['user_id'])}")),
        ("classroom_create",
         "Create a classroom taught by this user; students join with the returned 6-character joinCode.",
         S(user_id=STR("teacher's profile id"), name=STR("class name")),
         lambda a: call("POST", f"/api/classrooms/{q(a['user_id'])}", {"name": a["name"]})),
        ("classroom_publish",
         "Publish one of the teacher's Teacher mode courses to their classroom: its members can then open its lessons.",
         S(classroom_id=STR("classroom id"), course_id=STR("Teacher mode course id")),
         lambda a: call("POST", f"/api/classrooms/{q(a['classroom_id'])}/courses", {"courseId": a["course_id"]})),
        ("classroom_scores",
         "Quiz scores of a classroom (teacher only): students, published lessons, and per student per lesson "
         "{score (latest answer per question over the quiz length), attempts, answered}.",
         S(classroom_id=STR("classroom id")),
         lambda a: call("GET", f"/api/classrooms/{q(a['classroom_id'])}/scores")),
    ]
