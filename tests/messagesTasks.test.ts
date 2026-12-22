import { describe, expect, it } from "vitest";
import { audienceLabel, isForUser, MAX_MESSAGE, recipientIds, splitAudience, validateMessage } from "@/lib/messagesCore";
import { canEditTask, dueLabel, filterTasks, graphEventBody, graphTaskBody, groupTasks, initials, parseAssigneeIds, parseTaskInput, planAssignees, weekDays, type TaskLite } from "@/lib/tasksCore";

describe("banner messages", () => {
  const known = new Set(["a", "b", "c"]);
  it("empty audience means everyone", () => {
    expect(isForUser("", "a")).toBe(true);
    expect(isForUser("a,b", "b")).toBe(true);
    expect(isForUser("a,b", "c")).toBe(false);
  });
  it("validates text, length and people", () => {
    expect(validateMessage("   ", [], known)).toEqual({ ok: false, error: "Write a message first." });
    expect(validateMessage("x".repeat(MAX_MESSAGE + 1), [], known).ok).toBe(false);
    expect(validateMessage("hi", ["zzz"], known).ok).toBe(false);
    expect(validateMessage(" hi \r\nthere ", ["a", "a", "b"], known)).toEqual({ ok: true, body: "hi \nthere", audience: "a,b" });
    expect(validateMessage("hi", [], known)).toEqual({ ok: true, body: "hi", audience: "" });
  });
  it("counts only people who should see it", () => {
    expect(recipientIds("", ["a", "b"])).toEqual(["a", "b"]);
    expect(recipientIds("b,gone", ["a", "b"])).toEqual(["b"]);
    expect(splitAudience(" a, ,b ")).toEqual(["a", "b"]);
  });
  it("labels the audience", () => {
    const n = new Map([["a", "Nia"], ["b", "Marcus"]]);
    expect(audienceLabel("", n)).toBe("Everyone");
    expect(audienceLabel("a,b", n)).toBe("Nia, Marcus");
    expect(audienceLabel("a,b,c", n)).toBe("3 people");
  });
});

const T = (o: Partial<TaskLite>): TaskLite => ({ id: "t", title: "Task", notes: "", dueDate: null, dueTime: null, assigneeId: "me", createdById: "me", done: false, showOnCalendar: true, ...o });

describe("tasks", () => {
  const mgrs = new Set(["me", "pat"]);
  it("validates input", () => {
    expect(parseTaskInput({ title: " ", assigneeId: "me" }, mgrs).ok).toBe(false);
    expect(parseTaskInput({ title: "x", assigneeId: "emp" }, mgrs).ok).toBe(false); // not a manager
    expect(parseTaskInput({ title: "x", assigneeId: "me", dueTime: "15:00" }, mgrs).ok).toBe(false); // time needs a date
    expect(parseTaskInput({ title: "x", assigneeId: "me", dueDate: "2026-02-31" }, mgrs).ok).toBe(false);
    expect(parseTaskInput({ title: "x", assigneeId: "me", dueDate: "2026-12-18", dueTime: "25:00" }, mgrs).ok).toBe(false);
    expect(parseTaskInput({ title: " Call ", assigneeId: "pat", dueDate: "2026-12-18", dueTime: "15:00", showOnCalendar: "on" }, mgrs)).toEqual({ ok: true, value: { title: "Call", notes: "", dueDate: "2026-12-18", dueTime: "15:00", assigneeId: "pat", showOnCalendar: true } });
    const off = parseTaskInput({ title: "x", assigneeId: "me" }, mgrs);
    expect(off.ok && off.value.showOnCalendar).toBe(false);
  });
  it("only creator, assignee or admin may edit", () => {
    const t = T({ createdById: "a", assigneeId: "b" });
    expect(canEditTask(t, { id: "a", admin: false })).toBe(true);
    expect(canEditTask(t, { id: "b", admin: false })).toBe(true);
    expect(canEditTask(t, { id: "c", admin: false })).toBe(false);
    expect(canEditTask(t, { id: "c", admin: true })).toBe(true);
  });
  it("filters by view", () => {
    const list = [T({ id: "1" }), T({ id: "2", assigneeId: "pat" }), T({ id: "3", assigneeId: "me", createdById: "pat" })];
    expect(filterTasks(list, "mine", "me").map((t) => t.id)).toEqual(["1", "3"]);
    expect(filterTasks(list, "assigned", "me").map((t) => t.id)).toEqual(["2"]);
    expect(filterTasks(list, "all", "me")).toHaveLength(3);
  });
  it("groups by when it is due (week runs Monday to Sunday)", () => {
    const today = "2026-12-14"; // Monday
    const g = groupTasks([
      T({ id: "o", dueDate: "2026-12-08" }), T({ id: "t", dueDate: today }), T({ id: "w", dueDate: "2026-12-20" }),
      T({ id: "l", dueDate: "2026-12-21" }), T({ id: "n" }), T({ id: "d", done: true, dueDate: today }),
    ], today);
    expect(g.overdue.map((t) => t.id)).toEqual(["o"]);
    expect(g.today.map((t) => t.id)).toEqual(["t"]);
    expect(g.week.map((t) => t.id)).toEqual(["w"]);
    expect(g.later.map((t) => t.id)).toEqual(["l", "n"]);
    expect(g.done.map((t) => t.id)).toEqual(["d"]);
  });
  it("labels and week days", () => {
    expect(weekDays("2026-12-14")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(dueLabel({ dueDate: "2026-12-14", dueTime: null }, "2026-12-14")).toBe("Today");
    expect(dueLabel({ dueDate: "2026-12-18", dueTime: "15:00" }, "2026-12-14")).toBe("Fri, Dec 18 · 3:00 PM");
    expect(dueLabel({ dueDate: null, dueTime: null }, "2026-12-14")).toBe("No date");
    expect(initials("Marcus K")).toBe("MK");
  });
  it("builds the Outlook payloads", () => {
    const t = T({ title: "Call vendor", notes: "n", dueDate: "2026-12-18", dueTime: "15:00" });
    expect(graphTaskBody(t)).toMatchObject({ title: "Call vendor", status: "notStarted", isReminderOn: true, dueDateTime: { dateTime: "2026-12-18T00:00:00", timeZone: "America/New_York" }, reminderDateTime: { dateTime: "2026-12-18T15:00:00" } });
    expect(graphTaskBody({ ...t, done: true })).toMatchObject({ status: "completed", isReminderOn: false });
    expect(graphEventBody(t)).toMatchObject({ subject: "Task: Call vendor", isAllDay: false, start: { dateTime: "2026-12-18T15:00:00" }, end: { dateTime: "2026-12-18T15:30:00" } });
    expect(graphEventBody({ ...t, dueTime: "23:50" })).toMatchObject({ end: { dateTime: "2026-12-19T00:20:00" } });
    expect(graphEventBody({ ...t, dueTime: null })).toMatchObject({ isAllDay: true, start: { dateTime: "2026-12-18T00:00:00" }, end: { dateTime: "2026-12-19T00:00:00" } });
    expect(graphEventBody({ ...t, showOnCalendar: false })).toBeNull();
    expect(graphEventBody({ ...t, done: true })).toBeNull();
    expect(graphEventBody({ ...t, dueDate: null, dueTime: null })).toBeNull();
  });
});

describe("assigning a task to several managers", () => {
  const mgrs = new Set(["a", "b", "c"]);
  it("needs at least one valid manager and ignores repeats", () => {
    expect(parseAssigneeIds([], mgrs).ok).toBe(false);
    expect(parseAssigneeIds(["", "  "], mgrs).ok).toBe(false);
    expect(parseAssigneeIds(["a", "zzz"], mgrs).ok).toBe(false);
    expect(parseAssigneeIds(["a", "b", "a"], mgrs)).toEqual({ ok: true, ids: ["a", "b"] });
  });
  it("a new task makes one copy per person", () => {
    expect(planAssignees(["a", "b"], null)).toEqual({ updateTo: null, createFor: ["a", "b"] });
  });
  it("editing keeps the task with its person and copies it for the others", () => {
    expect(planAssignees(["b", "a", "c"], "a")).toEqual({ updateTo: "a", createFor: ["b", "c"] });
    expect(planAssignees(["a"], "a")).toEqual({ updateTo: "a", createFor: [] });
  });
  it("editing moves the task to the first person when its old person is unticked", () => {
    expect(planAssignees(["b", "c"], "a")).toEqual({ updateTo: "b", createFor: ["c"] });
  });
});

import { isLiveAt, parsePostAt } from "../lib/messagesCore";
describe("scheduling a message", () => {
  const now = new Date("2026-12-22T16:00:00Z"); // 11:00 AM New York
  it("posts right away by default", () => {
    expect(parsePostAt("now", "", "", now)).toEqual({ ok: true, postAt: null });
  });
  it("schedules a future New York time", () => {
    const r = parsePostAt("later", "2026-12-24", "09:30", now);
    expect(r.ok && r.postAt?.toISOString()).toBe("2026-12-24T14:30:00.000Z");
  });
  it("rejects past times, bad input and dates over a year out", () => {
    expect(parsePostAt("later", "2026-12-22", "10:00", now).ok).toBe(false);
    expect(parsePostAt("later", "", "10:00", now).ok).toBe(false);
    expect(parsePostAt("later", "2026-12-24", "25:00", now).ok).toBe(false);
    expect(parsePostAt("later", "2028-12-24", "10:00", now).ok).toBe(false);
  });
  it("is live only once its time has come", () => {
    expect(isLiveAt(null, now)).toBe(true);
    expect(isLiveAt(new Date("2026-12-23T00:00:00Z"), now)).toBe(false);
    expect(isLiveAt(new Date("2026-12-22T15:00:00Z"), now)).toBe(true);
  });
});
