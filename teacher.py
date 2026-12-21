"""Teacher mode: courses a teacher writes lesson by lesson (course mode "authored", status ready), an AI first draft of
one lesson for the teacher to review, and classrooms: a join code, students, published courses and the students'
quiz scores. Lesson visibility for classroom members lives in server.topic_visible (db.course_viewable); a student's
answers never change the teacher's class row (server.submit_quiz_answer).

Mounted by server.py through build_router(...); this module never imports server.py."""
import re
from collections import Counter
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from simspec import MATH_GUIDE, SPEC_GUIDE

import db
import userkeys

AUTHORED = "authored"
DRAFT_PARTS = ("quiz", "practice", "flashcards", "simulation")
DEFAULT_DRAFT_PARTS = ("quiz", "practice")


class CourseCreate(BaseModel):
    title: str = Field(..., max_length=200)
    workspace: str
    subject: Optional[str] = Field("", max_length=200)
    goal: Optional[str] = Field("", max_length=2000)


class CoursePatch(BaseModel):
    title: Optional[str] = Field(None, max_length=200)
    subject: Optional[str] = Field(None, max_length=200)
    goal: Optional[str] = Field(None, max_length=2000)
    workspace: Optional[str] = None


class LessonSave(BaseModel):
    topic: Dict[str, Any]
    seq: Optional[int] = None


class LessonOrder(BaseModel):
    topicIds: List[str]


class DraftRequest(BaseModel):
    title: str = Field(..., max_length=200)
    outline: str = Field(..., max_length=8000)
    workspace: str
    level: Optional[str] = Field("", max_length=120)
    parts: Optional[List[str]] = None


class ClassroomCreate(BaseModel):
    name: str = Field(..., max_length=120)


class JoinRequest(BaseModel):
    code: str = Field(..., max_length=32)


class PublishRequest(BaseModel):
    courseId: str = Field(..., max_length=80)


DRAFT_PROMPT = """You draft one lesson for a teacher. The teacher reviews and edits it before any student sees it.
{data_notice}

Rules:
- Follow the teacher's outline: its order, scope and emphasis. Cover every point it lists and add nothing it does not ask for beyond what the explanation needs.
- Use only well-established knowledge. Never invent sources, quotations, statistics, dates or citations; when the outline names something you cannot explain reliably, say briefly that the teacher should fill it in.
- Pitch it at: {level}.
- markdownContent: 600-1000 words of Markdown: intuition first, then a step-by-step explanation, one fully worked example, a common-mistakes section and a short summary. Use LaTeX inside $...$ and $$...$$ for formulas and variables when the subject has them, including inside options, steps and hints (never bare x^2 or v_0).
- summary: 1-2 sentences to the student about what the lesson gives them.
- cheatSheet: key formulas as LaTeX without $; an empty list when the subject has no formulas.
- mermaid: a concept map, or an empty string. Quote every node label like A["label"]; no LaTeX, $, braces or backslashes inside the diagram.
{part_rules}
Lesson title:
{title}
Subject: {workspace}
The teacher's outline:
{outline}

Return only this JSON, complete and ending with }}:
{shape}
"""

_SHAPE_BASE = ('{"title": "...", "category": "the subject area", "difficulty": "the level", "summary": "...",\n'
               '  "markdownContent": "the lesson in Markdown",\n'
               '  "cheatSheet": [{"label": "...", "formula": "LaTeX without $"}],\n'
               '  "mermaid": "graph TD; ..."')
_SHAPE_PARTS = {
    "quiz": '"quiz": [{"id": "q1", "question": "...", "options": ["a","b","c","d"], "correctAnswer": 0, "hint": "...", "explanation": "..."}]',
    "practice": ('"practice": [\n'
                 '    {"type": "fill_blank", "prompt": "sentence with ___", "options": ["...","...","...","..."], "answer": "exact option text", "explanation": "..."},\n'
                 '    {"type": "order_steps", "prompt": "Put the steps in order", "steps": ["step 1", "step 2", "step 3", "step 4"], "explanation": "..."},\n'
                 '    {"type": "numeric", "prompt": "a calculation with given values", "answer": 0, "tolerance": 0.02, "unit": "", "explanation": "worked solution"},\n'
                 '    {"type": "true_false", "prompt": "a statement that targets a misconception", "answer": false, "explanation": "..."}\n'
                 '  ]'),
    "flashcards": '"flashcards": [{"front": "term or question", "back": "definition or answer", "hint": "optional"}]',
    "simulation": '"simulation": {"kind": "...", "...": "the spec, in the format above"}',
}


def draft_prompt(body: DraftRequest, parts: List[str], data_notice: str, fence: Callable[..., str], extras: str) -> str:
    rules = []
    if "quiz" in parts:
        rules.append("- quiz: exactly 5 questions that check the outline's key points, 4 options each, exactly one correct, "
                     "each with a hint and an explanation. correctAnswer is the 0-based index of the correct option.")
    if "practice" in parts:
        rules.append('- practice: 4-6 items, chosen from the types in the JSON shape and any extra types below, using the ones '
                     'that fit the subject. Use "numeric" only when the subject has calculations.' + (extras or ""))
    if "flashcards" in parts:
        rules.append("- flashcards: 8-12 cards for spaced recall of the lesson's terms and ideas.")
    if "simulation" in parts:
        guide = MATH_GUIDE if body.workspace == "math" else SPEC_GUIDE
        rules.append("- simulation: one interactive simulation that makes the lesson's key idea visible, as a spec in this "
                     "format (data only, never code; 2-5 sliders and a description telling the student what to try):\n" + guide)
    omitted = [p for p in DRAFT_PARTS if p not in parts]
    if omitted:
        rules.append(f"- Leave out {', '.join(omitted)}: the teacher did not ask for them.")
    extra = "".join(",\n  " + _SHAPE_PARTS[p] for p in DRAFT_PARTS if p in parts)
    shape = _SHAPE_BASE + extra + "}"  # a format() argument: its braces are not parsed again
    return DRAFT_PROMPT.format(
        data_notice=data_notice, level=fence("LEVEL", (body.level or "").strip() or "high school", 120),
        part_rules="\n".join(rules), title=fence("TITLE", body.title.strip(), 200), workspace=body.workspace,
        outline=fence("OUTLINE", body.outline.strip(), 8000), shape=shape)


def build_router(*, rate_limit: Callable[[str], None], current_user: Callable[[], Any], scoped: Callable[[], bool],
                 workspaces: Tuple[str, ...], require_course: Callable[[str], Dict[str, Any]],
                 require_topic_id: Callable[[str], str], slugify: Callable[[str], str],
                 load_topic: Callable[[str], Optional[Dict[str, Any]]],
                 save_topic: Callable[[Dict[str, Any], str], Tuple[Dict[str, Any], List[str]]],
                 unlink_topic: Callable[[str], int], normalize_topic: Callable[[Dict[str, Any]], Tuple[Dict[str, Any], List[str]]],
                 redact: Callable[[Dict[str, Any]], Dict[str, Any]], gemini_json: Callable[..., Awaitable[Any]],
                 data_notice: str, fence: Callable[..., str], workspace_extras: Callable[[str], str],
                 friendly_error: Callable[[Exception], str], topics_changed: Callable[[], None]) -> APIRouter:
    """scoped() is read per request (tests flip accounts mode at runtime). save_topic(topic, course_id) normalizes and
    writes a lesson; load_topic returns the stored topic JSON or None; unlink_topic removes its file and notes."""
    router = APIRouter()

    def me_id() -> Optional[str]:
        me = current_user()
        return me["id"] if me else None

    def require_self(user_id: str) -> Dict[str, Any]:
        """With accounts on, only the signed-in user's own id (anything else is reported missing)."""
        if scoped() and me_id() != user_id:
            raise HTTPException(status_code=404, detail="Profile not found")
        user = db.get_user(user_id)
        if not user:
            raise HTTPException(status_code=404, detail="Profile not found. Sign in again.")
        return user

    def require_authored(course_id: str) -> Dict[str, Any]:
        course = require_course(course_id)  # someone else's course is a 404 with accounts on
        if course.get("mode") != AUTHORED:
            raise HTTPException(status_code=409, detail="Only courses created in Teacher mode can be edited here.")
        return course

    def require_teacher(classroom_id: str) -> Dict[str, Any]:
        room = db.get_classroom(classroom_id)
        if not room or (scoped() and room["user_id"] != me_id()):
            raise HTTPException(status_code=404, detail="Class not found")
        return room

    def check_workspace(ws: Optional[str]) -> str:
        if ws not in workspaces:
            raise HTTPException(status_code=422, detail=f"workspace must be one of: {', '.join(workspaces)}.")
        return ws

    def clean_text(value: Optional[str], what: str) -> str:
        text = (value or "").strip()
        if not text:
            raise HTTPException(status_code=422, detail=f"Give the {what}.")
        return text

    def course_out(course: Dict[str, Any]) -> Dict[str, Any]:
        return {"id": course["id"], "title": course["title"], "subject": course.get("subject") or "",
                "goal": course.get("goal") or "", "workspace": course.get("workspace") or "lab",
                "updatedAt": course.get("updated_at"),
                "lessons": [{"seq": k["seq"], "title": k["title"], "topicId": k["topic_id"], "updatedAt": k["updated_at"]}
                            for k in db.list_classes(course["id"])],
                "classrooms": db.course_classrooms(course["id"])}

    def source_for(course: Dict[str, Any], seq: int) -> Dict[str, Any]:
        return {"courseId": course["id"], "classSeq": seq, "workspace": course.get("workspace") or "lab",
                "courseTitle": course["title"], "authored": True}

    def resync_sources(course_id: str):
        """Lesson files carry the course title, workspace and their place in it: rewrite the ones that changed."""
        course = db.get_course(course_id)
        for k in db.list_classes(course_id):
            topic = load_topic(k["topic_id"]) if k.get("topic_id") else None
            want = source_for(course, k["seq"])
            if isinstance(topic, dict) and topic.get("source") != want:
                save_topic({**topic, "source": want}, course_id)

    def touch(course_id: str):
        db.update_course(course_id, status="ready")  # also moves updated_at

    # ------------------------------------------------------------------ authored courses
    @router.get("/api/teacher/{user_id}/courses")
    def teacher_courses(user_id: str):
        require_self(user_id)
        return {"courses": [course_out(c) for c in db.list_courses(user_id) if c.get("mode") == AUTHORED]}

    @router.post("/api/teacher/{user_id}/courses")
    def teacher_create_course(user_id: str, body: CourseCreate):
        require_self(user_id)
        title = clean_text(body.title, "course title")
        ws = check_workspace(body.workspace)
        course = db.create_course(user_id, title, (body.goal or "").strip(), "", [], mode=AUTHORED)
        db.update_course(course["id"], status="ready", subject=(body.subject or "").strip(), workspace=ws)
        return {"course": course_out(db.get_course(course["id"]))}

    @router.patch("/api/teacher/courses/{course_id}")
    def teacher_update_course(course_id: str, body: CoursePatch):
        require_authored(course_id)
        fields: Dict[str, Any] = {}
        if body.title is not None:
            fields["title"] = clean_text(body.title, "course title")
        if body.subject is not None:
            fields["subject"] = body.subject.strip()
        if body.goal is not None:
            fields["goal"] = body.goal.strip()
        if body.workspace is not None:
            fields["workspace"] = check_workspace(body.workspace)
        db.update_course(course_id, **fields)
        if "title" in fields or "workspace" in fields:
            resync_sources(course_id)
        return {"course": course_out(db.get_course(course_id))}

    @router.post("/api/teacher/courses/{course_id}/lessons")
    def teacher_save_lesson(course_id: str, body: LessonSave):
        """Without seq: a new lesson at the end. With seq: that lesson replaced (it keeps its topic id)."""
        course = require_authored(course_id)
        topic = dict(body.topic)
        title = topic["title"] = clean_text(str(topic.get("title") or ""), "lesson title")
        klass = None
        if body.seq is not None:
            klass = next((k for k in db.list_classes(course_id) if k["seq"] == body.seq), None)
            if not klass:
                raise HTTPException(status_code=404, detail="Lesson not found")
        tid = (klass or {}).get("topic_id") or require_topic_id(str(topic.get("id") or slugify(title)))
        mine = klass is not None and klass.get("topic_id") == tid
        other = db.class_for_topic(tid)
        if not mine and (load_topic(tid) is not None or (other and other["id"] != (klass or {}).get("id"))):
            raise HTTPException(status_code=409, detail=f"A lesson with the id '{tid}' already exists. "
                                                        "Give this lesson another id or title.")
        created = klass is None
        if created:
            seq = db.append_classes(course_id, [{"title": title, "status": "ready"}])
            klass = next(k for k in db.list_classes(course_id) if k["seq"] == seq)
        seq = klass["seq"]
        topic.update(id=tid, source=source_for(course, seq))
        topic.setdefault("category", course.get("subject") or course["title"])
        topic.setdefault("markdownContent", "")
        try:
            saved, warnings = save_topic(topic, course_id)
        except Exception:
            if created:
                db.delete_class_at(course_id, seq)
            raise
        db.update_class(klass["id"], title=saved.get("title") or title, topic_id=tid, status="ready", error=None)
        touch(course_id)
        return {"seq": seq, "topicId": tid, "warnings": warnings, "topic": redact(saved)}

    @router.delete("/api/teacher/courses/{course_id}/lessons/{seq}")
    def teacher_delete_lesson(course_id: str, seq: int):
        require_authored(course_id)
        klass = db.delete_class_at(course_id, seq)
        if not klass:
            raise HTTPException(status_code=404, detail="Lesson not found")
        if klass.get("topic_id"):
            unlink_topic(klass["topic_id"])
            db.delete_lessons([klass["topic_id"]])
        resync_sources(course_id)  # later lessons moved up one
        touch(course_id)
        topics_changed()
        return {"status": "ok"}

    @router.post("/api/teacher/courses/{course_id}/lessons/order")
    def teacher_order_lessons(course_id: str, body: LessonOrder):
        require_authored(course_id)
        classes = db.list_classes(course_id)
        by_topic = {k["topic_id"]: k["id"] for k in classes if k.get("topic_id")}
        # Counter(dict) would read the class ids as counts: count the topic ids themselves
        if len(by_topic) != len(classes) or Counter(body.topicIds) != Counter(by_topic.keys()):
            raise HTTPException(status_code=422, detail="topicIds must list every lesson of the course exactly once.")
        db.set_class_order(course_id, [by_topic[t] for t in body.topicIds])
        resync_sources(course_id)
        touch(course_id)
        return {"course": course_out(db.get_course(course_id))}

    @router.post("/api/teacher/draft")
    async def teacher_draft(body: DraftRequest):
        """One model call: a whole lesson drafted from the teacher's outline, normalized, never saved."""
        if scoped() and not me_id():
            raise HTTPException(status_code=401, detail="Sign in to continue.")
        check_workspace(body.workspace)
        clean_text(body.title, "lesson title")
        clean_text(body.outline, "outline")
        parts = list(dict.fromkeys(body.parts if body.parts is not None else DEFAULT_DRAFT_PARTS))
        unknown = [p for p in parts if p not in DRAFT_PARTS]
        if unknown:
            raise HTTPException(status_code=422, detail=f"parts may only hold: {', '.join(DRAFT_PARTS)}.")
        rate_limit("class")
        prompt = draft_prompt(body, parts, data_notice, fence, workspace_extras(body.workspace) if "practice" in parts else "")
        try:
            data = await gemini_json(prompt, role="lesson")
        except HTTPException:
            raise
        except userkeys.KEY_ERRORS:  # no key: the app's 409/401 with a `code`
            raise
        except Exception as e:
            print(f"[TEACHER] draft failed: {type(e).__name__}")
            raise HTTPException(status_code=502, detail=friendly_error(e))
        if not isinstance(data, dict):
            raise HTTPException(status_code=502, detail="The draft came back in the wrong shape. Try again.")
        for p in DRAFT_PARTS:
            if p not in parts:
                data.pop(p, None)
        data["title"] = str(data.get("title") or "").strip() or body.title.strip()
        data["id"] = slugify(data["title"])
        data.pop("source", None)
        topic, warnings = normalize_topic(data)
        if not str(topic.get("markdownContent") or "").strip():
            raise HTTPException(status_code=502, detail="The draft came back without a lesson. Try again.")
        return {"topic": topic, "warnings": warnings}

    # ------------------------------------------------------------------ classrooms
    def lesson_scores(topic_ids: List[str], user_ids: List[str]) -> Dict[str, Dict[str, Dict[str, Any]]]:
        """{user: {topic: {score, attempts, answered}}} from each question's latest answer; score = right answers over
        the lesson's gradable quiz questions (the same rule as a class row's score, db.record_attempt)."""
        totals: Dict[str, int] = {}
        for tid in topic_ids:
            topic = load_topic(tid) or {}
            totals[tid] = sum(db.answer_index(q) is not None for q in topic.get("quiz") or [])
        acc: Dict[Tuple[str, str], Dict[str, int]] = {}
        for r in db.latest_answers(topic_ids, user_ids):
            cell = acc.setdefault((r["user_id"], r["topic_id"]), {"correct": 0, "answered": 0, "attempts": 0})
            cell["correct"] += r["is_correct"]
            cell["answered"] += 1
            cell["attempts"] += r["n"]
        out: Dict[str, Dict[str, Dict[str, Any]]] = {uid: {} for uid in user_ids}
        for (uid, tid), cell in acc.items():
            total = max(totals.get(tid, 0), cell["answered"], 1)
            out[uid][tid] = {"score": cell["correct"] / total, "attempts": cell["attempts"], "answered": cell["answered"]}
        return out

    def published_lessons(classroom_id: str) -> List[Tuple[Dict[str, Any], List[Dict[str, Any]]]]:
        return [(c, [k for k in db.list_classes(c["id"]) if k.get("topic_id")])
                for c in db.classroom_course_rows(classroom_id) if c.get("status") != "cleared"]

    def teaching_out(room: Dict[str, Any], member_count: Optional[int] = None) -> Dict[str, Any]:
        return {"id": room["id"], "name": room["name"], "joinCode": room["join_code"],
                "memberCount": len(db.classroom_students(room["id"])) if member_count is None else member_count,
                "courses": [{"id": c["id"], "title": c["title"], "workspace": c.get("workspace") or "lab"}
                            for c in db.classroom_course_rows(room["id"])]}

    def enrolled_out(room: Dict[str, Any], teacher_name: str, user_id: str) -> Dict[str, Any]:
        published = published_lessons(room["id"])
        scores = lesson_scores([k["topic_id"] for _, ks in published for k in ks], [user_id]).get(user_id, {})
        return {"id": room["id"], "name": room["name"], "teacherName": teacher_name,
                "courses": [{"id": c["id"], "title": c["title"], "workspace": c.get("workspace") or "lab",
                             "lessons": [{"seq": k["seq"], "title": k["title"], "topicId": k["topic_id"],
                                          "score": (scores.get(k["topic_id"]) or {}).get("score")} for k in ks]}
                            for c, ks in published]}

    @router.get("/api/classrooms/{user_id}")
    def classrooms(user_id: str):
        require_self(user_id)
        return {"teaching": [teaching_out(r, r["member_count"]) for r in db.classrooms_taught(user_id)],
                "enrolled": [enrolled_out(r, r["teacher_name"], user_id) for r in db.classrooms_joined(user_id)]}

    @router.post("/api/classrooms/{user_id}")
    def classroom_create(user_id: str, body: ClassroomCreate):
        require_self(user_id)
        room = db.create_classroom(user_id, clean_text(body.name, "class name"))
        return {"classroom": teaching_out(room, 0)}

    @router.post("/api/classrooms/{user_id}/join")
    def classroom_join(user_id: str, body: JoinRequest):
        rate_limit("classroom_join")  # every try counts, so codes can't be guessed
        user = require_self(user_id)
        code = re.sub(r"[\s-]+", "", body.code or "").upper()
        room = db.classroom_by_code(code) if len(code) == db.JOIN_CODE_LEN else None
        if not room:
            raise HTTPException(status_code=404, detail="No class has this code. Check it with your teacher.")
        if room["user_id"] == user["id"]:
            raise HTTPException(status_code=409, detail="You teach this class.")
        db.add_member(room["id"], user["id"])
        topics_changed()
        teacher = db.get_user(room["user_id"]) or {}
        return {"classroom": enrolled_out(room, teacher.get("name") or "", user["id"])}

    @router.delete("/api/classrooms/{classroom_id}")
    def classroom_delete(classroom_id: str):
        require_teacher(classroom_id)
        db.delete_classroom(classroom_id)
        topics_changed()
        return {"status": "ok"}

    @router.post("/api/classrooms/{classroom_id}/courses")
    def classroom_publish(classroom_id: str, body: PublishRequest):
        room = require_teacher(classroom_id)
        course = db.get_course(body.courseId)
        if not course or course.get("mode") != AUTHORED or course["user_id"] != room["user_id"]:
            raise HTTPException(status_code=404, detail="Course not found")
        db.publish_course(classroom_id, course["id"])
        topics_changed()
        return {"classroom": teaching_out(room)}

    @router.delete("/api/classrooms/{classroom_id}/courses/{course_id}")
    def classroom_unpublish(classroom_id: str, course_id: str):
        room = require_teacher(classroom_id)
        if not db.unpublish_course(classroom_id, course_id):
            raise HTTPException(status_code=404, detail="This course is not published to the class.")
        topics_changed()
        return {"classroom": teaching_out(room)}

    @router.delete("/api/classrooms/{classroom_id}/members/{member_id}")
    def classroom_remove_member(classroom_id: str, member_id: str):
        """The teacher removes a student, or the student leaves."""
        room = db.get_classroom(classroom_id)
        if not room or (scoped() and me_id() not in (room["user_id"], member_id)):
            raise HTTPException(status_code=404, detail="Class not found")
        if not db.remove_member(classroom_id, member_id):
            raise HTTPException(status_code=404, detail="Not a member of this class.")
        topics_changed()
        return {"status": "ok"}

    @router.get("/api/classrooms/{classroom_id}/scores")
    def classroom_scores(classroom_id: str):
        require_teacher(classroom_id)
        students = db.classroom_students(classroom_id)
        published = published_lessons(classroom_id)
        lessons = [{"courseId": c["id"], "seq": k["seq"], "title": k["title"], "topicId": k["topic_id"]}
                   for c, ks in published for k in ks]
        return {"students": students, "lessons": lessons,
                "cells": lesson_scores([lsn["topicId"] for lsn in lessons], [s["id"] for s in students])}

    return router
